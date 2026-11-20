import * as THREE from 'three';

import { flowerSpeciesOf, type FlowerSpecies } from '../../../../shared/config/flower-genetics';
import { getFurnitureDef, rotatedFootprint, type FurnitureDef } from '../../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { MODEL_REGISTRY, roomModelId, type ModelRow } from '../../../../shared/config/model-registry';
import { flowerLook, type FlowerLook } from '../../../../shared/lib/garden/garden';
import { footprintSize, poseHeading, surfaceHostAt, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { gridToWorld, headingYaw } from '../../../../shared/lib/three/grid-world';
import { camp3dPieceModelId } from '../../lib/camp-model-ids';
import { dressFlowerModel, type PetalsMaterialSource } from '../camp/camp-3d-flower';
import { home3dPiece, homeGrid, type Home3dDefLookup } from './home-3d-layout';

/**
 * Where a placed room piece stands as a 3D model (owner 2026-11-04: "the 3D
 * environment that I was asking for"), world units: its slot, the middle of
 * its turned footprint on the floor, the footprint's size, its turn, and the
 * height its 2D picture stands to (a model is never drawn much taller).
 *
 * A placement at a float anchor and a free heading (doc 73 §5, H3) stands
 * there and turns by that heading; its footprint is the turned box
 * (`footprintSize`), which the turned model is scaled to fill.
 *
 * The card, box or turnaround stays the piece's picture until the model has
 * loaded, and for good when its slot is a placeholder or the file misses
 * (`PmdModelLibrary` hands the placeholder back): nothing here changes what
 * the room IS, only how one piece is drawn.
 */
export interface Home3dModelSpot {
    readonly instanceId: string;
    readonly modelId: string;
    readonly x: number;
    readonly z: number;
    readonly w: number;
    readonly d: number;
    /** The nearest quarter-turn, as the placement writes it. */
    readonly rot: number;
    /** Degrees clockwise on the plan (doc 73 §2.2): what the model turns by, `rot × 90` before doc 73. */
    readonly heading: number;
    readonly maxH: number;
    /**
     * A piece things stand on (a table, a counter), or one named in
     * `HOME_3D_MODEL_TOP_CELLS`: its top is no higher than this, world
     * units (owner 2026-11-20: "tables should usually be as tall as a
     * crate"). Absent: only `maxH` bounds it.
     */
    readonly topH?: number;
    /**
     * A surface piece (a candle, a vase): the instance it stands on. Its
     * model is lifted to that piece's top by the room (`home3dSeatHeight`),
     * and stands on a table-high point while it has no host.
     */
    readonly on?: string;
    /**
     * A flower bed's look today (`flowerLook` on the garden's day), its
     * species and its whole cells at the quarter-turn: the model is the
     * stage's (`camp3dPieceModelId`), stood at its registry scale with one
     * plant a cell, tinted and posed as the camp's (`dressFlowerModel`).
     * Absent on every other piece.
     */
    readonly flower?: Home3dFlowerSpot;
}

/** What a flower bed's model is dressed by (`Home3dModelSpot.flower`). */
export interface Home3dFlowerSpot {
    readonly look: FlowerLook;
    readonly species: FlowerSpecies | undefined;
    readonly cells: { readonly w: number; readonly h: number };
}

/** A model may stand this much taller than its piece's 2D picture before it is scaled down to it. */
const HEIGHT_ALLOWANCE = 1.15;
/** A model fills this share of its footprint, so neighbours never touch. */
const FOOTPRINT_FILL = 0.92;
/** A surface piece's model fills this share of its one cell: it is an ornament on a table top, not a floor piece. */
const SURFACE_FILL = 0.62;
/** A table top's height in cells: a crate's, well under a Pokémon's shoulder (owner 2026-11-20). */
const TABLE_TOP_CELLS = 0.85;
/**
 * A model over its `topH` is first pressed down, to no less than this share
 * of its height (short legs read as a low table; more would flatten its top),
 * and only then scaled down whole.
 */
const MIN_PRESS = 0.7;
/** The share of a host model's box, about its middle, that is its flat top. */
const SURFACE_TOP_SHARE = 0.8;

/**
 * Tops by furniture id, in cells, for the pieces the rule in `home3dTopCells`
 * gets wrong: a counter and a desk are worked at standing, so they sit a
 * little higher than a table; the deep storage box is a big chest, not a
 * cupboard; the Gummi table is a table without slots.
 */
export const HOME_3D_MODEL_TOP_CELLS: Readonly<Partial<Record<string, number>>> = {
    kitchen_counter: 1,
    desk_study: 1,
    extra_desk_writing: 1,
    gummi_table: TABLE_TOP_CELLS,
    storage_box: 1.4,
    bed_double: 1.15,
};

/** The height a piece's top is held to, in cells: a table that takes surface pieces is a crate high. Null: unbounded. */
export function home3dTopCells(def: Pick<FurnitureDef, 'id' | 'category' | 'surfaceSlots' | 'layer'>): number | null {
    const named = HOME_3D_MODEL_TOP_CELLS[def.id];
    if (named !== undefined) return named;
    return def.layer === 'object' && def.category === 'tables' && (def.surfaceSlots ?? 0) > 0 ? TABLE_TOP_CELLS : null;
}

/** Where a surface piece's model stands with no host model to stand on: a table top. */
export const HOME_3D_SURFACE_FALLBACK_Y = TABLE_TOP_CELLS * HOME_3D.cellWorld;

/**
 * Every standing piece of `room` that has a model slot, in placement order.
 * Floor, rug and wall pieces never do, but for a flower bed: it
 * lies on the floor layer and stands as its stage's model, as in the camp
 * (`gardenDay` is the garden's day the bed is drawn on, as the 2D room's
 * `flowerLook`; it only decides the damp mark, never the model).
 */
export function home3dModelSpots(room: RoomLayout, defs: Home3dDefLookup = getFurnitureDef, gardenDay?: string): Home3dModelSpot[] {
    const grid = homeGrid(room);
    const spots: Home3dModelSpot[] = [];
    for (const item of room.placed) {
        const def = defs(item.furnitureId);
        if (!def) continue;
        const flower = home3dFlowerSpot(item, gardenDay, defs);
        const surface = def.layer === 'surface';
        const modelId = flower ? camp3dPieceModelId(item, flower.look, defs) : def.layer === 'object' || surface ? roomModelId(def.id) : null;
        if (!modelId) continue;
        const piece = home3dPiece(room, item, defs);
        if (!piece) continue;
        if (surface) {
            // On its own cell of the host's top, small: the room lifts it to that top once both stand.
            const cell = gridToWorld(grid, item.x + 0.5, item.y + 0.5);
            const host = surfaceHostAt(room, { x: item.x, y: item.y });
            spots.push({
                instanceId: item.instanceId,
                modelId,
                x: cell.x,
                z: cell.z,
                w: HOME_3D.cellWorld * (SURFACE_FILL / FOOTPRINT_FILL),
                d: HOME_3D.cellWorld * (SURFACE_FILL / FOOTPRINT_FILL),
                rot: item.rot,
                heading: poseHeading(item),
                maxH: piece.h,
                ...(host ? { on: host.instanceId } : {}),
            });
            continue;
        }
        const topCells = flower ? null : home3dTopCells(def);
        const footprint = footprintSize(def, item);
        const centre = gridToWorld(grid, item.x + footprint.w / 2, item.y + footprint.h / 2);
        spots.push({
            instanceId: item.instanceId,
            modelId,
            x: centre.x,
            z: centre.z,
            w: footprint.w * HOME_3D.cellWorld,
            d: footprint.h * HOME_3D.cellWorld,
            rot: item.rot,
            heading: poseHeading(item),
            // The picture's height on every kind. A box's own `height` is only its front strip
            // (the picture less its top face), which stood a low, deep piece (a pool table, a
            // chest) at a fraction of its footprint.
            maxH: piece.h,
            ...(topCells !== null ? { topH: topCells * HOME_3D.cellWorld } : {}),
            ...(flower ? { flower } : {}),
        });
    }
    return spots;
}

/** A flower bed's dressing (`Home3dModelSpot.flower`), or null for any other placement. */
function home3dFlowerSpot(item: PlacedItem, gardenDay: string | undefined, defs: Home3dDefLookup): Home3dFlowerSpot | null {
    const look = flowerLook(item, gardenDay);
    const def = look ? defs(item.furnitureId) : undefined;
    if (!look || !def) return null;
    return { look, species: flowerSpeciesOf(item.furnitureId), cells: rotatedFootprint(def, item.rot) };
}

/**
 * A spot's identity as drawn: the same piece moved or turned is a new model
 * placement. A heading off its quarter-turn adds `h<degrees>`, so a quarter-
 * turn's key is the one it always was.
 */
export function home3dModelKey(spot: Home3dModelSpot): string {
    const off = spot.heading === spot.rot * 90 ? '' : `h${spot.heading}`;
    // A bed that grew, wilted or bred another color is dressed again (its model may be the same file).
    const flower = spot.flower ? `:${spot.modelId}:${spot.flower.look.stage}:${spot.flower.look.tint}` : '';
    return `${spot.instanceId}@${spot.x},${spot.z}:r${spot.rot}${off}${flower}`;
}

/**
 * Stand a loaded model on its spot: turned by the piece's heading
 * (clockwise on the plan, as the 2D room turns it; a file's front faces +Z,
 * towards the open front), scaled uniformly to fill its footprint and no
 * taller than its picture allows, its base on the floor and its middle on
 * the footprint's. Returns the holder the room adds.
 */
/**
 * The turn that brings a model's front to face the room (+z, the camera)
 * at rot 0. The room's Tripo pieces (bed, table, chair, lamp, bookshelf,
 * 2026-11-04) were generated facing +x, so a bookshelf stood side-on and
 * the bed lay across its 2x3 footprint; a quarter turn puts the headboard
 * and the shelves' face against the back wall, as the 2D sprites have them.
 * Anything not listed faces +z already (or is round).
 */
export const HOME_3D_MODEL_FRONT_YAW: Readonly<Partial<Record<string, number>>> = {
    bed: -Math.PI / 2,
    table: -Math.PI / 2,
    chair_wood: -Math.PI / 2,
    lamp: -Math.PI / 2,
    bookshelf: -Math.PI / 2,
};

/**
 * A linear multiplier on a model's base colour, matching one Tripo piece's
 * baked texture to the set it stands with. The room's chair came out a
 * brighter, redder orange than the table it is pulled up to (polish pass
 * 2026-11-04); its factor is the table texture's mean over the chair's, per
 * channel in linear light, so the pair reads as one wood. The cure at the
 * source is a regraded texture at the next derive (`models:tiers`), after
 * which the row comes out of here.
 */
export const HOME_3D_MODEL_GRADE: Readonly<Partial<Record<string, readonly [number, number, number]>>> = {
    chair_wood: [0.702, 0.82, 0.399],
};

/** Set a model's grade on its materials. They are shared by every placement, so this SETS, never multiplies. */
function gradeModel(model: THREE.Object3D, modelId: string): void {
    const grade = HOME_3D_MODEL_GRADE[modelId];
    if (!grade) return;
    model.traverse(node => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) {
            const color = (material as Partial<THREE.MeshStandardMaterial>).color;
            if (color?.isColor) color.setRGB(grade[0], grade[1], grade[2]);
        }
    });
}

/**
 * Where a surface piece's model stands: on the top of its host's model
 * (`host`, as `home3dStandModel` stood it) and pulled in over it, since a
 * model rarely covers its whole footprint (a stump table's round top) and a
 * piece on an outer cell would hang in the air beside it. With no host
 * model it stands on its own cell at a table-high point.
 */
export function home3dSeat(spot: Pick<Home3dModelSpot, 'x' | 'z' | 'w' | 'd'>, host: THREE.Object3D | null): { x: number; y: number; z: number } {
    const box = host ? new THREE.Box3().setFromObject(host) : null;
    if (!box || box.isEmpty()) return { x: spot.x, y: HOME_3D_SURFACE_FALLBACK_Y, z: spot.z };
    const within = (at: number, min: number, max: number, half: number): number => {
        // The flat of a top is the middle of the model's box: its rim, roots and feet reach further out.
        const reach = Math.max(0, ((max - min) * SURFACE_TOP_SHARE) / 2 - Math.min(half, (max - min) / 2) * (1 - SURFACE_TOP_SHARE));
        const middle = (min + max) / 2;
        return Math.min(middle + reach, Math.max(middle - reach, at));
    };
    const half = (Math.min(spot.w, spot.d) * FOOTPRINT_FILL) / 2;
    return { x: within(spot.x, box.min.x, box.max.x, half), y: box.max.y, z: within(spot.z, box.min.z, box.max.z, half) };
}

export function home3dStandModel(model: THREE.Object3D, spot: Home3dModelSpot, petals?: PetalsMaterialSource): THREE.Group {
    if (spot.flower && petals) return home3dStandFlower(model, spot, spot.flower, petals);
    gradeModel(model, spot.modelId);
    const holder = new THREE.Group();
    holder.name = `home-3d-model:${spot.instanceId}`;
    holder.userData['instanceId'] = spot.instanceId;
    const turn = new THREE.Group();
    turn.rotation.y = headingYaw(spot.heading);
    const front = new THREE.Group();
    front.rotation.y = HOME_3D_MODEL_FRONT_YAW[spot.modelId] ?? 0;
    front.add(model);
    turn.add(front);
    holder.add(turn);
    holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(turn);
    const size = box.getSize(new THREE.Vector3());
    if (box.isEmpty() || size.x <= 0 || size.z <= 0) return holder;
    let scale = Math.min((spot.w * FOOTPRINT_FILL) / size.x, (spot.d * FOOTPRINT_FILL) / size.z);
    if (size.y > 0 && spot.maxH > 0) scale = Math.min(scale, (spot.maxH * HEIGHT_ALLOWANCE) / size.y);
    // A top held low (a table): press the model down first, so it keeps its footprint, then shrink what is left over.
    let press = 1;
    const tall = size.y * scale;
    if (spot.topH !== undefined && spot.topH > 0 && tall > spot.topH) {
        press = Math.max(MIN_PRESS, spot.topH / tall);
        scale *= Math.min(1, spot.topH / (tall * press));
    }
    turn.scale.set(scale, scale * press, scale);
    const centre = box.getCenter(new THREE.Vector3());
    turn.position.set(-centre.x * scale, -box.min.y * scale * press, -centre.z * scale);
    holder.position.set(spot.x, spot.on === undefined ? 0 : HOME_3D_SURFACE_FALLBACK_Y, spot.z);
    return holder;
}

/**
 * Stand a flower bed's model as the camp stands it (`Camp3dProps`): at its
 * registry scale (a room cell is a camp cell, `HOME_3D.cellWorld`), its
 * feet on the floor at the footprint's middle, turned by the bed's heading,
 * and dressed by its look: the petals tinted with `petals`' copies, the
 * head posed for a bud or a wilt, one plant a cell (`dressFlowerModel`).
 * Never scaled to fill the footprint: a 2x2 bed is four plants, not one
 * plant four times the size.
 */
function home3dStandFlower(model: THREE.Object3D, spot: Home3dModelSpot, flower: Home3dFlowerSpot, petals: PetalsMaterialSource): THREE.Group {
    dressFlowerModel(model, flower.look, flower.species, flower.cells, petals);
    const holder = new THREE.Group();
    holder.name = `home-3d-model:${spot.instanceId}`;
    holder.userData['instanceId'] = spot.instanceId;
    holder.userData['flower'] = flower.look.stage;
    const turn = new THREE.Group();
    turn.rotation.y = headingYaw(spot.heading);
    turn.add(model);
    holder.add(turn);
    holder.position.set(spot.x, 0, spot.z);
    return holder;
}

/**
 * The registry the room's library reads. With a staging server in force
 * (`?assets=`, the dev-only override of doc 30 §3.4), every placeholder slot
 * is asked for as if shipped, so the owner can judge staged models before
 * they are uploaded; a slot with no staged file misses once and stays its
 * picture. Otherwise the registry as it is: a placeholder makes no request.
 */
export function home3dModelRegistry(staging: boolean): Readonly<Record<string, ModelRow>> {
    if (!staging) return MODEL_REGISTRY;
    const promoted: Record<string, ModelRow> = {};
    for (const [id, row] of Object.entries(MODEL_REGISTRY) as [string, ModelRow][]) {
        promoted[id] = row.status === 'shipped' ? row : { ...row, status: 'shipped' };
    }
    return promoted;
}
