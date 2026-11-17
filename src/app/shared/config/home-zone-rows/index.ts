import { CAVES_ISLANDS } from './caves-islands';
import { CORE } from './core';
import { FIRE_HEIGHTS } from './fire-heights';
import { FORESTS } from './forests';
import type { HomeZoneBatch } from './home-zone-row';
import { LAKES_SHORES } from './lakes-shores';
import { PLAINS_BADLANDS } from './plains-badlands';
import { RUINS } from './ruins';
import { SEA } from './sea';

export type { HomeZoneBatch, HomeZoneRow } from './home-zone-row';

/**
 * Every home zone the deed offers, core first, then each batch in turn.
 *
 * One module per batch (#2613) so seven map batches can each register their
 * homes without touching a shared file: a batch adds rows to its own
 * `offered`, and `HOME_ZONE_IDS`, the terrain table and `PLOT_LIGHTING`'s
 * home rows are all derived from here. `as const` all the way through is
 * what keeps `HomeZoneId` a literal union.
 */
export const HOME_ZONE_ROWS = [
    ...CORE.offered,
    ...FORESTS.offered,
    ...RUINS.offered,
    ...PLAINS_BADLANDS.offered,
    ...FIRE_HEIGHTS.offered,
    ...CAVES_ISLANDS.offered,
    ...LAKES_SHORES.offered,
    ...SEA.offered,
] as const;

/**
 * The same batches by name, in the same order — what the friend-area ledger
 * in `terrain-descriptor.spec.ts` reads. That spec also holds `HOME_ZONE_ROWS`
 * to this table, so a batch listed in one and not the other fails.
 */
export const HOME_ZONE_BATCHES: Readonly<Record<string, HomeZoneBatch>> = {
    core: CORE,
    forests: FORESTS,
    ruins: RUINS,
    'plains-badlands': PLAINS_BADLANDS,
    'fire-heights': FIRE_HEIGHTS,
    'caves-islands': CAVES_ISLANDS,
    'lakes-shores': LAKES_SHORES,
    sea: SEA,
};
