import { Injectable, inject, signal } from '@angular/core';
import { coinPrizeForDayKey, gameDayKey, hubVisitorForDayKey } from '@singularity/pmd-contracts';
import type { CoinFlipPrize, HubVisitor } from '@singularity/pmd-contracts';
import { DAILY } from '../../../shared/config/balance.config';
import { ServerClock } from '../../../core/services/clock/server-clock.service';

/** The live game day's content plus where the answer came from. */
export interface ResolvedDay {
    /** Game day (02:00 America/New_York boundary), e.g. `2026-09-11`. */
    dayKey: string;
    /** `ServerClock.now()` when it was resolved, ISO. */
    serverTime: string;
    visitor: HubVisitor;
    /**
     * The pot today's daily minigame plays for — advertised even offline.
     *
     * Named for what it IS rather than for the wire field it arrives in:
     * api-time still serves it as `coinPrize` from a `CoinFlipPrize`
     * generator, because the daily used to be a coin flip and the contract
     * in `@singularity/pmd-contracts` is deployed. Renaming it there is a
     * server change, not a client one — so the wire name stays and this is
     * the only place the two are tied together.
     */
    prize: CoinFlipPrize;
    /**
     * 'server' = the day on api-time's clock (`ServerClock.trusted`);
     * 'local' = this device's clock (offline).
     */
    source: 'server' | 'local';
}

/**
 * The daily cycle: which game day it is, who is visiting the square, and what
 * today's once-a-day minigame is playing for.
 *
 * Modelled on `RaidScheduleService`, for the same reason and with the same
 * trade. `hubVisitorForDayKey` / `coinPrizeForDayKey` are pure functions of a
 * day key living in `@singularity/pmd-contracts`, and api-time's
 * `GET /pmd/daily` calls the very same functions — so the server's answer and
 * this device's answer are byte-identical whenever the two agree on the day.
 *
 * ## The day is the clock's, 2026-10-04 (#1453)
 *
 * Which day it is comes from `ServerClock.gameDay()`, the game day on
 * api-time's clock, and the clock owns the one `GET /pmd/daily` request. The
 * body that request returns is used when its `dayKey` is that game day;
 * otherwise the same contracts functions run here. The server's `dayKey` is
 * advisory, never the authority: an api-time still on the UTC rule keys the
 * UTC day, and believing it would split the day between 00:00Z and the game
 * day's 02:00 New York boundary. `source` follows `ServerClock.trusted` —
 * the content is the same either way, what differs is whose clock chose it.
 *
 * Cached for the lifetime of a game day: the content changes at most once a
 * day, so re-asking on every hub entry is noise.
 *
 * ## This service no longer claims anything, 2026-09-20
 *
 * The daily used to be a coin flip, and it had a `claimCoinFlip()` that
 * asked `POST /pmd/daily/claim` to ROLL it: a one-shot reward whose outcome
 * a client decides is a reward a client always wins, so the server owned the
 * coin and this side mirrored the row.
 *
 * The daily is now the Daily Dig, a ten-second skill round, and that trade
 * is not available: the server cannot see which moles were hit, so there is
 * no outcome for it to own. Scoring, pricing and the once-a-day bound all
 * live on this side now (`daily-records.ts`), and the claim call is gone
 * rather than kept as a shape whose answer nobody uses.
 *
 * The ROUTE and its contract are untouched and still deployed — removing
 * them is an api-time change, not a client one. What this service still
 * wants from the server is the thing it was always best at: **which day it
 * is**, and what that day's pot is, both of which `GET /pmd/daily` answers
 * and both of which degrade to the identical local computation.
 *
 * Nothing here throws.
 */
@Injectable({ providedIn: 'root' })
export class DailyCycleService {
    private readonly clock = inject(ServerClock);

    /** Last resolution, so UI can read the day without re-fetching. */
    readonly current = signal<ResolvedDay | null>(null);

    /**
     * The answer for an instant on this clock, computed here. Always
     * available and never null: `gameDayKey` produces a well-formed key by
     * construction, so the generators cannot refuse it. `source` is what the
     * clock's trust says, since the content is identical either way.
     */
    localDay(now: Date = this.clock.now()): ResolvedDay {
        const dayKey = gameDayKey(now);
        return {
            dayKey,
            serverTime: now.toISOString(),
            visitor: hubVisitorForDayKey(dayKey)!,
            prize: coinPrizeForDayKey(dayKey)!,
            source: this.clock.trusted() ? 'server' : 'local',
        };
    }

    /**
     * Resolve the live day, preferring the server's clock. Never throws and
     * never blocks the hub for long: an unreachable api-time leaves the
     * clock untrusted and the day is the device's.
     */
    async resolve(opts: { timeoutMs?: number } = {}): Promise<ResolvedDay> {
        const cached = this.current();
        if (cached?.source === 'server' && this.clock.trusted() && cached.dayKey === this.clock.gameDay()) {
            return cached;
        }
        await this.clock.ensureSynced(opts.timeoutMs ?? DAILY.dayRequestTimeoutMs);
        const resolved = this.dayNow();
        this.current.set(resolved);
        return resolved;
    }

    /** Today on the clock, with the server's content when it is for today. */
    private dayNow(): ResolvedDay {
        const day = this.localDay();
        const body = this.clock.daily();
        if (!body) return day;
        if (body.dayKey !== day.dayKey) {
            // An api-time on the UTC rule (no `dayRule`), or a body from
            // before the rollover: same functions, computed here instead.
            console.info(`[Daily] server keyed ${body.dayKey}, game day is ${day.dayKey} — computing it here`);
            return day;
        }
        return { ...day, visitor: body.visitor, prize: body.coinPrize };
    }
}
