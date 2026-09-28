import { Injectable, inject, signal } from '@angular/core';
import {
    DailyResponseSchema,
    coinPrizeForDayKey,
    hubVisitorForDayKey,
    utcDayKey,
} from '@singularity/pmd-contracts';
import type { CoinFlipPrize, HubVisitor } from '@singularity/pmd-contracts';
import { environment } from '../../../../environments/environment';
import { DAILY } from '../../../shared/config/balance.config';
import { PmdAuthService } from '../auth/pmd-auth.service';

/** The live UTC day's content plus where the answer came from. */
export interface ResolvedDay {
    /** UTC day, e.g. `2026-09-11`. */
    dayKey: string;
    /** Current time from the same authority as the day key. */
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
    /** 'server' = api-time's clock; 'local' = this device's clock (offline). */
    source: 'server' | 'local';
}

/**
 * The daily cycle: which UTC day it is, who is visiting the square, and what
 * today's once-a-day minigame is playing for.
 *
 * Modelled on `RaidScheduleService`, for the same reason and with the same
 * trade. `hubVisitorForDayKey` / `coinPrizeForDayKey` are pure functions of a
 * day key living in `@singularity/pmd-contracts`, and api-time's
 * `GET /pmd/daily` calls the very same functions — so the server's answer and
 * this device's answer are byte-identical whenever the two agree on the day.
 * Asking the server first is what makes them agree across a skewed clock and
 * across a 00:00 UTC boundary; computing locally is what keeps the square
 * populated with the API down (doc 21 §6). `source` is carried through so a
 * caller can tell which it got.
 *
 * Cached for the lifetime of a day key, like the raid's week: the day's
 * content changes at most once a day, so re-asking on every hub entry is
 * noise.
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
    private readonly auth = inject(PmdAuthService);

    /** Last resolution, so UI can read the day without re-fetching. */
    readonly current = signal<ResolvedDay | null>(null);

    private inFlight: Promise<ResolvedDay> | null = null;

    private apiUrl(path: string): string {
        return `${environment.apiBaseUrl.replace(/\/+$/, '')}${path}`;
    }

    /**
     * The local-clock answer. Always available, never authoritative — and
     * never null: `utcDayKey` produces a well-formed key by construction, so
     * the generators cannot refuse it.
     */
    localDay(now: Date = new Date()): ResolvedDay {
        const dayKey = utcDayKey(now);
        return {
            dayKey,
            serverTime: now.toISOString(),
            visitor: hubVisitorForDayKey(dayKey)!,
            prize: coinPrizeForDayKey(dayKey)!,
            source: 'local',
        };
    }

    /**
     * Resolve the live day, preferring the server. Never throws and never
     * blocks the hub for long: any failure falls back to the local clock.
     */
    async resolve(opts: { timeoutMs?: number } = {}): Promise<ResolvedDay> {
        const cached = this.current();
        if (cached && cached.source === 'server' && cached.dayKey === utcDayKey(new Date())) {
            return cached;
        }
        this.inFlight ??= this.fetchDay(opts.timeoutMs ?? DAILY.dayRequestTimeoutMs).finally(() => {
            this.inFlight = null;
        });
        return this.inFlight;
    }

    private async fetchDay(timeoutMs: number): Promise<ResolvedDay> {
        const fallback = this.localDay();
        try {
            // The day must never be what makes the hub feel broken: if
            // api-time is slow, take the local answer and move on.
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), timeoutMs);
            let res: Response;
            try {
                res = await fetch(this.apiUrl('/pmd/daily'), {
                    headers: await this.authHeaders(),
                    signal: controller.signal,
                });
            } finally {
                clearTimeout(timer);
            }
            if (!res.ok) {
                this.current.set(fallback);
                return fallback;
            }
            // Validated with the same schema the server serialized with, so a
            // deployment skew degrades to the local computation instead of
            // putting a half-shaped visitor in the square.
            const parsed = DailyResponseSchema.safeParse(await res.json());
            if (!parsed.success) {
                console.warn('[Daily] unexpected /pmd/daily shape — using the local clock');
                this.current.set(fallback);
                return fallback;
            }
            const resolved: ResolvedDay = {
                dayKey: parsed.data.dayKey,
                serverTime: parsed.data.serverTime,
                visitor: parsed.data.visitor,
                prize: parsed.data.coinPrize,
                source: 'server',
            };
            if (resolved.dayKey !== fallback.dayKey) {
                console.info(
                    `[Daily] clock skew: this device says ${fallback.dayKey}, server says ${resolved.dayKey} — using the server`,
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
     * Bearer header when we have one. `GET /pmd/daily` is `@Public()` in
     * api-time (doc 21 §4.2), so a guest gets the server's day too; the token
     * only lets the route's throttle count a signed-in player by account
     * rather than by IP. Until 2026-09-28 the route was guarded, and a read
     * sent without a token — a guest, or a refresh that could not reach
     * api-time — 401'd onto the local computation.
     */
    private async authHeaders(): Promise<Record<string, string>> {
        const token = await this.auth.getValidAccessToken().catch(() => null);
        return token ? { Authorization: `Bearer ${token}` } : {};
    }
}
