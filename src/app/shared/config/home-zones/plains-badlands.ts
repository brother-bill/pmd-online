import type { HomeZoneBatch } from './home-zone-row';

/**
 * The plains and badlands friend areas (#2613).
 *
 * A slug moves from `pending` to `offered` when this batch lands its map, its
 * obstacle fixture and its row; `home-map-acceptance.spec.ts` then holds the
 * map to the same list as every other home.
 */
export const PLAINS_BADLANDS = {
    offered: [],
    pending: [
        'sacred-field',
        'wild-plains',
        'ravaged-field',
        'thunder-meadow',
        'furnace-desert',
    ],
} as const satisfies HomeZoneBatch;
