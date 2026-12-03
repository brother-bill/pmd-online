import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import type { ServerNotice, ServerRelease } from '@singularity/pmd-contracts';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { BALANCE } from '../../../shared/config/balance.config';

/**
 * What a source of server notices heard on one answer. Today that source is
 * the presence heartbeat's 204 (`X-PMD-Notice`, `X-PMD-Release`); the world
 * relay's restart notice can report through the same shape later, with
 * `release: null` (the relay names no API build).
 */
export interface ServerNoticeReport {
    /** The notice the answer carried, or null for none (absent or malformed). */
    readonly notice: ServerNotice | null;
    /** The API build the answer named, or null when it named none: the last one heard stands. */
    readonly release: ServerRelease | null;
}

/** The instant (epoch ms) a notice begins. */
export function serverNoticeStartsAt(notice: ServerNotice): number {
    return Date.parse(notice.startsAt);
}

/** The last instant (epoch ms) a notice is shown: its expected end plus the grace. */
export function serverNoticeEndsAt(notice: ServerNotice, graceMs: number = BALANCE.serverNotice.graceMs): number {
    return serverNoticeStartsAt(notice) + notice.seconds * 1000 + graceMs;
}

/**
 * Whole minutes until a notice begins, as "in about N minutes" says them:
 * rounded UP, and never below 1, so the last minute reads "about 1 minute"
 * rather than "about 0 minutes".
 */
export function serverNoticeMinutes(notice: ServerNotice, nowMs: number): number {
    return Math.max(1, Math.ceil((serverNoticeStartsAt(notice) - nowMs) / 60_000));
}

interface HeldNotice {
    readonly notice: ServerNotice;
    /** The release the tab heard when the notice first arrived: a different one ends it. */
    readonly release: ServerRelease | null;
}

/**
 * The planned restart notice (owner, 2026-12-03): an operator, or the API's
 * own deploy, stores a notice, and every heartbeat's 204 carries it until it
 * is cleared. This holds the one notice the tab is showing and decides when
 * it ends; `ServerNoticeBannerComponent` draws it.
 *
 * - **Shown** while the latest answer still carries it, the server clock is
 *   no later than `startsAt + seconds + BALANCE.serverNotice.graceMs`, and
 *   the release the tab hears is still the one it heard when the notice
 *   arrived. That baseline, rather than `notice.release` itself, is the
 *   comparison because a deploy's notice names its TARGET build (the admin
 *   contract's `PmdAdminServerNotice.release`), so the tab hears a different
 *   release than the notice's for the whole run-up; a manual notice names
 *   the release serving when it was set, where the two agree.
 * - **Ended** when an answer comes back without it, its time is past, or a
 *   different release answers. An ended notice's id is remembered as done,
 *   so a replica that lags behind the clear (or the old build answering
 *   again mid-rollout) never brings it back. A new id is a new notice.
 * - **A failed answer changes nothing**: the caller reports only the
 *   answers it got. While the server is down the notice stays up on its
 *   own clock, which is the point of it.
 * - **The save syncs again right after**: a release change, or the end of a
 *   notice that had begun, calls `SyncService.markDirty()`, so a checkpoint
 *   the restart refused does not wait for the next one.
 * - **Dismissed** is per id: the player has read THIS notice, and a new one
 *   comes back.
 *
 * Nothing calls it in the community build: its heartbeat never starts.
 */
@Injectable({ providedIn: 'root' })
export class ServerNoticeService {
    private readonly clock = inject(ServerClock);
    private readonly sync = inject(SyncService);

    private readonly held = signal<HeldNotice | null>(null);
    private readonly dismissedId = signal<string | null>(null);
    private readonly nowMs = signal(0);
    private release: ServerRelease | null = null;
    private readonly done = new Set<string>();
    private ticker: ReturnType<typeof setInterval> | null = null;

    /** The notice the tab holds, dismissed or not; null for none. */
    readonly notice = computed(() => this.held()?.notice ?? null);

    /** The held notice has begun: the server is restarting (or down) now. */
    readonly started = computed(() => {
        const notice = this.notice();
        return !!notice && this.nowMs() >= serverNoticeStartsAt(notice);
    });

    /** Whole minutes until the held notice begins (see `serverNoticeMinutes`); 0 with none. */
    readonly minutes = computed(() => {
        const notice = this.notice();
        return notice ? serverNoticeMinutes(notice, this.nowMs()) : 0;
    });

    /** A notice is on screen: held and not dismissed. */
    readonly visible = computed(() => {
        const notice = this.notice();
        return !!notice && notice.id !== this.dismissedId();
    });

    /**
     * The banner's height on screen in CSS px, 0 while it is not: the
     * connection banner stacks itself clear of it (the two share a place).
     */
    readonly bannerHeightPx = signal(0);

    constructor() {
        inject(DestroyRef).onDestroy(() => this.stopTicker());
    }

    /** One answer's notice and release (a failed request is not reported at all). */
    heard(report: ServerNoticeReport): void {
        const now = this.now();
        const previous = this.release;
        if (report.release !== null) this.release = report.release;
        const releaseChanged = previous !== null && report.release !== null && report.release !== previous;

        let syncAgain = releaseChanged;
        const held = this.held();
        if (held) {
            const sameNotice = report.notice?.id === held.notice.id;
            const otherRelease = held.release !== null && this.release !== null && this.release !== held.release;
            if (!sameNotice || otherRelease || now > serverNoticeEndsAt(held.notice)) {
                // Always end it: `syncAgain ||= this.end(...)` would skip the call once the release moved.
                const begun = this.end(held, now);
                syncAgain ||= begun;
            } else {
                // The same notice, its fields as the server now has them; a
                // baseline still unknown is the first release heard with it.
                this.held.set({ notice: report.notice ?? held.notice, release: held.release ?? this.release });
            }
        }

        // A notice heard on the answer that changed the release waits a beat:
        // it may be the old build's, a moment from being cleared.
        const offered = report.notice;
        if (!this.held() && offered && !releaseChanged && !this.done.has(offered.id)) {
            if (now > serverNoticeEndsAt(offered)) this.done.add(offered.id);
            else {
                this.held.set({ notice: offered, release: this.release });
                this.startTicker();
            }
        }

        if (syncAgain) this.sync.markDirty();
    }

    /** The player dismissed the notice on screen; a notice with another id still shows. */
    dismiss(): void {
        const notice = this.notice();
        if (notice) this.dismissedId.set(notice.id);
    }

    /** The server clock, kept in `nowMs` for the computed reads. */
    private now(): number {
        const now = this.clock.now().getTime();
        this.nowMs.set(now);
        return now;
    }

    /** Hide `held` for good. True when it had begun, so the save owes a push. */
    private end(held: HeldNotice, now: number): boolean {
        this.done.add(held.notice.id);
        this.held.set(null);
        this.stopTicker();
        return now >= serverNoticeStartsAt(held.notice);
    }

    private startTicker(): void {
        if (this.ticker) return;
        this.ticker = setInterval(() => this.tick(), BALANCE.serverNotice.tickMs);
    }

    private stopTicker(): void {
        if (this.ticker) clearInterval(this.ticker);
        this.ticker = null;
    }

    /** Between answers: the minutes move on, and a notice past its end goes. */
    private tick(): void {
        const now = this.now();
        const held = this.held();
        if (!held) return this.stopTicker();
        if (now > serverNoticeEndsAt(held.notice) && this.end(held, now)) this.sync.markDirty();
    }
}
