import { isDevMode } from '@angular/core';

import { environment } from '../../../environments/environment';
import { devToolStorage } from '../../core/services/dev-state/dev-tool-toggles';
import { PACKS_URL, packsOn } from './pack-assets';
import { CAMP_SEASONS, seasonOfDay, type CampSeason } from './week-season';

/**
 * Whether a camp wears its season (owner, 2026-12-22): the trees, bushes and
 * landscaping out of the purchased packs (`pack-assets.ts`). The season
 * changes with the raid's week. What each season looks like is the camp's own (`camp-season.config.ts`, a lazy chunk).
 */

export { CAMP_SEASONS, seasonOfDay, type CampSeason };

/** The camps that change with the season, and Whiscash Pond (`pond`). */
const SEASON_CAMPS: ReadonlySet<string> = new Set(['forest', 'cavestop', 'spring', 'cliff', 'pond']);

/** Where a developer's own pick of a season is kept; nothing stored follows the weeks. */
export const DEV_SEASON_KEY = 'pmd.devTools.season.v1';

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

/** The season `terrain` wears on `day`, or null where it wears none. Read each time a camp opens. */
export function campSeasonFor(terrain: string, day: string): CampSeason | null {
    if (!packsOn() || !SEASON_CAMPS.has(terrain)) return null;
    const dev = isDevMode() || environment.debugHooks;
    return (dev ? pinnedSeason() : null) ?? seasonOfDay(day);
}

/** A picture of the camp as it looks on `day`, for choosing between camps; null where it wears no season. */
export function campPicture(terrain: string, day: string): string | null {
    const season = campSeasonFor(terrain, day);
    return season ? `${PACKS_URL}nature/season/camps/${terrain}_${season}.webp` : null;
}
