import { Injectable, signal } from '@angular/core';
import {
    RAID_SCHEDULE,
    RaidResponseSchema,
    raidForWeek,
    raidWeekKey,
} from '@singularity/pmd-contracts';
import type { RaidWeek } from '@singularity/pmd-contracts';
import { environment } from '../../../../environments/environment';

/** A resolved raid week plus where the answer came from. */
export interface ResolvedRaidWeek {
    weekKey: string;
    raid: RaidWeek;
    /** 'server' = api-time's clock; 'local' = this device's clock (offline). */
    source: 'server' | 'local';
}

/**
 * Which weekly raid is live.
 *
 * `raidForWeek` is a pure function of the clock, and a client clock is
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
 */
@Injectable({ providedIn: 'root' })
export class RaidScheduleService {
    /** Last resolution, exposed so UI can show the boss without re-fetching. */
    readonly current = signal<ResolvedRaidWeek | null>(null);

    private inFlight: Promise<ResolvedRaidWeek> | null = null;

    private apiUrl(path: string): string {
        return `${environment.apiBaseUrl.replace(/\/+$/, '')}${path}`;
    }

    /** The local-clock answer. Always available, never authoritative. */
    localWeek(now: Date = new Date()): ResolvedRaidWeek {
        return { weekKey: raidWeekKey(now), raid: raidForWeek(now), source: 'local' };
    }

    /**
     * Resolve the live week, preferring the server. Never throws and never
     * blocks the hub for long: any failure falls back to the local clock.
     */
    async resolve(opts: { timeoutMs?: number } = {}): Promise<ResolvedRaidWeek> {
        const cached = this.current();
        if (cached && cached.source === 'server' && cached.weekKey === raidWeekKey(new Date())) {
            return cached;
        }
        this.inFlight ??= this.fetchWeek(opts.timeoutMs ?? 4000).finally(() => {
            this.inFlight = null;
        });
        return this.inFlight;
    }

    private async fetchWeek(timeoutMs: number): Promise<ResolvedRaidWeek> {
        const fallback = this.localWeek();
        try {
            // A raid must never be what makes the hub feel broken: if api-time
            // is slow, take the local answer and move on.
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), timeoutMs);
            let res: Response;
            try {
                // No token, deliberately: `GET /pmd/raid` is `@Public()` in
                // api-time (doc 21 §4.2) — the week is the same for everyone.
                res = await fetch(this.apiUrl('/pmd/raid'), { signal: controller.signal });
            } finally {
                clearTimeout(timer);
            }
            if (!res.ok) {
                this.current.set(fallback);
                return fallback;
            }
            // Validated with the same schema the server serialized with, so a
            // deployment skew (frontend ahead of api-time) degrades to the
            // local fallback instead of feeding a half-shaped raid into a run.
            const parsed = RaidResponseSchema.safeParse(await res.json());
            if (!parsed.success) {
                console.warn('[Raid] unexpected /pmd/raid shape — using local clock');
                this.current.set(fallback);
                return fallback;
            }
            const resolved: ResolvedRaidWeek = {
                weekKey: parsed.data.weekKey,
                raid: parsed.data.raid,
                source: 'server',
            };
            if (resolved.weekKey !== fallback.weekKey) {
                console.info(
                    `[Raid] clock skew: this device says ${fallback.weekKey}, server says ${resolved.weekKey} — using the server`,
                );
            }
            this.current.set(resolved);
            return resolved;
        } catch {
            this.current.set(fallback);
            return fallback;
        }
    }

    /** Sanity guard for the built-in rotation (used by the registry spec). */
    get scheduleLength(): number {
        return RAID_SCHEDULE.length;
    }
}
