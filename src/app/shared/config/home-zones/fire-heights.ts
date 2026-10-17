import type { HomeZoneBatch } from './home-zone-row';

/**
 * The volcano and high-ground friend areas (#2613).
 *
 * A slug moves from `pending` to `offered` when this batch lands its map, its
 * obstacle fixture and its row; `home-map-acceptance.spec.ts` then holds the
 * map to the same list as every other home, and
 * `home-zones-fire-heights.witness.spec.ts` holds each painting's lava, cliff
 * and cloud edges solid (`docs/handoffs/home-zones-fire-heights.md`).
 *
 * None of them has water: Crater's vent and pools and the Volcanic Pit's sea
 * are lava, and lava is not a pond. The three excluded are the owner's call
 * (2026-10-17): on the painted ground alone, none fits the house, its
 * tier-one yard and the three friend-plot signs together (the handoff has the
 * numbers).
 */
export const FIRE_HEIGHTS = {
    offered: [
        { id: 'crater', water: false, spawn: { x: 424, y: 168 }, width: 456, height: 312 },
        { id: 'mt-moonview', water: false, spawn: { x: 352, y: 256 }, width: 480, height: 336 },
    ],
    pending: [],
    excluded: {
        'volcanic-pit': 'its painting does not hold the house, its tier-one yard and the plot signs on walkable ground (owner, 2026-10-17: exclude)',
        'rainbow-peak': 'its painting does not hold the house, its tier-one yard and the plot signs on walkable ground (owner, 2026-10-17: exclude)',
        'stratos-lookout': 'its painting does not hold the house, its tier-one yard and the plot signs on walkable ground (owner, 2026-10-17: exclude)',
    },
} as const satisfies HomeZoneBatch;
