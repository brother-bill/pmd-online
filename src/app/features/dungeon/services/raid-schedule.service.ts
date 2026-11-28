import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { RaidResponseSchema, gameWeekKey, pmdDaily, raidForWeekKey } from '@singularity/pmd-contracts';
import type { RaidWeek } from '@singularity/pmd-contracts';
import { DAILY } from '../../../shared/config/balance.config';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';
import { nextGameWeekRollover } from '../../../shared/lib/time/game-week';

/** A resolved raid week plus where the answer came from. */
export interface ResolvedRaidWeek {
    weekKey: string;
    raid: RaidWeek;
    /**
     * 'server' = api-time's answer, or the game week on its clock
     * (`ServerClock.trusted`); 'local' = this device's clock (offline).
     */
    source: 'server' | 'local';
}

/**
 * A week's raid looked up by its key (`GET /pmd/raid?week=`): api-time's
 * answer, a stored override or the rotation, or the rotation's here.
 */
export interface ScheduledRaidWeek {
    weekKey: string;
    raid: RaidWeek;
    /** 'server' = api-time answered for this week; 'local' = `raidForWeekKey` (offline, or a refusal). */
    source: 'server' | 'local';
}

/**
 * Which weekly raid is live.
 *
 * The raid is a pure function of the clock, and a client clock is
 * neither trustworthy nor necessarily correct — a device that is a day fast,
 * or two players either side of a Monday 00:00 UTC boundary, would resolve
 * DIFFERENT legendaries and then start the same seeded run against different
 * bosses. api-time answers from one shared clock, so everyone agrees.
 *
 * The local computation is kept as the offline fallback, exactly like the
 * daily board (doc 05 §2): the game must stay playable with the API down, and
 * a solo player with no network still gets a coherent raid. The trade is that
 * an offline player can drift from the party — which is why `source` is
 * carried through, and why a party follow refuses a raid whose week does not
 * match what the starter announced.
 *
 * Cached for the process lifetime of a week key: the schedule changes at most
 * once a week, so re-asking on every hub entry is pure noise.
 *
 * ## The week is the game week, 2026-10-04 (#1453)
 *
 * The week rolls with the game day, on Monday at 02:00 New York time, read
 * off `ServerClock` (`gameWeekKey(clock.now())`). `GET /pmd/raid`'s answer
 * is taken when its `weekKey` is that week. When it is not and the clock is
 * trusted, the server is an api-time still on the UTC week (it runs six or
 * seven hours ahead of the game week every Monday), so its key is advisory
 * like the daily's and the week is computed here, with the same
 * `raidForWeekKey`. With an untrusted clock the server's week still wins: it
 * is the better clock of the two.
 */
@Injectable({ providedIn: 'root' })
export class RaidScheduleService {
    private readonly clock = inject(ServerClock);
    /** `GET /pmd/raid`, through its route definition (`pmdRoute`). */
    private readonly http = inject(HttpClient);

    /** Last resolution, exposed so UI can show the boss without re-fetching. */
    readonly current = signal<ResolvedRaidWeek | null>(null);

    private inFlight: Promise<ResolvedRaidWeek> | null = null;

    /**
     * Next game week's raid, as last read (`resolveNextWeek`): what the
     * gate's event panel names as "Next week". Null until first asked.
     */
    readonly nextWeek = signal<ScheduledRaidWeek | null>(null);

    private nextInFlight: Promise<ScheduledRaidWeek> | null = null;

    /**
     * The game week on this clock, computed here. Always available.
     * `gameWeekKey` only produces well-formed keys, so `raidForWeekKey`
     * cannot refuse one. `source` is what the clock's trust says, as the
     * daily cycle's is.
     */
    localWeek(now: Date = this.clock.now()): ResolvedRaidWeek {
        const weekKey = gameWeekKey(now);
        return {
            weekKey,
            raid: raidForWeekKey(weekKey)!,
            source: this.clock.trusted() ? 'server' : 'local',
        };
    }

    /**
     * Resolve the live week, preferring the server. Never throws and never
     * blocks the hub for long: any failure falls back to the local clock.
     */
    async resolve(opts: { timeoutMs?: number } = {}): Promise<ResolvedRaidWeek> {
        const cached = this.current();
        if (cached && cached.source === 'server' && cached.weekKey === this.clock.gameWeek()) {
            return cached;
        }
        this.inFlight ??= this.fetchWeek(opts.timeoutMs ?? DAILY.dayRequestTimeoutMs).finally(() => {
            this.inFlight = null;
        });
        return this.inFlight;
    }

    private async fetchWeek(timeoutMs: number): Promise<ResolvedRaidWeek> {
        // The week is read off the clock, so the clock goes first (coalesced
        // with the daily cycle's sync when both resolve on hub entry).
        await this.clock.ensureSynced(timeoutMs);
        const fallback = this.localWeek();
        try {
            // A raid must never be what makes the hub feel broken: if api-time
            // is slow, take the local answer and move on.
            // No session to renew, deliberately: `GET /pmd/raid` is
            // `@Public()` in api-time (doc 21 §4.2) — the week is the same
            // for everyone. Validated with the same schema the server
            // serialized with, so a deployment skew (frontend ahead of
            // api-time) degrades to the local fallback instead of feeding a
            // half-shaped raid into a run.
            const answer = await pmdRoute(pmdDaily.pmdGetRaid, {}, { http: this.http, schema: RaidResponseSchema, timeoutMs });
            if (!answer.ok) {
                if (answer.refusal === 'malformed') console.warn('[Raid] unexpected /pmd/raid shape — using local clock');
                this.current.set(fallback);
                return fallback;
            }
            const server: ResolvedRaidWeek = {
                weekKey: answer.data.weekKey,
                raid: answer.data.raid,
                source: 'server',
            };
            let resolved = server;
            if (server.weekKey !== fallback.weekKey) {
                const trusted = this.clock.trusted();
                if (trusted) resolved = fallback;
                console.info(
                    `[Raid] server says ${server.weekKey}, game week is ${fallback.weekKey} — using ${trusted ? 'the game week' : 'the server'}`,
                );
            }
            this.current.set(resolved);
            return resolved;
        } catch {
            this.current.set(fallback);
            return fallback;
        }
    }

    /**
     * Next game week's raid, preferring api-time (#4967: it stores
     * per-week overrides, so the rotation is no longer the whole answer).
     * Never throws: offline, on any refusal, or on an answer for another
     * week it is `raidForWeekKey`'s, unless api-time already answered for
     * that same week, whose answer is kept.
     *
     * Not cached past the request, unlike the live week: an override for
     * next week can be set during this one, and the gate asks once per
     * opening, under the route's `clock-read` throttle. The live week's
     * resolution (`resolve`) is untouched by this.
     */
    async resolveNextWeek(opts: { timeoutMs?: number } = {}): Promise<ScheduledRaidWeek> {
        this.nextInFlight ??= this.fetchNextWeek(opts.timeoutMs ?? DAILY.dayRequestTimeoutMs).finally(() => {
            this.nextInFlight = null;
        });
        return this.nextInFlight;
    }

    private async fetchNextWeek(timeoutMs: number): Promise<ScheduledRaidWeek> {
        // Which week is "next" is read off the clock, so the clock goes first.
        await this.clock.ensureSynced(timeoutMs);
        const weekKey = gameWeekKey(nextGameWeekRollover(this.clock.now()));
        const known = this.nextWeek();
        const fallback: ScheduledRaidWeek =
            known?.weekKey === weekKey && known.source === 'server'
                ? known
                : { weekKey, raid: raidForWeekKey(weekKey)!, source: 'local' };
        let resolved = fallback;
        try {
            const answer = await pmdRoute(pmdDaily.pmdGetRaid, { query: { week: weekKey } }, { http: this.http, schema: RaidResponseSchema, timeoutMs });
            if (answer.ok && answer.data.weekKey === weekKey) {
                resolved = { weekKey, raid: answer.data.raid, source: 'server' };
            } else if (answer.ok) {
                console.warn(`[Raid] asked /pmd/raid for ${weekKey}, got ${answer.data.weekKey} — using the rotation`);
            } else if (answer.refusal === 'malformed') {
                console.warn('[Raid] unexpected /pmd/raid?week shape — using the rotation');
            }
        } catch {
            /* the rotation's answer stands */
        }
        this.nextWeek.set(resolved);
        return resolved;
    }
}
