import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import {
    DailyResponseSchema,
    gameDayKey,
    gameWeekKey,
    nextGameDayRollover,
} from '@singularity/pmd-contracts';
import type { DailyResponse } from '@singularity/pmd-contracts';
import { DAILY } from '../../../shared/config/balance.config';
import { pmdApiFetch } from '../../../shared/lib/http/pmd-api';

/** Everything the clock knows, as `__pmdTestApi.serverClockState()` reports it. */
export interface ServerClockState {
    /** `now()`, ISO. */
    now: string;
    /** This device's own `Date.now()`, ISO, for comparison. */
    deviceNow: string;
    /** Server minus device at the last sync (or pin), ms. 0 before any. */
    offsetMs: number;
    /** Round trip of the last good sync, ms; null before one. */
    rttMs: number | null;
    trusted: boolean;
    gameDay: string;
    gameWeek: string;
    /** The test API has pinned the clock; network syncs are ignored. */
    pinned: boolean;
}

/**
 * The client's clock is the server's (owner decision 2026-10-04, #1453).
 *
 * Every shared "which day is it" — the hub visitor, the daily pot, the board,
 * the raid week — is a pure function of an instant, and two players agree on
 * the answer only if they agree on the instant. A device clock is neither
 * trustworthy nor necessarily right, so this asks api-time once and carries
 * its answer forward:
 *
 * - **Sync.** It owns the one `GET /pmd/daily` request. The offset is
 *   `serverTime - midpoint(Date.now() before, after)`, which halves the round
 *   trip on the assumption that the server stamped its answer half-way
 *   through it.
 * - **Advance.** From then on `now()` is the server instant plus
 *   `performance.now()` elapsed since the sync — the monotonic clock, so a
 *   device clock wound mid-session moves nothing here. The town lighting
 *   and the lake read this instant in New York civil time.
 * - **Re-sync** when the tab comes back (`visibilitychange` to visible, or
 *   window focus) and periodically while visible, never more often than
 *   `DAILY.clockResyncMinIntervalMs`. `performance.now()` may not count a
 *   device sleep, and a re-sync on return is what corrects it.
 * - **Offline.** Before the first good sync, `now()` is this device's clock
 *   and `trusted` is false. A sync that fails later drops `trusted` but keeps
 *   advancing from the last good sample, which is still the best estimate
 *   there is and does not make the day jump back and forth as a connection
 *   flaps. Nothing here throws.
 *
 * `gameDay` is a signal, flipped by one timer armed at `nextGameDayRollover`
 * and re-armed whenever the time base moves. `onSync` tells a listener (the
 * town lighting) that it moved.
 *
 * The first request is made by the first caller of `ensureSynced` — the
 * daily cycle and the raid schedule, on hub entry — not by construction, so
 * a spec that only reads the day never reaches for the network.
 */
@Injectable({ providedIn: 'root' })
export class ServerClock {

    private readonly _trusted = signal(false);
    /** False until the first good sync, and whenever the latest one failed. */
    readonly trusted = this._trusted.asReadonly();

    private readonly _gameDay = signal(gameDayKey(new Date()));
    /** Today's game day key on this clock, e.g. `2026-10-04`. */
    readonly gameDay = this._gameDay.asReadonly();

    private readonly _daily = signal<DailyResponse | null>(null);
    /**
     * The body of the last good `GET /pmd/daily`. Its `dayKey` is advisory:
     * an older api-time keys the UTC day, so a reader compares it with
     * `gameDay()` before using the content it carries.
     */
    readonly daily = this._daily.asReadonly();

    private readonly _deviceOffsetMs = signal<number | null>(null);
    /**
     * Server minus this device's own clock (`Date.now()`) at the last good
     * sync (or pin), ms: positive when the device is SLOW. Null before the
     * server has answered once. A failed re-sync keeps it, since a lost
     * connection says nothing about the device's clock. What
     * `deviceClockSkew` and the clock notice read (doc 52 §8).
     */
    readonly deviceOffsetMs = this._deviceOffsetMs.asReadonly();

    /** Server epoch ms at `anchorMono`; null = no sample, use the device clock. */
    private anchorEpoch: number | null = null;
    private anchorMono = 0;
    private offsetMs = 0;
    private rttMs: number | null = null;

    /** A consumer has asked for the server; until then nothing re-syncs. */
    private started = false;
    private pinned = false;
    private lastAttemptMono = Number.NEGATIVE_INFINITY;
    private inFlight: Promise<boolean> | null = null;
    private rolloverTimer: ReturnType<typeof setTimeout> | undefined;
    private readonly listeners = new Set<() => void>();

    private keeping = false;
    private readonly destroyRef = inject(DestroyRef);

    /**
     * Start keeping time: re-read the day when the tab returns, resync on an
     * interval, and wake at the day's rollover. Idempotent. The app calls it
     * once at boot (`provideGameClock()`); a clock that was only built reads
     * the time and arms nothing.
     */
    start(): void {
        if (this.keeping) return;
        this.keeping = true;
        const onReturn = () => {
            // A timer is throttled in a hidden tab and stopped in a sleeping
            // one, so the day is re-read before (and whether or not) a sync.
            this.refreshDay();
            this.maybeResync();
        };
        const onVisibility = () => {
            if (document.visibilityState === 'visible') onReturn();
        };
        document.addEventListener('visibilitychange', onVisibility);
        window.addEventListener('focus', onReturn);
        const periodic = setInterval(() => this.maybeResync(), DAILY.clockResyncIntervalMs);
        this.armRollover();

        this.destroyRef.onDestroy(() => {
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener('focus', onReturn);
            clearInterval(periodic);
            clearTimeout(this.rolloverTimer);
            this.listeners.clear();
        });
    }

    /** The current instant on the server's clock (this device's, untrusted). */
    now(): Date {
        if (this.anchorEpoch === null) return new Date();
        return new Date(this.anchorEpoch + (performance.now() - this.anchorMono));
    }

    /** The raid week of `now()`, e.g. `2026-W41`. */
    gameWeek(): string {
        return gameWeekKey(this.now());
    }

    /**
     * Be told whenever the time base moves: a sync, a change of trust, a pin.
     * Returns the unsubscribe.
     */
    onSync(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /**
     * Sync unless already trusted — what a consumer awaits before reading the
     * day. Untrusted, it asks again every time (coalesced), so being offline
     * once is not being offline for the session.
     */
    ensureSynced(timeoutMs: number = DAILY.dayRequestTimeoutMs): Promise<boolean> {
        if (this.pinned || this._trusted()) return Promise.resolve(this._trusted());
        return this.sync(timeoutMs);
    }

    /** Ask api-time now. Resolves `trusted`; never rejects. */
    sync(timeoutMs: number = DAILY.dayRequestTimeoutMs): Promise<boolean> {
        if (this.pinned) return Promise.resolve(this._trusted());
        this.started = true;
        this.inFlight ??= this.request(timeoutMs).finally(() => {
            this.inFlight = null;
        });
        return this.inFlight;
    }

    /**
     * Test hook (`__pmdTestApi.serverClock`): pin the offset from this
     * device's clock and/or the trust flag, and ignore the network until
     * `unpin()`. An omitted field keeps its current value.
     */
    pin(opts: { offsetMs?: number; trusted?: boolean }): void {
        this.pinned = true;
        if (opts.offsetMs !== undefined && Number.isFinite(opts.offsetMs)) {
            this.offsetMs = opts.offsetMs;
            this.anchorEpoch = Date.now() + opts.offsetMs;
            this.anchorMono = performance.now();
            this._deviceOffsetMs.set(opts.offsetMs);
        }
        if (opts.trusted !== undefined) this._trusted.set(opts.trusted);
        this.moved();
    }

    /** Release a pin: back to the device clock, untrusted, until the next sync. */
    unpin(): void {
        if (!this.pinned) return;
        this.pinned = false;
        this.anchorEpoch = null;
        this.offsetMs = 0;
        this.rttMs = null;
        this._deviceOffsetMs.set(null);
        this._daily.set(null);
        this._trusted.set(false);
        this.moved();
    }

    state(): ServerClockState {
        return {
            now: this.now().toISOString(),
            deviceNow: new Date().toISOString(),
            offsetMs: this.offsetMs,
            rttMs: this.rttMs,
            trusted: this._trusted(),
            gameDay: this._gameDay(),
            gameWeek: this.gameWeek(),
            pinned: this.pinned,
        };
    }

    private maybeResync(): void {
        if (!this.started || this.pinned || document.visibilityState === 'hidden') return;
        if (performance.now() - this.lastAttemptMono < DAILY.clockResyncMinIntervalMs) return;
        void this.sync();
    }

    private async request(timeoutMs: number): Promise<boolean> {
        this.lastAttemptMono = performance.now();
        try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), timeoutMs);
            let res: Response;
            let before: number;
            let after: number;
            let afterMono: number;
            try {
                before = Date.now();
                // `@Public()`, so a guest gets the server's clock too. The
                // session cookies go with it (as with every api-time call),
                // which lets the route's `clock-read` throttle count a
                // signed-in player by account, not by IP. No session to
                // renew on a 401: a renewal inside the measured round trip
                // would be counted as clock offset.
                res = await pmdApiFetch('/pmd/daily', { signal: controller.signal });
                after = Date.now();
                afterMono = performance.now();
            } finally {
                clearTimeout(timer);
            }
            if (!res.ok) return this.failed();
            // The same schema the server serialised with, so a deployment
            // skew reads as "no answer" rather than as a half-shaped day.
            const parsed = DailyResponseSchema.safeParse(await res.json());
            const serverMs = parsed.success ? Date.parse(parsed.data.serverTime) : Number.NaN;
            if (!parsed.success || !Number.isFinite(serverMs)) {
                console.warn('[ServerClock] unexpected /pmd/daily shape — keeping the local clock');
                return this.failed();
            }
            // Pinned while the request was out: the pin wins.
            if (this.pinned) return this._trusted();
            this.offsetMs = serverMs - (before + (after - before) / 2);
            this.rttMs = after - before;
            this.anchorEpoch = after + this.offsetMs;
            this.anchorMono = afterMono;
            this._deviceOffsetMs.set(this.offsetMs);
            this._daily.set(parsed.data);
            this._trusted.set(true);
            this.moved();
            return true;
        } catch {
            return this.failed();
        }
    }

    private failed(): boolean {
        if (this.pinned) return this._trusted();
        if (this._trusted()) {
            this._trusted.set(false);
            this.moved();
        }
        return false;
    }

    /** The time base moved: re-read the day, re-arm the rollover, tell listeners. */
    private moved(): void {
        this.refreshDay();
        for (const listener of this.listeners) listener();
    }

    private refreshDay(): void {
        this._gameDay.set(gameDayKey(this.now()));
        this.armRollover();
    }

    private armRollover(): void {
        if (!this.keeping) return;
        clearTimeout(this.rolloverTimer);
        const now = this.now();
        const delay = nextGameDayRollover(now).getTime() - now.getTime();
        // Re-read the day when it fires rather than assume it flipped: a
        // timer can land a millisecond early against `now()`, and then this
        // simply re-arms for the remainder.
        this.rolloverTimer = setTimeout(() => this.refreshDay(), Math.max(1, delay));
    }
}
