import { isDevMode } from '@angular/core';

import { environment } from '../../../environments/environment';
import { devToolStorage } from '../../core/services/dev-state/dev-tool-toggles';
import { packsOn } from './pack-assets';

/**
 * Whether a camp wears its season (owner, 2026-12-22): the trees, bushes and
 * landscaping out of the purchased packs (`pack-assets.ts`). The season
 * changes with the raid's week. What each season looks like is the camp's own (`camp-season.config.ts`, a lazy chunk).
 */

export const CAMP_SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type CampSeason = (typeof CAMP_SEASONS)[number];

/** The camps that change with the season, and Whiscash Pond (`pond`). The Snow is winter all year, and the Canyon's desert never changes. */
const SEASON_CAMPS: ReadonlySet<string> = new Set(['forest', 'cavestop', 'spring', 'garden', 'cliff', 'snow', 'pond']);

/** Where a developer's own pick of a season is kept; nothing stored follows the weeks. */
export const DEV_SEASON_KEY = 'pmd.devTools.season.v1';

/** A Monday a spring began on, as a day of the epoch: 2025-12-29. */
const FIRST_SPRING = Date.UTC(2025, 11, 29) / 86_400_000;

/**
 * The season of a game day (`YYYY-MM-DD`, the server's): a week each, all
 * four in 28 days (owner, 2026-12-24). It changes with the raid, as the game
 * day turns to Monday. Weeks are counted from one Monday on, never by their
 * number in the year: a year of 53 would skip or repeat one.
 */
export function seasonOfDay(day: string): CampSeason {
    const week = Math.floor((Date.parse(`${day}T00:00:00Z`) / 86_400_000 - FIRST_SPRING) / 7);
    return CAMP_SEASONS[((week % 4) + 4) % 4] ?? 'spring';
}

/** The season a developer pinned, or null for the week's. */
export function pinnedSeason(storage: Pick<Storage, 'getItem'> | null = devToolStorage()): CampSeason | null {
    try {
        const stored = storage?.getItem(DEV_SEASON_KEY);
        return CAMP_SEASONS.find(season => season === stored) ?? null;
    } catch {
        return null;
    }
}

/** Pin a season, or null to follow the weeks again. */
export function pinSeason(season: CampSeason | null, storage: Pick<Storage, 'setItem' | 'removeItem'> | null = devToolStorage()): void {
    try {
        if (season) storage?.setItem(DEV_SEASON_KEY, season);
        else storage?.removeItem(DEV_SEASON_KEY);
    } catch {
        // A browser that refuses storage follows the weeks.
    }
}

/** Whether `terrain`'s camp is built out of the packs: the seven that change, and the Canyon, which looks the same all year. */
export function campWearsPack(terrain: string): boolean {
    return packsOn() && (terrain === 'canyon' || SEASON_CAMPS.has(terrain));
}

/** The season `terrain` wears on `day`, or null where it wears none. Read each time a camp opens. */
export function campSeasonFor(terrain: string, day: string): CampSeason | null {
    if (!packsOn() || !SEASON_CAMPS.has(terrain)) return null;
    const dev = isDevMode() || environment.debugHooks;
    if (terrain === 'snow') return 'winter';
    return (dev ? pinnedSeason() : null) ?? seasonOfDay(day);
}
