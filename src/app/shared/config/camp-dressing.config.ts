import type { PlacedItem } from '../lib/home/placement';
import { hasPlotPropColliders } from './camp-3d-pilot.config';
import type { TerrainId } from './terrain-registry';

/**
 * A camp's own standing pieces (owner, 2026-11-04: "having a campfire would
 * be nice"): the campfire every Forest camp has, by the tent. Not the
 * owner's: they are never saved, never picked up, never sold, and a visitor
 * sees the same ones.
 *
 * Each is a yard furniture row placed by an offset in CELLS from the door
 * cell, so it lands on the yard's own grid at every tier: it is drawn by the
 * yard's 2D builder (`drawPlacedItem`) and the 3D view's piece builder,
 * stands on the yard's model slot (`campfire`), and is solid by the yard's
 * own box (`yardPieceBox`), in both views at once (doc 67 §5: a box only one
 * view honours is a bug). `plotPropColliders` decides which stand: a piece
 * the owner already put on those cells wins, and a box that would cut a
 * route the bare camp has is dropped, drawing and all. The cells are
 * refused to new pieces (`dressingCells`), so the yard and the dressing
 * never meet again once a camp has it.
 *
 * Only on a terrain whose props are solid (`PLOT_PROP_COLLIDER_TERRAINS`):
 * elsewhere a campfire would be one view's wall and the other's air.
 */
export interface CampDressingPiece {
    /** Stable, unique on its terrain: the instance id is `dressing:<id>`. */
    readonly id: string;
    /** A standing outdoor furniture row (`furniture-registry.ts`). */
    readonly furnitureId: string;
    /** The piece's top-left cell, in cells from the door cell (+x east, +y south). */
    readonly dx: number;
    readonly dy: number;
    /** Draw a fire on it in 3D (`camp-3d-fire.ts`): a flickering light, flames and embers. */
    readonly fire?: boolean;
}

export const CAMP_DRESSING: Partial<Record<TerrainId, readonly CampDressingPiece[]>> = {
    // Front right of the tent, two cells off the porch: in sight of the door
    // and the camera, clear of the porch, the sign and the friend plots' signs.
    forest: [{ id: 'campfire', furnitureId: 'campfire', dx: 2, dy: 3, fire: true }],
    // The rest stop's fire, at the Forest's offset: on the open green south
    // east of the door, off the porch, the sign and the round path.
    cavestop: [{ id: 'campfire', furnitureId: 'campfire', dx: 2, dy: 3, fire: true }],
};

/** The instance id prefix of a dressing piece: never a saved piece's. */
export const DRESSING_INSTANCE_PREFIX = 'dressing:';

export function isDressingInstance(instanceId: string): boolean {
    return instanceId.startsWith(DRESSING_INSTANCE_PREFIX);
}

/** A terrain's dressing, or none where its props are not solid. */
export function campDressingFor(terrain: TerrainId): readonly CampDressingPiece[] {
    return hasPlotPropColliders(terrain) ? (CAMP_DRESSING[terrain] ?? []) : [];
}

/**
 * A terrain's dressing as placements on a yard grid of `size` (any tier):
 * the door cell is the grid's middle, so the offsets hold at every tier.
 * A cell may lie outside the grid; the grid's origin still places it.
 */
export function campDressingItems(terrain: TerrainId, size: { readonly w: number; readonly h: number }): PlacedItem[] {
    const door = { x: Math.floor(size.w / 2), y: Math.floor(size.h / 2) };
    return campDressingFor(terrain).map(piece => ({
        instanceId: `${DRESSING_INSTANCE_PREFIX}${piece.id}`,
        furnitureId: piece.furnitureId,
        x: door.x + piece.dx,
        y: door.y + piece.dy,
        rot: 0,
        layer: 'object',
    }));
}

/** Does this dressing placement light a fire in 3D? */
export function dressingHasFire(terrain: TerrainId, instanceId: string): boolean {
    return campDressingFor(terrain).some(piece => piece.fire === true && `${DRESSING_INSTANCE_PREFIX}${piece.id}` === instanceId);
}
