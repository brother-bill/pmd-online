import type { HomeZoneBatch } from './home-zone-row';

/**
 * The lake, pond and beach friend areas (#2613).
 *
 * A slug moves from `pending` to `offered` when this batch lands its map, its
 * obstacle fixture and its row; `home-map-acceptance.spec.ts` then holds the
 * map to the same list as every other home.
 */
export const LAKES_SHORES = {
    offered: [
        { id: 'shallow-beach', water: true, spawn: { x: 528, y: 116 }, width: 552, height: 288 },
        { id: 'ice-floe-beach', water: true, spawn: { x: 336, y: 84 }, width: 425, height: 288 },
    ],
    pending: [
        'waterfall-lake',
        'mystic-lake',
        'tadpole-pond',
    ],
} as const satisfies HomeZoneBatch;
