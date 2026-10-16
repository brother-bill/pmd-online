import type { HomeZoneBatch } from './home-zone-row';

/**
 * The lake, pond and beach friend areas (#2613).
 *
 * A slug moves from `pending` to `offered` when this batch lands its map, its
 * obstacle fixture and its row; `home-map-acceptance.spec.ts` then holds the
 * map to the same list as every other home.
 */
export const LAKES_SHORES = {
    offered: [],
    pending: [
        'waterfall-lake',
        'mystic-lake',
        'tadpole-pond',
        'shallow-beach',
        'ice-floe-beach',
    ],
} as const satisfies HomeZoneBatch;
