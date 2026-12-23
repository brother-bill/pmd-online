import { isDevMode } from '@angular/core';

import { environment } from '../../../environments/environment';
import { devToolStorage } from '../../core/services/dev-state/dev-tool-toggles';
import { packsOn } from './pack-assets';

/**
 * Whether a camp wears its season (owner, 2026-12-22): the trees, bushes and
 * landscaping out of the purchased packs (`pack-assets.ts`), by the server's
 * calendar. What each season looks like is the camp's own (`camp-season.config.ts`, a lazy chunk).
 */

export const CAMP_SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type CampSeason = (typeof CAMP_SEASONS)[number];

/** The camps that change with the season, and Whiscash Pond (`pond`). The Snow is winter all year, and the Canyon's desert never changes. */
const SEASON_CAMPS: ReadonlySet<string> = new Set(['forest', 'cavestop', 'spring', 'garden', 'cliff', 'snow', 'pond']);

/** Where a developer's own pick of a season is kept; nothing stored follows the calendar. */
export const DEV_SEASON_KEY = 'pmd.devTools.season.v1';

/** The season a day falls in (`YYYY-MM-DD`, the server's): March to May is spring, and so on round. */
export function seasonOfDay(day: string): CampSeason {
    const month = Number(day.slice(5, 7));
    return CAMP_SEASONS[Math.floor(((month + 9) % 12) / 3)] ?? 'spring';
}

/** The season a developer pinned, or null for the calendar's. */
export function pinnedSeason(storage: Pick<Storage, 'getItem'> | null = devToolStorage()): CampSeason | null {
    try {
        const stored = storage?.getItem(DEV_SEASON_KEY);
        return CAMP_SEASONS.find(season => season === stored) ?? null;
    } catch {
        return null;
    }
}

/** Pin a season, or null to follow the calendar again. */
export function pinSeason(season: CampSeason | null, storage: Pick<Storage, 'setItem' | 'removeItem'> | null = devToolStorage()): void {
    try {
        if (season) storage?.setItem(DEV_SEASON_KEY, season);
        else storage?.removeItem(DEV_SEASON_KEY);
    } catch {
        // A browser that refuses storage follows the calendar.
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
