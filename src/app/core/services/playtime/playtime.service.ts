import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    addPlaytime,
    devicePlaytimeSeconds,
    isPlaytimeDeviceId,
    playtimeRecordOf,
    raisePlaytime,
    totalPlaytimeSeconds,
    type PmdPlaytimeRecord,
} from '../../../shared/lib/records/playtime-records';
import { mintId } from '../../../shared/lib/util/mint-id';
import { CrashReportService } from '../crash-report/crash-report.service';
import { DatabaseService } from '../database/database.service';
import { InputDeviceService } from '../input/input-device.service';
import { SaveService } from '../save/save.service';
import { activeSaveSlot, saveDatabaseName } from '../save-slots/save-slot-pointer';
import { readPendingRestore, readSaveOwner } from '../sync/save-owner';
import { forgetUnsavedPlaytime, readUnsavedPlaytime, removeUnsavedPlaytime, writeUnsavedPlaytime } from './unsaved-playtime';

/** This device's id for the playtime record. Global, not slot-scoped: one device, every slot. */
export const PLAYTIME_DEVICE_KEY = 'pmd.playtime.device';

/** The Web Lock one tab holds while it counts, named for the save it counts into. */
export function playtimeLockName(databaseName: string): string {
    return `${databaseName}:playtime`;
}

/** Where the lock stands for the stretch in progress. `free`: no Web Locks here, count without. */
type LockState = 'none' | 'asking' | 'held' | 'denied' | 'free';

/** Whole seconds in the save: every device's, and this one's own entry. */
interface StoredPlaytime {
    readonly total: number;
    readonly own: number;
}

/** Seconds on their way to the save. */
interface PlaytimeWrite {
    readonly ms: number;
    /** The save generation they were counted against. */
    readonly generation: number;
    /** A note holds them now (`keepUnsaved`): this write leaves them to it. */
    noted: boolean;
}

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
 * while there are some, and at once when the tab goes hidden; never per
 * input. Whole seconds only: the fraction waits for the next write. A
 * restore or reset in between
 * (`DatabaseService.saveGeneration` moved) drops what was counted against
 * the save it replaced. The write never marks the cloud save dirty: the
 * record rides along with the next push of something else.
 *
 * **A page that goes away.** A write started on `pagehide` does not land
 * when the player never comes back. So the seconds not known to be in the
 * save go to localStorage there and then (`unsaved-playtime.ts`), for this
 * save slot and the account its save belongs to, and the note is what puts
 * them in the save: at once if the page lives, else at the next boot, or at
 * the next stretch of a tab still open. A note names the entry it raises,
 * so it counts once however often it is settled. A crash, which has no
 * `pagehide`, still loses at most one interval.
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
    /** The slot this page's save is in: another tab may move the pointer. */
    private readonly slot = activeSaveSlot();
    /** What the save holds as last read or written, a note's seconds included; null until the first read. */
    private stored: StoredPlaytime | null = null;
    private storedLoad: Promise<void> | null = null;
    /** Counted, not written yet (ms, sub-second remainder included). */
    private unsavedMs = 0;
    /** Writes in flight: their seconds are still shown, not counted again. */
    private readonly writing = new Set<PlaytimeWrite>();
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
            void (this.keepUnsaved() ? this.settle() : this.flush());
        };
        const offLetGo = this.db.onSaveLetGo(() => {
            this.endStretch();
            return this.flush();
        });
        const offReplaced = this.db.onSaveReplaced(() => forgetUnsavedPlaytime(this.slot));
        // What the last page here could not save. Asked for once the save is
        // open: a write queued before that would hold the queue a failed
        // open's recovery needs.
        void this.db.ready.then(() => this.settle());
        this.document.addEventListener('visibilitychange', visibility);
        win.addEventListener('pagehide', pagehide);
        this.destroyRef.onDestroy(() => {
            offInput();
            offReplaced();
            offLetGo();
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
            this.startCounting('free');
            return;
        }
        this.lockState = 'asking';
        this.lastAsk = at;
        const ticket = this.lockTicket;
        const name = playtimeLockName(saveDatabaseName(this.slot));
        let request: Promise<unknown>;
        try {
            request = locks.request(name, { mode: 'exclusive', ifAvailable: true }, lock => {
                if (ticket !== this.lockTicket) return undefined;
                if (!lock) {
                    this.lockState = 'denied';
                    return undefined;
                }
                this.startCounting('held');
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
            if (ticket === this.lockTicket && this.lockState === 'asking') this.startCounting('free');
        });
    }

    /**
     * This tab counts from here. Another one may have counted since the save
     * was last read, or closed with seconds it could not save: take those
     * in, and read where this device's entry stands.
     */
    private startCounting(state: 'held' | 'free'): void {
        this.lockState = state;
        void this.settle();
        if (this.stored !== null) this.readStored();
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
        this.readStored();
    }

    /**
     * Write the counted seconds now, for a page about to reload (an update,
     * or `AppUpdateService`'s reload over a missing chunk): `pagehide` starts
     * the same write, but the page may be gone before it lands. Resolves true
     * once it is written, at once when there is nothing to write, and false
     * when the write failed (reported as any flush is).
     */
    saveNow(): Promise<boolean> {
        return this.flush();
    }

    /** Write the whole unsaved seconds: false when the write failed. Does nothing when there are none. */
    private flush(): Promise<boolean> {
        if (this.flushTimer !== null) clearTimeout(this.flushTimer);
        this.flushTimer = null;
        this.adoptGeneration();
        const seconds = Math.floor(this.unsavedMs / 1000);
        if (seconds <= 0) return Promise.resolve(true);
        const generation = this.generation;
        const writing: PlaytimeWrite = { ms: seconds * 1000, generation, noted: false };
        this.unsavedMs -= writing.ms;
        this.writing.add(writing);
        const deviceId = this.deviceId();
        const write = this.db.withSaveMutation(generation, () => true, owned =>
            this.save.mutateTownRecords(current => {
                if (!owned() || writing.noted) return { patch: {}, result: null };
                const playtime = addPlaytime(playtimeRecordOf(current.playtime), deviceId, seconds);
                return { patch: { playtime }, result: playtime };
            }));
        return write.then(playtime => {
            this.writing.delete(writing);
            // Noted meanwhile: `stored` already counts them.
            if (playtime !== null && !writing.noted) this.nowStored(playtime, generation);
            this.publish();
        }, (error: unknown) => {
            this.writing.delete(writing);
            // Not written: they go back for the next write, unless a note has
            // them or the save they were counted against has been replaced.
            if (!writing.noted && generation === this.db.saveGeneration && generation === this.generation) {
                this.unsavedMs += writing.ms;
            }
            this.publish();
            throw error;
        }).then(() => true, (error: unknown) => {
            this.crashReports.reportRejection('playtime')(error);
            return false;
        });
    }

    /**
     * Hand every second not known to be in the save to a note in
     * localStorage, those of a write in flight included: whether it lands is
     * no longer this page's to see. False when there is nothing to keep, or
     * no note can be: storage refused it, the save has not been read yet, or
     * a restore is half way (`readPendingRestore`), so it is nobody's.
     */
    private keepUnsaved(): boolean {
        this.adoptGeneration();
        if (this.stored === null || readPendingRestore(this.slot)) return false;
        const counted = Math.floor(this.unsavedMs / 1000) * 1000;
        const writes = this.pendingWrites();
        const seconds = (counted + sumMs(writes)) / 1000;
        if (seconds <= 0) return false;
        if (!writeUnsavedPlaytime(this.slot, readSaveOwner(this.slot), this.stored.own, seconds)) return false;
        this.unsavedMs -= counted;
        for (const write of writes) write.noted = true;
        this.stored = { total: this.stored.total + seconds, own: this.stored.own + seconds };
        this.storedLoad = null; // a read under way does not know of the note
        return true;
    }

    /** Put what the notes for this save hold into it, then drop them. */
    private settle(): Promise<void> {
        const notes = () => readUnsavedPlaytime(this.slot, readSaveOwner(this.slot));
        if (readPendingRestore(this.slot) || notes().length === 0) return Promise.resolve();
        const generation = this.db.saveGeneration;
        const deviceId = this.deviceId();
        const write = this.db.withSaveMutation(generation, () => true, owned =>
            this.save.mutateTownRecords(current => {
                if (!owned()) return { patch: {}, result: null };
                const before = playtimeRecordOf(current.playtime);
                // Read again: another tab may have settled them during the wait.
                const settled = notes();
                const playtime = settled.reduce((record, note) => raisePlaytime(record, deviceId, note.base, note.seconds), before);
                return { patch: playtime === before ? {} : { playtime }, result: { playtime, settled } };
            }));
        return write.then(result => {
            if (result === null) return;
            removeUnsavedPlaytime(result.settled);
            this.nowStored(result.playtime, generation);
            this.publish();
        }).catch(this.crashReports.reportRejection('playtime/unsaved'));
    }

    /** The save holds this record: a read started before it is out of date. */
    private nowStored(record: PmdPlaytimeRecord, generation: number): void {
        if (generation !== this.generation) return;
        this.stored = { total: totalPlaytimeSeconds(record), own: devicePlaytimeSeconds(record, this.deviceId()) };
        this.storedLoad = null;
    }

    /** Writes in flight whose seconds are neither known to be in the save nor in a note. */
    private pendingWrites(): PlaytimeWrite[] {
        return [...this.writing].filter(write => !write.noted && write.generation === this.generation);
    }

    /** Read what the save holds, unless it is known or being read. */
    private loadStored(): void {
        if (this.stored === null && !this.storedLoad) this.readStored();
    }

    private readStored(): void {
        const generation = this.generation;
        const load = this.save.getTownRecords().then(records => {
            if (generation !== this.generation || this.storedLoad !== load) return;
            // With a write in flight the record may or may not hold it: the
            // write says what the save holds when it lands.
            if (this.pendingWrites().length > 0) this.storedLoad = null;
            else this.nowStored(playtimeRecordOf(records.playtime), generation);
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
        this.total.set((this.stored?.total ?? 0) + Math.floor((this.unsavedMs + sumMs(this.pendingWrites())) / 1000));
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

function sumMs(writes: readonly PlaytimeWrite[]): number {
    return writes.reduce((sum, write) => sum + write.ms, 0);
}
