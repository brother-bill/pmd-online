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
        { id: 'shallow-beach', water: true, spawn: { x: 532, y: 148 }, width: 552, height: 288 },
        { id: 'ice-floe-beach', water: true, spawn: { x: 336, y: 76 }, width: 425, height: 288 },
    ],
    pending: [],
    excluded: {
        'waterfall-lake': 'its painting does not hold the house, its tier-one yard and the plot signs on walkable ground (owner, 2026-10-17: exclude)',
        'mystic-lake': 'its painting does not hold the house, its tier-one yard and the plot signs on walkable ground (owner, 2026-10-17: exclude)',
        'tadpole-pond': 'its painting does not hold the house, its tier-one yard and the plot signs on walkable ground (owner, 2026-10-17: exclude)',
    },
} as const satisfies HomeZoneBatch;
