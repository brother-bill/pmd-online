import type { HomeZoneBatch } from './home-zone-row';

/**
 * The sea friend areas (#2613).
 *
 * A slug moves from `pending` to `offered` when this batch lands its map, its
 * obstacle fixture and its row; `home-map-acceptance.spec.ts` then holds the
 * map to the same list as every other home. The painted hazards of these six
 * are witnessed in `home-zones-sea.witness.spec.ts`, and the authoring is
 * `docs/handoffs/home-zones-sea.md`.
 *
 * Every one of these paintings is a seabed, and the seabed is the ground the
 * friend area is walked on, so none of them has a surface for Whiscash's pier:
 * every row is `water: false`, and no map authors a `pond`.
 */
export const SEA = {
    offered: [
        { id: 'treasure-sea', water: false, spawn: { x: 416, y: 176 }, width: 480, height: 312 },
        { id: 'deep-sea-floor', water: false, spawn: { x: 440, y: 192 }, width: 480, height: 335 },
        { id: 'bountiful-sea', water: false, spawn: { x: 392, y: 148 }, width: 456, height: 240 },
        { id: 'serene-sea', water: false, spawn: { x: 360, y: 124 }, width: 528, height: 360 },
        { id: 'deep-sea-current', water: false, spawn: { x: 392, y: 184 }, width: 456, height: 312 },
        { id: 'seafloor-cave', water: false, spawn: { x: 216, y: 312 }, width: 360, height: 336 },
    ],
    pending: [],
    excluded: {
        'seafloor-cave-glowing':
            'same placeId as seafloor-cave; an alternate painting of the same friend area',
    },
} as const satisfies HomeZoneBatch;
