import { Injectable, inject, signal } from '@angular/core';
import {
    ClaimDailyResponseSchema,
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
    visitor: HubVisitor;
    /** What today's winning flip pays — advertised even offline. */
    coinPrize: CoinFlipPrize;
    /** 'server' = api-time's clock; 'local' = this device's clock (offline). */
    source: 'server' | 'local';
}

/**
 * What a coin-flip claim did. The two refusals are deliberately distinct
 * from a loss: nothing was spent, and saying so is the whole point.
 */
export type CoinFlipOutcome =
    | { kind: 'won'; dayKey: string; prize: CoinFlipPrize; alreadyClaimed: boolean }
    | { kind: 'lost'; dayKey: string; alreadyClaimed: boolean }
    /**
     * No account to record the flip against — a real guest, not a player
     * whose token merely could not be minted. Today's flip is still there.
     */
    | { kind: 'signed-out' }
    /** The server never answered. Today's flip is still there. */
    | { kind: 'offline' };

/**
 * The daily cycle: which UTC day it is, who is visiting the square, and the
 * once-a-day coin flip.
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
 * **The one thing that is NOT computed locally is the flip's outcome.** It is
 * a one-shot reward, and a client that rolls its own coin always wins — so
 * `claimCoinFlip` asks the server and reports `offline` rather than rolling.
 * A flip whose prize evaporates is worse than no flip, so an unreachable
 * server leaves today's flip unspent and still there on reconnect. That is
 * the one place in this service where "less" is the honest answer; everything
 * else degrades to the identical local computation.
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

    /** Signed in? The dialog shows the sign-in line instead of a Flip button. */
    get signedIn(): boolean {
        return this.auth.isSignedIn();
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
            visitor: hubVisitorForDayKey(dayKey)!,
            coinPrize: coinPrizeForDayKey(dayKey)!,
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
                visitor: parsed.data.visitor,
                coinPrize: parsed.data.coinPrize,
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
     * Claim today's coin flip.
     *
     * The request carries no day: api-time stamps its own UTC day and keys
     * the claim row `(user, dayKey, kind)`, so winding the device clock
     * forward buys nothing. The route is idempotent — a replay returns the
     * STORED outcome with `alreadyClaimed: true` rather than re-rolling,
     * which is also what makes a lost response harmless: the flip that landed
     * but never reached us is re-read, not re-rolled.
     *
     * Refusals (`signed-out`, `offline`) leave the flip unspent on both
     * sides. The caller writes nothing for them.
     */
    async claimCoinFlip(opts: { timeoutMs?: number } = {}): Promise<CoinFlipOutcome> {
        const token = await this.auth.getValidAccessToken();
        if (!token) {
            // A missing token is NOT a missing account. A refresh that could
            // not reach api-time returns null with the session fully intact,
            // and this branch used to answer that with "no name in the book,
            // sign in" — at a player whose name was in the book, and who had
            // no action to take. That case is what it actually is: the post
            // is down, and the flip keeps until it is running again.
            return this.auth.isSignedIn() ? { kind: 'offline' } : { kind: 'signed-out' };
        }

        const controller = new AbortController();
        const timer = setTimeout(
            () => controller.abort(),
            opts.timeoutMs ?? DAILY.claimTimeoutMs,
        );
        try {
            const res = await fetch(this.apiUrl('/pmd/daily/claim'), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ kind: 'coin-flip' }),
                signal: controller.signal,
            });
            if (!res.ok) return { kind: 'offline' };
            const parsed = ClaimDailyResponseSchema.safeParse(await res.json());
            if (!parsed.success) {
                console.warn('[Daily] unexpected claim shape — treating the flip as unspent');
                return { kind: 'offline' };
            }
            const { dayKey, won, prize, alreadyClaimed } = parsed.data;
            // A win the server reports without a prize is a row it could not
            // price. Nothing is invented here — the day's prize is the same
            // pure function on both sides, so read it rather than guess.
            if (won) {
                const pot = prize ?? coinPrizeForDayKey(dayKey);
                if (!pot) return { kind: 'offline' };
                return { kind: 'won', dayKey, prize: pot, alreadyClaimed };
            }
            return { kind: 'lost', dayKey, alreadyClaimed };
        } catch {
            return { kind: 'offline' };
        } finally {
            clearTimeout(timer);
        }
    }

    /**
     * Bearer header when we have one. `GET /pmd/daily` sits behind the PMD
     * controller's guard today, so a guest's read 401s and lands on the local
     * computation — which is the identical content. Sending the token when
     * there is one is what lets a signed-in player's clock skew be corrected.
     */
    private async authHeaders(): Promise<Record<string, string>> {
        const token = await this.auth.getValidAccessToken().catch(() => null);
        return token ? { Authorization: `Bearer ${token}` } : {};
    }
}
