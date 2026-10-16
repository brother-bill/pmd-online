import type { HomeZoneBatch } from './home-zone-row';

/**
 * The cave and island friend areas (#2613).
 *
 * A slug moves from `pending` to `offered` when this batch lands its map, its
 * obstacle fixture and its row; `home-map-acceptance.spec.ts` then holds the
 * map to the same list as every other home.
 */
export const CAVES_ISLANDS = {
    offered: [],
    pending: [
        'echo-cave',
        'cryptic-cave',
        'legendary-island',
        'southern-island',
        'final-island',
        'enclosed-island',
    ],
} as const satisfies HomeZoneBatch;
