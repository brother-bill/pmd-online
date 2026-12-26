import { InjectionToken } from '@angular/core';
import type { GuildNightActivity } from '@singularity/pmd-contracts';

/**
 * Where a feature says that one of guild night's activities was done (doc 107
 * §3): a dungeon that a raid reached its boss, a café that a shift is over.
 *
 * The caller says what happened and nothing else. Whether a night is on, how
 * much of an activity counts and whether the server hears of it is the
 * town's (`provideGuildNightReport()`, called in `app.config.ts`). Without
 * that provider nothing is noted, which is what a spec of the caller wants.
 */
export interface GuildNightReport {
    /**
     * `amount` more of `activity` was done just now, in the unit
     * `GUILD_NIGHT_REWARD.needs` counts it in. Never throws, and there is
     * nothing to wait for.
     */
    did(activity: GuildNightActivity, amount?: number): void;
}

const NOT_NOTED: GuildNightReport = { did: () => undefined };

export const GUILD_NIGHT_REPORT = new InjectionToken<GuildNightReport>('GUILD_NIGHT_REPORT', {
    providedIn: 'root',
    factory: () => NOT_NOTED,
});
