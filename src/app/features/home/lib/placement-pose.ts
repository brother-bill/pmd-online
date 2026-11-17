import { cropOf } from '../../../shared/config/crops.config';
import { WEEDS_FURNITURE_ID, flowerSpeciesOf } from '../../../shared/config/flower-genetics';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import { headingToQuarterTurn, quantizeHeading } from '../../../shared/lib/grid/heading';

/**
 * How a stored placement's pose is read (doc 73 §3, §5 H1) — the one rule
 * every reader of a layout applies, so a peer's snapshot, a friend plot and
 * our own save all land on the same numbers.
 *
 * - `x`, `y` sit on the 1/16-tile quantum: one art px (`CELL_PX` 16), exact
 *   in binary, so sums and comparisons of them are exact too.
 * - A garden piece always sits on its cell. Breeding, seeding and watering
 *   are cell-neighbour rules every client must agree on (`garden.ts`), and a
 *   bed half a tile over would make "touching" a matter of float rounding.
 * - A `heading` is wrapped and whole degrees, and `rot` is written FROM it,
 *   never trusted beside it.
 *
 * Whole tiles and quarter-turns pass through unchanged, which is what keeps
 * every layout written before doc 73 exactly as it was.
 */

/** Steps per tile of a stored coordinate (doc 73 §3). */
export const PLACEMENT_STEPS_PER_TILE = 16;

/** A coordinate on the placement quantum; `+ 0` so a -0 never reaches a key. */
export function quantizeTile(value: number): number {
    return Math.round(value * PLACEMENT_STEPS_PER_TILE) / PLACEMENT_STEPS_PER_TILE + 0;
}

/**
 * A piece the garden reads cell by cell: a flower bed, a crop bed or the
 * weeds a dead flower leaves (`garden.ts`).
 */
export function isGardenPiece(furnitureId: string): boolean {
    return furnitureId === WEEDS_FURNITURE_ID || !!flowerSpeciesOf(furnitureId) || !!cropOf(furnitureId);
}

/** A stored `x` or `y`: the garden on its cell, anything else on the quantum. */
export function placementCoord(def: Pick<FurnitureDef, 'id'>, value: number): number {
    return isGardenPiece(def.id) ? Math.floor(value) + 0 : quantizeTile(value);
}

/**
 * The turn a stored `heading` names, or null when there is none to read (no
 * heading, or not a finite number): the caller then reads `rot` as before.
 *
 * The heading is wrapped onto 1°, and `rot` is its nearest quarter-turn. A
 * quarter-turn the piece has no art for is the authored front, heading 0,
 * which is what a bad `rot` has always fallen back to. A garden piece turns
 * by quarter-turns only.
 */
export function headingPose(
    def: Pick<FurnitureDef, 'id' | 'rotations'>,
    heading: unknown,
): { rot: 0 | 1 | 2 | 3; heading: number } | null {
    if (typeof heading !== 'number' || !Number.isFinite(heading)) return null;
    const wrapped = quantizeHeading(heading);
    const rot = headingToQuarterTurn(wrapped);
    if (rot >= def.rotations) return { rot: 0, heading: 0 };
    return { rot, heading: isGardenPiece(def.id) ? rot * 90 : wrapped };
}

/**
 * The editor's two ways to place (doc 73 §6, Owner 2026-11-06): `snap`, the
 * default, on whole cells as the editor always was, and `free`, on the
 * placement quantum. The garden ignores it: its pieces always snap.
 */
export type PlacementMode = 'snap' | 'free';

/**
 * A pointed coordinate, in tiles, as a mode reads it: the cell it is in
 * (`snap`), or the 1/16-tile step it is in (`free`). Both floor, so a free
 * point floored to its cell is the snapped one; `+ 0` keeps -0 out of a key.
 */
export function snapPlacementCoord(value: number, mode: PlacementMode): number {
    if (mode === 'snap') return Math.floor(value) + 0;
    return Math.floor(value * PLACEMENT_STEPS_PER_TILE) / PLACEMENT_STEPS_PER_TILE + 0;
}
