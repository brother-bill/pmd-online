import * as THREE from 'three';

import { flatModelAsk } from '../../../../shared/config/flat-furniture-3d.config';
import { flowerSpeciesOf, type FlowerSpecies } from '../../../../shared/config/flower-genetics';
import { getFurnitureDef, rotatedFootprint } from '../../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { MODEL_REGISTRY, roomModelId, type ModelRow } from '../../../../shared/config/model-registry';
import { flowerLook, type FlowerLook } from '../../../../shared/lib/garden/garden';
import { poseHeading, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { gridToWorld, headingYaw } from '../../../../shared/lib/three/grid-world';
import { expandByVisibleObject } from '../../../../shared/lib/three/visible-bounds';
import { FURNITURE_3D_SURFACE_FALLBACK_Y, furniture3dFlatModelWorld, furniture3dPress } from '../../config/furniture-3d-heights.config';
import { furniture3dFitRow } from '../../config/furniture-3d-fit.config';
import { FURNITURE_3D_OWN_SIZE_FIT, furniture3dAnchorShift, furniture3dFit, furniture3dOwnSize, furniture3dSeat, furniture3dSpotPlan, furniture3dTuck, type Furniture3dStandOf, type Furniture3dWalls } from '../../lib/furniture-3d-fit';
import { camp3dPieceModelId } from '../../lib/camp-model-ids';
import { dressFlowerModel, type PetalsMaterialSource } from '../camp/camp-3d-flower';
import { home3dPiece, home3dShell, homeGrid, type Home3dDefLookup } from './home-3d-layout';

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
     * A table-class piece, or one with a named top: its top is no higher
     * than this, world units (`furniture3dTopCells`, the one height table
     * the room and the yard read; owner 2026-11-20: "tables should usually
     * be as tall as a crate"). Absent: only `maxH` bounds it.
     */
    readonly topH?: number;
    /**
     * A surface piece (a candle, a vase): the instance it stands on. Its
     * model is lifted to that piece's top by the view (`home3dSeat`),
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
    /**
     * A floor or rug row that stands as a model (#4720, `flatModelAsk`: a
     * picnic blanket, a cushion, the weeds' grass clump): fitted to its
     * footprint, `maxH` its row's cap (`furniture3dFlatModelWorld`), its
     * picture never drawn (`Home3dFloorDecal.pictureless`). The room's yard
     * stands these as the camp does (`home3dYardStandsModel`).
     */
    readonly flat?: true;
    /**
     * Indoors, the walls its footprint lies against (`furniture3dWalls`):
     * the model's box stands against them rather than centered
     * (`furniture3dAnchorShift`). Absent outdoors and away from every wall.
     */
    readonly walls?: Furniture3dWalls;
    /**
     * A wall row that stands as a model (#4720: the plant shelf, the
     * explorer's bag, the wind chime): hung on the back wall's face, `z`
     * the face and `y` the bottom of its 2D picture (the 2D wall line's hang
     * height, `home3dPiece`), its back flat on the face and its front +Z,
     * fitted inside `w` (the footprint's width) by `maxH` (the art's height)
     * by `d` (`HOME_3D.wallPanel.modelDepth`), never turned
     * (`home3dHangModel`, which the room calls for it). Its picture is never drawn
     * (`Home3dWallDecal.pictureless`).
     */
    readonly wall?: { readonly y: number };
}

/**
 * Does the room's yard (`Home3dRoom.syncModels`, the scene's ghost) stand
 * this spot as a model? A flower bed and a flat row's model do, as in the
 * camp; every other yard piece stays its picture there.
 */
export function home3dYardStandsModel(spot: Pick<Home3dModelSpot, 'flower' | 'flat'>): boolean {
    return spot.flower !== undefined || spot.flat === true;
}

/** What a flower bed's model is dressed by (`Home3dModelSpot.flower`). */
export interface Home3dFlowerSpot {
    readonly look: FlowerLook;
    readonly species: FlowerSpecies | undefined;
    readonly cells: { readonly w: number; readonly h: number };
}

/**
 * Every standing piece of `room` that has a model slot, in placement order.
 * A wall panel never does, nor a truly flat floor or rug piece; a wall row
 * with something standing out of its art hangs its model on the face
 * (`Home3dModelSpot.wall`). A flower bed
 * lies on the floor layer and stands as its stage's model, as in the camp
 * (`gardenDay` is the garden's day the bed is drawn on, as the 2D room's
 * `flowerLook`; it only decides the damp mark, never the model), and a
 * floor or rug row with something standing in its art stands as its model
 * (`flatModelAsk`) as an object row does.
 */
export function home3dModelSpots(room: RoomLayout, defs: Home3dDefLookup = getFurnitureDef, gardenDay?: string): Home3dModelSpot[] {
    return room.placed.flatMap(item => home3dModelSpot(room, item, defs, gardenDay) ?? []);
}

/**
 * One placement's model spot in `room` (`home3dModelSpots`' rule), or null
 * for a piece with no model slot. The placement need not stand in the room:
 * the editor's ghost asks for the piece in hand at the cursor
 * (`home3dGhostModelSpot`), so it stands exactly as the placed piece will.
 */
export function home3dModelSpot(room: RoomLayout, item: PlacedItem, defs: Home3dDefLookup = getFurnitureDef, gardenDay?: string): Home3dModelSpot | null {
    const def = defs(item.furnitureId);
    if (!def) return null;
    const flower = home3dFlowerSpot(item, gardenDay, defs);
    // The placement's layer, never the row's: a piece on a host's top stands as a surface piece.
    const surface = item.layer === 'surface';
    // A flat row that stands (a basket on its blanket, a cushion): its model, as an object row's.
    const flat = !flower ? flatModelAsk(def) : null;
    const modelId = flower
        ? camp3dPieceModelId(item, flower.look, defs)
        : flat ?? (def.layer === 'object' || surface ? roomModelId(def.id) : null);
    if (!modelId) return null;
    const piece = home3dPiece(room, item, defs);
    if (!piece) return null;
    if (piece.kind === 'wall') {
        // Hung on the face where the 2D room hangs its picture, never turned (the face is behind it).
        return {
            instanceId: item.instanceId,
            modelId,
            x: piece.x,
            z: home3dShell(room).wallZ,
            w: def.footprint.w * HOME_3D.cellWorld,
            d: HOME_3D.wallPanel.modelDepth,
            rot: 0,
            heading: 0,
            maxH: piece.h,
            wall: { y: piece.y - piece.h / 2 },
        };
    }
    // The plan both views fit by (`furniture3dSpotPlan`): a surface piece small on its own cell
    // of its host's top, any other on its footprint's middle, its top held by the height table.
    const plan = furniture3dSpotPlan(room, item, def, flower !== null);
    // The picture's height on every kind. A box's own `height` is only its front strip
    // (the picture less its top face), which stood a low, deep piece (a pool table, a
    // chest) at a fraction of its footprint.
    // A flat row's picture is as deep as it is tall: its row's cap stands it instead.
    const maxH = (flat ? furniture3dFlatModelWorld(def) : undefined) ?? piece.h;
    // A chair pulled up to a table is drawn in under it (`furniture3dTuck`); its cell stays put.
    const tuck = flower || flat ? null : furniture3dTuck(room, item, def, { defs, stand: home3dTuckStand(room, item, { modelId, maxH }, defs, gardenDay) });
    const at = gridToWorld(homeGrid(room), plan.col + (tuck?.col ?? 0), plan.row + (tuck?.row ?? 0));
    return {
        instanceId: item.instanceId,
        modelId,
        x: at.x,
        z: at.z,
        w: plan.w,
        d: plan.d,
        rot: item.rot,
        heading: poseHeading(item),
        maxH,
        ...(plan.topH !== undefined ? { topH: plan.topH } : {}),
        ...(plan.on !== undefined ? { on: plan.on } : {}),
        ...(plan.walls ? { walls: plan.walls } : {}),
        ...(flower ? { flower } : {}),
        ...(flat ? { flat: true as const } : {}),
    };
}

/**
 * How the room stands a piece for a tuck (`furniture3dTuck`): the seat as
 * this spot asks it (`seat`), any other piece as its own spot does, and
 * null for one the room draws as its picture (a wall row's model hangs
 * instead; in the yard, every piece but a bed and a flat row's model).
 */
function home3dTuckStand(room: RoomLayout, seatItem: PlacedItem, seat: { readonly modelId: string; readonly maxH: number }, defs: Home3dDefLookup, gardenDay?: string): Furniture3dStandOf {
    const outdoors = home3dShell(room).outdoors;
    return other => {
        if (other.instanceId === seatItem.instanceId) return outdoors ? null : seat;
        // A table is never a tucking seat, so its own spot asks no tuck back.
        const spot = home3dModelSpot(room, other, defs, gardenDay);
        if (!spot || spot.wall || (outdoors && !home3dYardStandsModel(spot))) return null;
        return { modelId: spot.modelId, maxH: spot.maxH };
    };
}

/**
 * What a spot stands as, its position left out: the editor's ghost moved
 * keeps its model (`Home3dGhostModel.key`), and anything that changes its
 * fit asks again: its slot (a bed's stage with it), its heading (its size
 * and top follow from the slot and the heading), a host under it, a bed's
 * tint, the walls it stands against (they move the model in its holder).
 */
export function home3dModelShapeKey(spot: Home3dModelSpot): string {
    const walls = spot.walls ? `${spot.walls.back ? 'b' : ''}${spot.walls.left ? 'l' : ''}${spot.walls.right ? 'r' : ''}` : '';
    return `${spot.modelId}:${spot.heading}:${spot.on !== undefined}:${spot.flower?.look.tint}:${walls}`;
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
 * (`host`, as `home3dStandModel` stood it), by `furniture3dSeat`: pulled in
 * over it, or table high over `floorY` with no host model (the room's floor
 * is 0; the yard passes the ground's height under the piece).
 */
export function home3dSeat(
    spot: Pick<Home3dModelSpot, 'x' | 'z' | 'w' | 'd'>, host: THREE.Object3D | null, floorY = 0,
): { x: number; y: number; z: number } {
    const box = host ? new THREE.Box3().setFromObject(host) : null;
    return furniture3dSeat(spot, box && !box.isEmpty() ? box : null, floorY);
}

/**
 * Stand a loaded model on its spot, by the one fit rule room and yard share
 * (`furniture-3d-fit.ts`): turned by the piece's heading (clockwise on the
 * plan, as the 2D room turns it; a file's front faces +Z, towards the open
 * front, after its row's `yaw`), scaled uniformly to fill its footprint and
 * no taller than its picture allows, its short axis stretched a little to
 * fill the rest (`furniture3dFit`), its base on the floor and its box's
 * middle on the footprint's, or against the walls the footprint lies on
 * (`furniture3dAnchorShift`). Returns the holder the room adds.
 */
export function home3dStandModel(model: THREE.Object3D, spot: Home3dModelSpot): THREE.Group {
    gradeModel(model, spot.modelId);
    const row = furniture3dFitRow(spot.modelId);
    const holder = new THREE.Group();
    holder.name = `home-3d-model:${spot.instanceId}`;
    holder.userData['instanceId'] = spot.instanceId;
    const turn = new THREE.Group();
    turn.rotation.y = headingYaw(spot.heading);
    const front = new THREE.Group();
    front.rotation.y = row.yaw ?? 0;
    front.add(model);
    // What of the model is drawn, before the piece's heading turns it: what its contact shadow is sized by.
    const own = expandByVisibleObject(new THREE.Box3(), front).getSize(new THREE.Vector3());
    turn.add(front);
    holder.add(turn);
    holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(turn);
    const size = box.getSize(new THREE.Vector3());
    if (box.isEmpty() || size.x <= 0 || size.z <= 0) return holder;
    // Fill the footprint; a top held low (a table) pressed down first, so it keeps its footprint (`furniture3dFit`).
    // …or, a model that stands at its own size (the fence), as the yard stands it (`furniture3dOwnSize`).
    const fit = furniture3dOwnSize(spot.modelId) ? FURNITURE_3D_OWN_SIZE_FIT : furniture3dFit(size, spot, row);
    const sx = fit.scale * fit.stretchX;
    const sy = fit.scale * fit.press;
    const sz = fit.scale * fit.stretchZ;
    // The turn's scale is in its own axes: a quarter-turn across the plan swaps x and z.
    // (A heading off the quarter-turns never stretches, so its axes need no care.)
    const across = Math.round(spot.heading / 90) % 2 === 1;
    turn.scale.set(across ? sz : sx, sy, across ? sx : sz);
    const centre = box.getCenter(new THREE.Vector3());
    const shift = furniture3dAnchorShift(spot, { w: size.x * sx, d: size.z * sz }, row.anchor);
    turn.position.set(-centre.x * sx + shift.dx, -box.min.y * sy, -centre.z * sz + shift.dz);
    holder.position.set(spot.x, spot.on === undefined ? 0 : FURNITURE_3D_SURFACE_FALLBACK_Y, spot.z);
    // Its base, off the holder's origin, and its footprint in its own axes (the turn's scale is in them).
    const footprint: Home3dModelFootprint = {
        dx: shift.dx, dz: shift.dz, w: own.x * turn.scale.x, d: own.z * turn.scale.z, heading: spot.heading,
    };
    holder.userData[MODEL_FOOTPRINT] = footprint;
    return holder;
}

/** Where `home3dStandModel` records a stood model's base on its holder (`Home3dModelFootprint`). */
const MODEL_FOOTPRINT = 'home3dModelFootprint';

/**
 * A stood model's base, as `home3dStandModel` left it: its box's middle off
 * the holder's origin (world x and z), its width and depth in its own axes
 * after the fit, and the heading that turns them.
 */
interface Home3dModelFootprint {
    readonly dx: number;
    readonly dz: number;
    readonly w: number;
    readonly d: number;
    readonly heading: number;
}

/**
 * The drawn footprint of a stood model (`home3dStandModel`'s holder, where
 * it stands now), what its contact shadow is laid over (`contactBlobOver`,
 * #4819): the middle of the model's base, world x and z, and `y` its
 * holder's height (the floor, the ground, or a host's top for a seated
 * piece), and the model's visible width and depth as it stands, turned with
 * it. Null for a holder `home3dStandModel` did not stand (a flower bed's,
 * an empty file's).
 *
 * The picture's footprint reaches back from the picture's contact line, at
 * the FRONT of the footprint, where the 2D sprite's feet are; a model
 * stands on the middle of its footprint, or against the wall behind it.
 * Kept under a model, the picture's blob lay a cell in front of a potted
 * plant two cells deep, and the plant read as floating over it (owner
 * 2026-11-23: "some plants / pot floats in the air it seems"). A model's
 * blob is therefore its own. Until 2026-11-25 it was three quarters of the
 * base, so the model hid it (doc 79 §4 rank 3).
 */
export function home3dModelBlob(holder: THREE.Object3D): { x: number; y: number; z: number; w: number; d: number; yaw?: number } | null {
    const footprint = holder.userData[MODEL_FOOTPRINT] as Home3dModelFootprint | undefined;
    if (!footprint) return null;
    const x = holder.position.x + footprint.dx;
    const y = holder.position.y;
    const z = holder.position.z + footprint.dz;
    const { w, d } = footprint;
    // As a picture's blob turns (`turnedShadow`): square to the grid on a quarter-turn, its sides swapped on an odd one.
    if (footprint.heading % 90 !== 0) return { x, y, z, w, d, yaw: headingYaw(footprint.heading) };
    const across = Math.round(footprint.heading / 90) % 2 === 1;
    return { x, y, z, w: across ? d : w, d: across ? w : d };
}

/**
 * Hang a wall row's model on the back wall's face (`Home3dModelSpot.wall`):
 * after its row's `yaw` (a file's front faces +Z), scaled uniformly to fit
 * the footprint's width, the picture's height and the depth cap, whichever
 * binds, never stretched; its back (the box's far side) flat on the face,
 * centered on the picture's middle across, and on the picture's height up
 * the wall, its bottom on the picture's bottom when the height binds.
 */
export function home3dHangModel(model: THREE.Object3D, spot: Home3dModelSpot, wall: NonNullable<Home3dModelSpot['wall']>): THREE.Group {
    gradeModel(model, spot.modelId);
    const row = furniture3dFitRow(spot.modelId);
    const holder = new THREE.Group();
    holder.name = `home-3d-model:${spot.instanceId}`;
    holder.userData['instanceId'] = spot.instanceId;
    holder.userData['wall'] = true;
    const turn = new THREE.Group();
    const front = new THREE.Group();
    front.rotation.y = row.yaw ?? 0;
    front.add(model);
    turn.add(front);
    holder.add(turn);
    holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(turn);
    const size = box.getSize(new THREE.Vector3());
    holder.position.set(spot.x, wall.y, spot.z);
    if (box.isEmpty() || size.x <= 0 || size.y <= 0) return holder;
    const scale = Math.min(spot.w / size.x, spot.maxH / size.y, size.z > 0 ? spot.d / size.z : Infinity);
    turn.scale.setScalar(scale);
    const centre = box.getCenter(new THREE.Vector3());
    turn.position.set(-centre.x * scale, -box.min.y * scale + (spot.maxH - size.y * scale) / 2, -box.min.z * scale);
    return holder;
}

/**
 * Where a spot's holder stands with no host under it: on the floor, or for
 * a wall row's model on the face at its picture's bottom.
 */
export function home3dSpotBase(spot: Pick<Home3dModelSpot, 'x' | 'z' | 'wall'>): { x: number; y: number; z: number } {
    return { x: spot.x, y: spot.wall?.y ?? 0, z: spot.z };
}

/**
 * Hold a model that stands at its own size (a yard row the registry sizes,
 * `shipped(id, size, base)`, as `Camp3dProps` stands it) under `topH` by
 * the room's rule (`furniture3dPress`): pressed down, then shrunk whole,
 * about its feet and its middle, so it keeps its place on the ground. A
 * model already low enough, or no `topH`, is left as it is. The model is
 * turned about its up axis only, and scaled uniformly by its row.
 */
export function home3dHoldToTop(model: THREE.Object3D, topH: number | undefined): void {
    if (topH === undefined) return;
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    if (box.isEmpty()) return;
    const { press, shrink } = furniture3dPress(box.max.y - box.min.y, topH);
    if (press === 1 && shrink === 1) return;
    const centre = box.getCenter(new THREE.Vector3());
    model.scale.multiply(new THREE.Vector3(shrink, shrink * press, shrink));
    model.position.set(
        centre.x + (model.position.x - centre.x) * shrink,
        box.min.y + (model.position.y - box.min.y) * shrink * press,
        centre.z + (model.position.z - centre.z) * shrink,
    );
    model.updateMatrixWorld(true);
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
export function home3dStandFlower(model: THREE.Object3D, spot: Home3dModelSpot, flower: Home3dFlowerSpot, petals: PetalsMaterialSource): THREE.Group {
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
