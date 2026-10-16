import type { HomeZoneBatch } from './home-zone-row';

/**
 * The ruins and the man-made friend areas (#2613).
 *
 * A slug moves from `pending` to `offered` when this batch lands its map, its
 * obstacle fixture and its row; `home-map-acceptance.spec.ts` then holds the
 * map to the same list as every other home.
 *
 * All five are interiors, so the road home is the last reachable strip on the
 * east side of the chamber floor, not a gap in an outer edge. None of them
 * paints open water, so none has a pond (`docs/handoffs/home-zones-ruins.md`).
 */
export const RUINS = {
    offered: [
        { id: 'ancient-ruins', water: false, spawn: { x: 400, y: 184 }, width: 480, height: 312 },
        { id: 'aged-chamber-an', water: false, spawn: { x: 424, y: 200 }, width: 480, height: 312 },
        { id: 'aged-chamber-o', water: false, spawn: { x: 424, y: 200 }, width: 480, height: 312 },
        { id: 'decrepit-lab', water: false, spawn: { x: 424, y: 200 }, width: 480, height: 312 },
        { id: 'power-plant', water: false, spawn: { x: 336, y: 168 }, width: 480, height: 312 },
    ],
    pending: [],
} as const satisfies HomeZoneBatch;
