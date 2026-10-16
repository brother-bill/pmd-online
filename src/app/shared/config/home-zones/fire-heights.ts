import type { HomeZoneBatch } from './home-zone-row';

/**
 * The volcano and high-ground friend areas (#2613).
 *
 * A slug moves from `pending` to `offered` when this batch lands its map, its
 * obstacle fixture and its row; `home-map-acceptance.spec.ts` then holds the
 * map to the same list as every other home.
 */
export const FIRE_HEIGHTS = {
    offered: [],
    pending: [
        'crater',
        'volcanic-pit',
        'mt-moonview',
        'rainbow-peak',
        'stratos-lookout',
    ],
} as const satisfies HomeZoneBatch;
