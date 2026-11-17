import type { HomeZoneBatch } from './home-zone-row';

/**
 * The plains and badlands friend areas (#2613).
 *
 * A slug moves from `pending` to `offered` when this batch lands its map, its
 * obstacle fixture and its row; `home-map-acceptance.spec.ts` then holds the
 * map to the same list as every other home. The painted hazards of these five
 * are witnessed in `home-zones-plains-badlands.witness.spec.ts`, and the
 * authoring is `docs/handoffs/home-zones-plains-badlands.md`.
 */
export const PLAINS_BADLANDS = {
    offered: [
        { id: 'sacred-field', water: false, spawn: { x: 416, y: 196 }, width: 480, height: 312 },
        { id: 'wild-plains', water: false, spawn: { x: 408, y: 228 }, width: 456, height: 336 },
        { id: 'ravaged-field', water: false, spawn: { x: 328, y: 256 }, width: 480, height: 312 },
        { id: 'thunder-meadow', water: false, spawn: { x: 392, y: 240 }, width: 455, height: 335 },
        { id: 'furnace-desert', water: false, spawn: { x: 416, y: 252 }, width: 457, height: 336 },
    ],
    pending: [],
} as const satisfies HomeZoneBatch;
