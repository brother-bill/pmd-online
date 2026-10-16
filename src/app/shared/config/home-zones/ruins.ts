import type { HomeZoneBatch } from './home-zone-row';

/**
 * The ruins and the man-made friend areas (#2613).
 *
 * A slug moves from `pending` to `offered` when this batch lands its map, its
 * obstacle fixture and its row; `home-map-acceptance.spec.ts` then holds the
 * map to the same list as every other home.
 */
export const RUINS = {
    offered: [],
    pending: [
        'ancient-ruins',
        'aged-chamber-an',
        'aged-chamber-o',
        'decrepit-lab',
        'power-plant',
    ],
} as const satisfies HomeZoneBatch;
