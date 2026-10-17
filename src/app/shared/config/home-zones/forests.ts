import type { HomeZoneBatch } from './home-zone-row';

/**
 * The forest friend areas (#2613).
 *
 * A slug moves from `pending` to `offered` when this batch lands its map, its
 * obstacle fixture and its row; `home-map-acceptance.spec.ts` then holds the
 * map to the same list as every other home, and
 * `home-zones-forests.witness.spec.ts` holds each painting's hazards solid.
 * Where each door stands, and why, is `docs/handoffs/home-zones-forests.md`.
 */
export const FORESTS = {
    offered: [
        { id: 'healing-forest', water: true, spawn: { x: 336, y: 196 }, width: 480, height: 336 },
        { id: 'mushroom-forest', water: false, spawn: { x: 368, y: 240 }, width: 456, height: 336 },
        { id: 'secretive-forest', water: false, spawn: { x: 384, y: 192 }, width: 456, height: 312 },
        { id: 'jungle', water: true, spawn: { x: 424, y: 164 }, width: 456, height: 336 },
        { id: 'mist-rise-forest', water: true, spawn: { x: 424, y: 188 }, width: 456, height: 312 },
    ],
    pending: [],
} as const satisfies HomeZoneBatch;
