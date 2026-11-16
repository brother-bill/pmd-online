import type { HomeZoneBatch } from './home-zone-row';

/**
 * The cave and island friend areas (#2613).
 *
 * A slug moves from `pending` to `offered` when this batch lands its map, its
 * obstacle fixture and its row; `home-map-acceptance.spec.ts` then holds the
 * map to the same list as every other home. The painted hazards of these six
 * are witnessed in `home-zones-caves-islands.witness.spec.ts`, and the
 * authoring is `docs/handoffs/home-zones-caves-islands.md`.
 */
export const CAVES_ISLANDS = {
    offered: [
        { id: 'echo-cave', water: false, spawn: { x: 412, y: 248 }, width: 504, height: 360 },
        { id: 'cryptic-cave', water: false, spawn: { x: 176, y: 292 }, width: 360, height: 312 },
        { id: 'legendary-island', water: false, spawn: { x: 456, y: 180 }, width: 478, height: 261 },
        { id: 'southern-island', water: true, spawn: { x: 302, y: 160 }, width: 480, height: 336 },
        { id: 'final-island', water: false, spawn: { x: 316, y: 96 }, width: 450, height: 312 },
        { id: 'enclosed-island', water: false, spawn: { x: 222, y: 136 }, width: 368, height: 312 },
    ],
    pending: [],
} as const satisfies HomeZoneBatch;
