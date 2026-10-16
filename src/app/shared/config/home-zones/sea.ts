import type { HomeZoneBatch } from './home-zone-row';

/**
 * The sea friend areas (#2613).
 *
 * A slug moves from `pending` to `offered` when this batch lands its map, its
 * obstacle fixture and its row; `home-map-acceptance.spec.ts` then holds the
 * map to the same list as every other home.
 */
export const SEA = {
    offered: [],
    pending: [
        'treasure-sea',
        'deep-sea-floor',
        'bountiful-sea',
        'serene-sea',
        'deep-sea-current',
        'seafloor-cave',
    ],
    excluded: {
        'seafloor-cave-glowing':
            'same placeId as seafloor-cave; an alternate painting of the same friend area',
    },
} as const satisfies HomeZoneBatch;
