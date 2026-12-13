import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { BALANCE } from '../../../shared/config/balance.config';
import { addPlaytime, isPlaytimeDeviceId, playtimeRecordOf, totalPlaytimeSeconds } from '../../../shared/lib/records/playtime-records';
import { mintId } from '../../../shared/lib/util/mint-id';
import { CrashReportService } from '../crash-report/crash-report.service';
import { DatabaseService } from '../database/database.service';
import { InputDeviceService } from '../input/input-device.service';
import { SaveService } from '../save/save.service';
import { activeSaveSlot, saveDatabaseName } from '../save-slots/save-slot-pointer';

/** This device's id for the playtime record. Global, not slot-scoped: one device, every slot. */
export const PLAYTIME_DEVICE_KEY = 'pmd.playtime.device';

/** The Web Lock one tab holds while it counts, named for the save it counts into. */
export function playtimeLockName(databaseName: string): string {
    return `${databaseName}:playtime`;
}

/** Where the lock stands for the stretch in progress. `free`: no Web Locks here, count without. */
type LockState = 'none' | 'asking' | 'held' | 'denied' | 'free';

/**
 * Active play time (#5150): how long somebody was actually playing, counted
 * per device into `pmdTownRecords.playtime` (`playtime-records.ts`). Every
 * number is `BALANCE.playtime`'s.
 *
 * **What counts** (owner 2026-11-28). Time counts UP TO THE LAST INPUT. On
 * each input (`InputDeviceService.onInput`) at time t, the gap since the
 * previous one is credited when it is at most `idleMs` and the tab stayed
 * visible; otherwise a new stretch starts at t and nothing is credited.
 * The idle minutes before a pause are therefore never counted, and the
 * clock is `performance.now()`, so a changed wall clock moves nothing.
 * Going hidden ends the stretch, so a laptop that sleeps adds nothing at
 * all (the first input after waking is past `idleMs`).
 *
 * **One tab counts.** A stretch asks for the Web Lock `playtimeLockName`
 * with `ifAvailable` at its first input, holds it while it lasts and lets
 * it go when the stretch ends (idle or hidden). A tab without the lock
 * credits nothing; it asks again once `idleMs` has passed since it was
 * refused, which is when a holder with no input since would have let go.
 * Credit starts when the lock is granted, never before it. Without
 * `navigator.locks` (or when the request itself fails) the tab counts
 * without one.
 *
 * **Writes.** The counted seconds go to the save through
 * `SaveService.mutateTownRecords(addPlaytime(...))` every `flushIntervalMs`
 * while there are some, and at once when the tab goes hidden or the page is
 * hidden (`pagehide`); never per input. Whole seconds only: the fraction
 * waits for the next write. A restore or reset in between
 * (`DatabaseService.saveGeneration` moved) drops what was counted against
 * the save it replaced. The write never marks the cloud save dirty: the
 * record rides along with the next push of something else. Nothing unsaved
 * is copied to localStorage, so a crash loses at most one interval.
 */
@Injectable({ providedIn: 'root' })
export class PlaytimeService {
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);
    private readonly input = inject(InputDeviceService);
    private readonly save = inject(SaveService);
    private readonly db = inject(DatabaseService);
    private readonly crashReports = inject(CrashReportService);

    private readonly total = signal(0);
    private readonly session = signal(0);
    /**
     * All the play the save knows of (every device), plus this tab's seconds
     * not written yet. Updated at most every `publishIntervalMs`.
     */
    readonly totalSeconds = this.total.asReadonly();
    /** Active seconds this tab counted since it booted, at the same cadence. */
    readonly sessionSeconds = this.session.asReadonly();

    private started = false;
    /** Total in the save as last read or written; null until the first read. */
    private stored: number | null = null;
    private storedLoad: Promise<void> | null = null;
    /** Counted, not written yet (ms, sub-second remainder included). */
    private unsavedMs = 0;
    /** Taken by a write in flight: still shown, not counted again. */
    private writingMs = 0;
    private sessionMs = 0;
    /** The save generation the unsaved milliseconds belong to. */
    private generation = 0;

    /** The previous input of the stretch in progress; null when there is none. */
    private previous: number | null = null;
    private lockState: LockState = 'none';
    /** Bumped when a stretch ends, so a grant arriving late is let go at once. */
    private lockTicket = 0;
    private lastAsk = 0;
    private releaseLock: (() => void) | null = null;

    private idleTimer: ReturnType<typeof setTimeout> | null = null;
    private flushTimer: ReturnType<typeof setTimeout> | null = null;
    private publishTimer: ReturnType<typeof setTimeout> | null = null;
    private lastPublish = -Infinity;
    private device: string | null = null;

    /** Called once by the app at boot; repeat calls do nothing. */
    start(): void {
        const win = this.document.defaultView;
        if (this.started || !win) return;
        this.started = true;
        this.generation = this.db.saveGeneration;
        const offInput = this.input.onInput(at => this.onInput(at));
        const visibility = () => {
            if (this.document.visibilityState !== 'hidden') return;
            this.endStretch();
            void this.flush();
        };
        const pagehide = () => {
            this.endStretch();
            void this.flush();
        };
        this.document.addEventListener('visibilitychange', visibility);
        win.addEventListener('pagehide', pagehide);
        this.destroyRef.onDestroy(() => {
            offInput();
            this.document.removeEventListener('visibilitychange', visibility);
            win.removeEventListener('pagehide', pagehide);
            this.endStretch();
            for (const timer of [this.flushTimer, this.publishTimer]) {
                if (timer !== null) clearTimeout(timer);
            }
            this.flushTimer = this.publishTimer = null;
        });
    }

    private onInput(at: number): void {
        if (this.document.visibilityState === 'hidden') return;
        this.loadStored();
        const previous = this.previous;
        if (previous === null || at - previous > BALANCE.playtime.idleMs || at < previous) {
            this.beginStretch(at);
            return;
        }
        this.previous = at;
        if (this.lockState === 'held' || this.lockState === 'free') {
            this.credit(at - previous);
        } else if (this.lockState === 'denied' && at - this.lastAsk >= BALANCE.playtime.idleMs) {
            this.askLock(at);
        }
    }

    private beginStretch(at: number): void {
        this.endStretch();
        this.previous = at;
        this.armIdle();
        this.askLock(at);
    }

    /** The stretch is over: nothing more is credited, and the lock goes. */
    private endStretch(): void {
        this.previous = null;
        if (this.idleTimer !== null) clearTimeout(this.idleTimer);
        this.idleTimer = null;
        this.lockTicket++;
        this.releaseLock?.();
        this.releaseLock = null;
        this.lockState = 'none';
    }

    /**
     * Ends the stretch once `idleMs` pass with no input. Not re-armed per
     * input (a held stick is an input a frame): when it fires early it
     * waits out the rest from the latest input.
     */
    private armIdle(delay: number = BALANCE.playtime.idleMs): void {
        this.idleTimer = setTimeout(() => {
            this.idleTimer = null;
            if (this.previous === null) return;
            const quiet = performance.now() - this.previous;
            if (quiet >= BALANCE.playtime.idleMs) this.endStretch();
            else this.armIdle(BALANCE.playtime.idleMs - quiet);
        }, delay);
    }

    private askLock(at: number): void {
        const locks = this.document.defaultView?.navigator.locks;
        if (!locks) {
            this.lockState = 'free';
            return;
        }
        this.lockState = 'asking';
        this.lastAsk = at;
        const ticket = this.lockTicket;
        const name = playtimeLockName(saveDatabaseName(activeSaveSlot()));
        let request: Promise<unknown>;
        try {
            request = locks.request(name, { mode: 'exclusive', ifAvailable: true }, lock => {
                if (ticket !== this.lockTicket) return undefined;
                if (!lock) {
                    this.lockState = 'denied';
                    return undefined;
                }
                this.lockState = 'held';
                // Credit runs from the grant, not from the input that asked.
                if (this.previous !== null) this.previous = Math.max(this.previous, performance.now());
                return new Promise<void>(resolve => {
                    this.releaseLock = resolve;
                });
            });
        } catch {
            request = Promise.reject(new Error('locks.request threw'));
        }
        request.catch(() => {
            // A browser whose Web Locks refuse outright (a sandboxed frame)
            // has no lock to share: count as if it had none.
            if (ticket === this.lockTicket && this.lockState === 'asking') this.lockState = 'free';
        });
    }

    private credit(ms: number): void {
        if (ms <= 0) return;
        this.adoptGeneration();
        this.unsavedMs += ms;
        this.sessionMs += ms;
        if (this.flushTimer === null) {
            this.flushTimer = setTimeout(() => {
                this.flushTimer = null;
                void this.flush();
            }, BALANCE.playtime.flushIntervalMs);
        }
        this.schedulePublish();
    }

    /** A restore or reset replaced the save: what was counted against the old one goes. */
    private adoptGeneration(): void {
        const now = this.db.saveGeneration;
        if (now === this.generation) return;
        this.generation = now;
        this.unsavedMs = 0;
        this.stored = null;
        this.storedLoad = null;
        this.loadStored();
    }

    /**
     * Write the counted seconds now, for a page about to reload itself
     * (`AppUpdateService`'s reload over a missing chunk): `pagehide` starts
     * the same write, but the page may be gone before it lands. Resolves
     * once it is written, or failed (reported as any flush is); at once when
     * there is nothing to write.
     */
    saveNow(): Promise<void> {
        return this.flush();
    }

    /** Write the whole unsaved seconds. Does nothing when there are none. */
    private flush(): Promise<void> {
        if (this.flushTimer !== null) clearTimeout(this.flushTimer);
        this.flushTimer = null;
        this.adoptGeneration();
        const seconds = Math.floor(this.unsavedMs / 1000);
        if (seconds <= 0) return Promise.resolve();
        const ms = seconds * 1000;
        this.unsavedMs -= ms;
        this.writingMs += ms;
        const generation = this.generation;
        const deviceId = this.deviceId();
        const write = this.db.withSaveMutation(generation, () => true, owned =>
            this.save.mutateTownRecords(current => {
                if (!owned()) return { patch: {}, result: null };
                const playtime = addPlaytime(playtimeRecordOf(current.playtime), deviceId, seconds);
                return { patch: { playtime }, result: totalPlaytimeSeconds(playtime) };
            }));
        return write.then(total => {
            this.writingMs -= ms;
            if (total !== null && generation === this.generation) this.stored = total;
            this.publish();
        }, (error: unknown) => {
            this.writingMs -= ms;
            // Not written: they go back for the next write, unless the save they
            // were counted against has been replaced meanwhile.
            if (generation === this.db.saveGeneration && generation === this.generation) this.unsavedMs += ms;
            this.publish();
            throw error;
        }).then(() => undefined, this.crashReports.reportRejection('playtime'));
    }

    /** Read the save's total once (and again after a restore). */
    private loadStored(): void {
        if (this.stored !== null || this.storedLoad) return;
        const generation = this.generation;
        const load = this.save.getTownRecords().then(records => {
            if (generation !== this.generation || this.storedLoad !== load) return;
            this.stored ??= totalPlaytimeSeconds(playtimeRecordOf(records.playtime));
            this.publish();
        }, (error: unknown) => {
            if (this.storedLoad === load) this.storedLoad = null;
            throw error;
        });
        this.storedLoad = load;
        load.catch(this.crashReports.reportRejection('playtime/read'));
    }

    private schedulePublish(): void {
        if (this.publishTimer !== null) return;
        const wait = this.lastPublish + BALANCE.playtime.publishIntervalMs - performance.now();
        if (wait <= 0) {
            this.publish();
            return;
        }
        this.publishTimer = setTimeout(() => {
            this.publishTimer = null;
            this.publish();
        }, wait);
    }

    private publish(): void {
        this.lastPublish = performance.now();
        this.total.set((this.stored ?? 0) + Math.floor((this.unsavedMs + this.writingMs) / 1000));
        this.session.set(Math.floor(this.sessionMs / 1000));
    }

    /** Minted once per device and kept; a browser with no storage keeps one for the page. */
    private deviceId(): string {
        if (this.device) return this.device;
        let storage: Storage | null = null;
        try {
            storage = this.document.defaultView?.localStorage ?? null;
        } catch {
            storage = null;
        }
        try {
            const kept = storage?.getItem(PLAYTIME_DEVICE_KEY);
            if (kept && isPlaytimeDeviceId(kept)) return (this.device = kept);
        } catch {
            // Unreadable storage: mint one for this page below.
        }
        const minted = mintId('dev-');
        try {
            storage?.setItem(PLAYTIME_DEVICE_KEY, minted);
        } catch {
            // Full or blocked storage: this page still counts under its id.
        }
        return (this.device = minted);
    }
}
