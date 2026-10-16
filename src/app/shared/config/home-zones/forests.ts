import type { HomeZoneBatch } from './home-zone-row';

/**
 * The forest friend areas (#2613).
 *
 * A slug moves from `pending` to `offered` when this batch lands its map, its
 * obstacle fixture and its row; `home-map-acceptance.spec.ts` then holds the
 * map to the same list as every other home.
 */
export const FORESTS = {
    offered: [],
    pending: [
        'healing-forest',
        'mushroom-forest',
        'secretive-forest',
        'jungle',
        'mist-rise-forest',
    ],
} as const satisfies HomeZoneBatch;
