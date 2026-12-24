import { HOME_3D } from '../../../shared/config/home-3d.config';
import { houseDoorX, type HouseDef } from '../../../shared/config/home/house-registry';
import { houseModelId, MODEL_REGISTRY, type ModelRow } from '../../../shared/config/model-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import type { MapPoint, MapRect } from '../../../core/scenes/district-kit/district-map';
import { HOUSE_MODEL_HALF_EXTENTS } from '../config/house-model-bounds.generated';
import { PACK_HOUSES } from '../config/pack-houses.config';

/**
 * Where a structure's 3D model stands on the ground (owner playtest
 * 2026-11-21: "im walking through the door … before I can enter. My
 * pokemon clips into the building") — a PURE module, no three.js.
 *
 * A structure model is a unit cube centered on its origin, scaled by its
 * row (`MODEL_REGISTRY`). Standing that middle on the door point, as the
 * camp did, put half the house in FRONT of the doorway: the plain house's
 * front wall 47 px (three cells) south of the door, and the 2D walker,
 * whose body stops at the door's band, inside it. So the model stands
 * with its FRONT on the door line, the line the 2D art's feet stand on,
 * and its body behind it (`houseModelSetbackWorld`), and the plot's
 * walker collides with that body (`houseModelFootprintPx`): the walker
 * stops on the doorstep, outside, where the door's prompt fires.
 *
 * The extents are measured off the files (`pnpm run measure:house-models`,
 * `house-model-bounds.generated.ts`), never guessed.
 */

/** World units per 2D world px: a cell is `HOME_3D.cellWorld` and `CELL_PX` px. */
const WORLD_PER_PX = HOME_3D.cellWorld / CELL_PX;

/** A structure model's ground footprint, 2D world px: half its width, and its depth behind the front. */
export interface HouseModelFootprint {
    readonly halfW: number;
    readonly depth: number;
}

/**
 * The measured half extents of model `id` at its row's scale, world units,
 * as it STANDS: the table is the file's own (measured unturned), and a row
 * whose file faces away from +Z is turned by its `frontYaw` as the library
 * stands it, so a quarter turn swaps its width and depth. Null without both.
 */
function halfExtentsWorld(
    id: string,
    registry: Readonly<Record<string, ModelRow>>,
): { readonly x: number; readonly z: number } | null {
    const pack = PACK_HOUSES[id];
    if (pack) return { x: pack.halfX, z: pack.halfZ };
    const row = registry[id];
    const extents = HOUSE_MODEL_HALF_EXTENTS[id];
    if (!row || !extents) return null;
    // Whole quarter turns only (`model-registry.spec.ts`): an odd one swaps the axes.
    const swapped = Math.abs(Math.round((row.frontYaw ?? 0) / (Math.PI / 2))) % 2 === 1;
    const x = swapped ? extents.z : extents.x;
    const z = swapped ? extents.x : extents.z;
    return { x: x * row.scale, z: z * row.scale };
}

/**
 * How far behind the door line the model's ORIGIN stands, world units:
 * half its depth, so its front face is on the door line. 0 for a model
 * with no measured row (it stands as it came).
 */
export function houseModelSetbackWorld(
    id: string,
    registry: Readonly<Record<string, ModelRow>> = MODEL_REGISTRY,
): number {
    return halfExtentsWorld(id, registry)?.z ?? 0;
}

/** Model `id`'s footprint in 2D world px, or null for a model with no measured row. */
export function houseModelFootprintPx(
    id: string,
    registry: Readonly<Record<string, ModelRow>> = MODEL_REGISTRY,
): HouseModelFootprint | null {
    const half = halfExtentsWorld(id, registry);
    return half ? { halfW: half.x / WORLD_PER_PX, depth: (2 * half.z) / WORLD_PER_PX } : null;
}

/**
 * The column the model's middle stands on, 2D world px: the middle of the
 * structure's art (`houseDoorX` puts the drawn doorway, not the art's
 * middle, on the door point), as the camp stands it (`camp3dHouseUpright`).
 */
export function houseModelCentreX(door: MapPoint, house: Pick<HouseDef, 'art' | 'doorX'>): number {
    return door.x + house.art.w / 2 - houseDoorX(house);
}

/**
 * The ground the model stands on, 2D world px: its width across its middle
 * column, from the door line back by its depth. What the walker collides
 * with, so no part of a body ever stands inside the drawn house.
 */
export function houseModelGroundRect(
    door: MapPoint,
    house: Pick<HouseDef, 'art' | 'doorX'>,
    footprint: HouseModelFootprint,
): MapRect {
    const centre = houseModelCentreX(door, house);
    return { x: centre - footprint.halfW, y: door.y - footprint.depth, w: footprint.halfW * 2, h: footprint.depth };
}

/**
 * A structure with its OWN model's footprint (`houseModelId`), as the
 * colliders read it (`PlotHouse`): what a reach spec floods with for each
 * structure. The plot asks the camp's model chain instead
 * (`camp3dHouseModelId`), which is this whenever the owner's structure is
 * the one drawn.
 */
export function withHouseModel<H extends Pick<HouseDef, 'id'>>(house: H): H & { readonly model: HouseModelFootprint | null } {
    return { ...house, model: houseModelFootprintPx(houseModelId(house.id)) };
}
