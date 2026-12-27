import * as THREE from 'three';

import type { PlotFacts, PlotPoint, PlotTap } from '../../services/camp-3d-walk.service';
import type { Home3dYardHouse } from '../../services/home-3d-overlay.service';
import type { WalkPickupFrame } from '../../services/walk-frame';
import { CAMP_3D } from '../../config/camp-3d.config';
import { dressingHasFire } from '../../config/camp-dressing.config';
import { CAMP_3D_VFX } from '../../config/camp-3d-vfx.config';
import { campHouseChimney } from '../../config/camp-house-chimneys.config';
import { PLOT_SIGN_ART } from '../../config/road-sign';
import { flatModelAsk } from '../../../../shared/config/flat-furniture-3d.config';
import { getFurnitureDef, rotatedFootprint } from '../../../../shared/config/furniture-registry';
import { flowerSpeciesOf } from '../../../../shared/config/flower-genetics';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { getItemDef } from '../../../../shared/config/item-registry';
import { pickupModelId } from '../../../../shared/config/model-registry';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { CAMP_3D_LOT_SIGN_MODEL, WARES_STALL_MODEL, camp3dHouseModelIds, camp3dPieceModelId } from '../../lib/camp-model-ids';
import { asCrop, flowerLook, type FlowerLook } from '../../../../shared/lib/garden/garden';
import { poseHeading, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { liftCardNormals, standingCard } from '../../../../shared/lib/three/card-lighting';
import { ContactShadows, contactBlobOver, contactFootprintFlat, contactFootprintOf, type ContactBlob } from '../../../../shared/lib/three/contact-shadows';
import { disposeObject } from '../../../../shared/lib/three/dispose-object';
import { headingYaw } from '../../../../shared/lib/three/grid-world';
import { isOutlineMesh } from '../../../../shared/lib/three/object-outline';
import { MODEL_FILE } from '../../../../shared/lib/three/pmd-model-library';
import { expandByVisibleObject } from '../../../../shared/lib/three/visible-bounds';
import { seatItemAt } from '../../lib/home-interact';
import {
    home3dFurnitureArt,
    home3dLotSignArt,
    type Home3dSheetLookup,
} from '../home/home-3d-art';
import type { Home3dHouseFacade, Home3dHouseLook } from '../home/home-3d-house';
import { home3dOpaqueAt } from '../home/home-3d-pick';
import { home3dHoldToTop, home3dModelBlob, home3dSeat, home3dStandModel, type Home3dModelSpot } from '../home/home-3d-models';
import { furniture3dOwnSize, furniture3dSpotPlan, furniture3dTuck, type Furniture3dStandOf } from '../../lib/furniture-3d-fit';
import { furniture3dFlatModelWorld } from '../../config/furniture-3d-heights.config';
import {
    HOME_3D_WORLD_PER_PX,
    home3dPiece,
    home3dPieces,
    type Home3dCard,
    type Home3dDefLookup,
    type Home3dPiece,
} from '../home/home-3d-layout';
import type { Home3dGhostModel } from '../home/home-3d-cursor';
import { home3dPieceMesh, LOT_SIGN_TINT, type Home3dTextureSource } from '../home/home-3d-room';
import { Home3dStrips } from '../home/home-3d-strip';
import { Home3dDecalSampling, type Home3dDecalGround } from '../home/home-3d-decal';
import { campDecalRelief } from './camp-3d-decal-relief';
import { CampFire, campFireCrowd, CampLazyFireVfx, type CampChimneySmokeLayer, type CampFireVfxChunk, type CampPieceFlamesLayer } from './camp-3d-fire-host';
import { burnsAsCampFire, camp3dLampSources, type Camp3dLampSource } from './camp-3d-lights';
import { dressFlowerModel, flowerFootprints, type PetalsMaterialSource } from './camp-3d-flower';
import { CampFlowerSway } from './camp-3d-flower-sway';
import { rimCard, type CardRimUniforms } from './camp-3d-materials';
import { asCampTimeBlend, type CampTimeBlend, type CampTimeOfDay } from './camp-time-of-day';
import type { CampHeightfield } from './camp-heightfield';

/**
 * What stands on the camp's ground in its 3D view (ticket #3303): the
 * house, the yard's pieces, the ground pickups and the road sign. Nothing
 * here is a second opinion about the yard. Its pieces are `home3dPieces`,
 * the room's own layout, drawn by `home3dPieceMesh`, the room's own
 * builder, and the authored house is `Home3dHouseFacade`. The only step
 * taken is moving them from the yard grid onto the camp: the grid's
 * top-left on `yardOrigin`, the feet on the heightfield.
 *
 * Each of the house, a standing yard piece, a flower or crop bed at its
 * stage and a pickup has a model slot in `MODEL_REGISTRY` (steps 5 and 6).
 * Today's drawing is that slot's placeholder: it is built as it always was,
 * and swapped for the model only if the model library hands one back, which
 * it does only for a shipped row whose file arrived. The placeholder waits
 * OUT of the scene while that is being asked (owner 2026-11-05: the 2D-art
 * house showed for a moment before the 3D one), and stands only if the
 * answer is no: a row that is not shipped, a miss or a failed download.
 */

/** Where a yard piece's model stands: its slot, its footprint's centre on the ground, its turn. */
export interface Camp3dModelSlot {
    /** The `MODEL_REGISTRY` id (`yard_…`, `flower_…_<stage>`, `crop_…_<stage>`). */
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** The nearest quarter-turn, the placement's own. */
    readonly rot: PlacedItem['rot'];
    /**
     * Degrees clockwise on the plan (doc 73 §2.2), what the model turns by:
     * a model's front faces +Z at 0, and `rot × 90` is a pre-doc-73 layout's.
     */
    readonly heading: number;
    /** The footprint in whole cells at the quarter-turn: a flower bed stands one plant on each. */
    readonly cells: { readonly w: number; readonly h: number };
    /**
     * The room's spot for the piece (`home3dModelSpots`), moved onto the
     * camp: its footprint, its top held to the one height table
     * (`furniture3dTopCells`, a table a crate high) and, for a piece on a
     * table, the instance it stands on (`on`). Present only for a piece the
     * room's rules reach: a `fitted` row, or one at its own size that is a
     * table-class or named-top piece or stands on a table.
     */
    readonly spot?: Home3dModelSpot;
    /**
     * It is fitted to `spot` as the room fits it (`home3dStandModel`): every
     * furniture model, bar a flower or crop bed (one plant a cell) and a row
     * the fit table stands at its own size (`Furniture3dFitRow.ownSize`, the
     * fence) unless that row carries no size of its own (`ModelRow.fitted`).
     */
    readonly fitted?: true;
}

/**
 * Stand a loaded model in its place. It may hand back a holder it stood the
 * model in (a `fitted` row, `home3dStandModel`'s): that is what stands then.
 */
type ModelPlacer = (model: THREE.Object3D) => THREE.Object3D | void;

/** How a standing model was asked for: its slots in order, where it stands, whether it is still wanted, and what it stands in. */
interface ModelSlotRequest {
    readonly ids: readonly string[];
    readonly place: ModelPlacer;
    readonly wanted: () => boolean;
    readonly into: THREE.Object3D;
}

/** Where the props' models come from: `PmdModelLibrary`, or a spec's own. */
export interface Camp3dModelSource {
    /** Resolves to `placeholder` itself unless the slot's model is there to stand in its place. */
    load(id: string, placeholder: THREE.Object3D): Promise<THREE.Object3D>;
}

/** One yard piece as the camp stands it, in camp world units. */
export interface Camp3dYardPiece {
    /** The room's piece, moved onto the camp, feet on the ground (a flower at its stage's size). */
    readonly piece: Home3dPiece;
    /** The ground's height under the piece, world units. */
    readonly ground: number;
    /** How a flower draws today; null for any other piece. */
    readonly flower: FlowerLook | null;
    /**
     * The piece's model slot; null for a piece that never stands as one (a
     * truly flat floor or rug decal). A floor or rug row with something
     * standing in its art has one (`flatModelAsk`) and is `pictureless`.
     */
    readonly model: Camp3dModelSlot | null;
}

/**
 * Where a yard-grid world point lands on the camp: the grid centred on the
 * yard, the yard at `origin`. The editor layer moves its cursor by it and
 * its rays back by it (`Camp3dEditor`), so the two cannot disagree.
 */
export function camp3dYardOffset(yard: Pick<RoomLayout, 'w' | 'h'>, origin: PlotPoint, worldPerPx: number): { dx: number; dz: number } {
    return {
        dx: (origin.x + (yard.w * CELL_PX) / 2) * worldPerPx,
        dz: (origin.y + (yard.h * CELL_PX) / 2) * worldPerPx,
    };
}

/**
 * The yard's pieces on the camp (THREE-free): each of `home3dPieces`
 * moved by the yard's offset, its height over the ground added to the
 * ground's height where it stands. A flower takes `flowerLook`'s size,
 * scaled about its feet as the 2D bed's strip is: a standing card keeps its
 * bottom edge (and its drop below the contact line shrinks with it), and a
 * bed lying flat, as the flower rows do, keeps its front edge. Boxes keep
 * their size. Wall decals are dropped: a yard has no wall.
 */
export function camp3dYardPieces(
    yard: RoomLayout,
    origin: PlotPoint,
    field: CampHeightfield,
    options: { readonly gardenDay?: string; readonly defs?: Home3dDefLookup } = {},
): Camp3dYardPiece[] {
    const { dx, dz } = camp3dYardOffset(yard, origin, field.worldPerPx);
    const defs = options.defs ?? getFurnitureDef;
    // A floor piece lies on the drawn ground (`campDecalRelief`), which it follows from its centre out.
    const relief = campDecalRelief(field);
    const items = new Map(yard.placed.map(item => [item.instanceId, item]));
    const out: Camp3dYardPiece[] = [];
    for (const piece of home3dPieces(yard, defs)) {
        if (piece.kind === 'wall') continue;
        const item = items.get(piece.instanceId);
        const flower = item ? flowerLook(item, options.gardenDay) : null;
        const model = item ? yardModelSlot(yard, item, flower, defs, origin, field, piece.h) : null;
        const x = piece.x + dx;
        const scale = flower && piece.kind !== 'box' ? flower.scale : 1;
        // A flat bed's centre moves back towards its front edge; it stands on the drawn ground there.
        const z = piece.z + dz + (piece.kind === 'floor' ? (piece.h * (1 - scale)) / 2 : 0);
        const ground = piece.kind === 'floor' ? relief.heightAt(x, z) : field.heightAt(x / field.worldPerPx, z / field.worldPerPx);
        const shadow = piece.kind !== 'floor' && piece.shadow
            ? { ...piece.shadow, x: piece.shadow.x + dx, z: piece.shadow.z + dz }
            : null;
        const moved = {
            ...piece,
            x,
            // A flat bed's `y` is its lift, never scaled.
            y: ground + (piece.kind === 'floor' ? piece.y : piece.y * scale),
            z,
            w: piece.w * scale,
            h: piece.h * scale,
            ...(piece.kind === 'floor' ? {} : { shadow }),
        } as Home3dPiece;
        out.push({ piece: moved, ground, flower, model });
    }
    return out;
}

/**
 * A placement's slot, stood on the middle of its turned footprint
 * (`footprintSize`, float anchors and all), on the ground there. Every
 * furniture model is fitted to that footprint as the room fits it, whatever
 * its row's own size (`fitted`), bar a bed and an own-size row. A floor or
 * rug row's model (`flatModelAsk`) is also held to its row's height cap
 * (`furniture3dFlatModelWorld`): its picture's height is its depth.
 */
function yardModelSlot(
    yard: RoomLayout, item: PlacedItem, flower: FlowerLook | null, defs: Home3dDefLookup, origin: PlotPoint, field: CampHeightfield,
    pictureH: number,
): Camp3dModelSlot | null {
    const id = camp3dPieceModelId(item, flower, defs);
    const def = defs(item.furnitureId);
    if (!id || !def) return null;
    // The room's plan for it (`furniture3dSpotPlan`): where it stands, and the heights and seat it is held to.
    const plan = furniture3dSpotPlan(yard, item, def, flower !== null);
    const flat = !flower && flatModelAsk(def) === id;
    const maxH = (flat ? furniture3dFlatModelWorld(def) : undefined) ?? pictureH;
    // A chair pulled up to a table is drawn in under it, on the ground there (`furniture3dTuck`); its cell stays put.
    const tuck = flower || flat ? null : furniture3dTuck(yard, item, def, { defs, stand: yardTuckStand(yard, item, { modelId: id, maxH }, defs) });
    const col = plan.col + (tuck?.col ?? 0);
    const row = plan.row + (tuck?.row ?? 0);
    const centre = field.toWorld(origin.x + col * CELL_PX, origin.y + row * CELL_PX);
    const rot = item.rot;
    const heading = poseHeading(item);
    // A bed stands one plant a cell at its row's size; an own-size row (the fence) at its row's too.
    const bed = flower !== null || asCrop(item) !== undefined;
    const sized = furniture3dOwnSize(id);
    const fitted = flat || (!bed && !sized);
    const reached = fitted || plan.topH !== undefined || plan.on !== undefined;
    const spot: Home3dModelSpot = {
        instanceId: item.instanceId, modelId: id, x: centre.x, z: centre.z, w: plan.w, d: plan.d, rot, heading, maxH,
        ...(plan.topH !== undefined ? { topH: plan.topH } : {}),
        ...(plan.on !== undefined ? { on: plan.on } : {}),
        ...(flat ? { flat: true as const } : {}),
    };
    return {
        id, x: centre.x, y: centre.y, z: centre.z, rot, heading,
        // Whole cells, at the nearest quarter-turn: a bed stands one plant on each.
        cells: rotatedFootprint(def, rot),
        ...(reached ? { spot } : {}),
        ...(fitted ? { fitted: true as const } : {}),
    };
}

/**
 * How the yard stands a piece for a tuck (`furniture3dTuck`): the seat as
 * its slot asks it (`seat`), and any other piece as its own yard model at its
 * picture's height (`camp3dPieceModelId`, `home3dPiece`), or null for one it
 * draws as its picture. A table is never a flower or crop bed, so no look.
 */
function yardTuckStand(yard: RoomLayout, seatItem: PlacedItem, seat: { readonly modelId: string; readonly maxH: number }, defs: Home3dDefLookup): Furniture3dStandOf {
    return other => {
        if (other.instanceId === seatItem.instanceId) return seat;
        const modelId = camp3dPieceModelId(other, null, defs);
        const piece = modelId ? home3dPiece(yard, other, defs) : null;
        return modelId && piece ? { modelId, maxH: piece.h } : null;
    };
}

/**
 * Stand a yard piece's loaded model on its slot, by the room's rules
 * (owner playtest 2026-11-20: a table stands a crate high, and a piece on
 * it sits on its top; owner 2026-11-24: neighbors sit flush). A `fitted`
 * slot, every furniture model, is fitted to its footprint, centered on its
 * box, and held to its top as the room fits it (`home3dStandModel`), in a
 * holder on the ground, which is what stands then. A flower or crop bed and
 * an own-size row (`Furniture3dFitRow.ownSize`, the fence, whose posts are
 * tuned to share) stand at their own size (`ModelRow.scale`), turned by
 * their heading, and a table among them is held to the same top
 * (`home3dHoldToTop`). A piece on a table is lifted onto its host's model
 * afterwards (`Camp3dProps.seatSurfaceModels`).
 */
export function camp3dStandYardModel(model: THREE.Object3D, slot: Camp3dModelSlot): THREE.Object3D {
    if (slot.fitted && slot.spot) {
        const holder = home3dStandModel(model, slot.spot);
        holder.position.y += slot.y;
        return holder;
    }
    model.position.set(slot.x, slot.y, slot.z);
    model.rotation.y = headingYaw(slot.heading);
    home3dHoldToTop(model, slot.spot?.topH);
    return model;
}

/**
 * The house's facade on the camp, world units, and its size: its bottom
 * edge on the door, its drawn doorway (`doorX`, else the middle) over it.
 */
export function camp3dHouseUpright(
    house: Pick<Home3dYardHouse, 'w' | 'h' | 'door' | 'doorX'>,
    field: CampHeightfield,
): { readonly x: number; readonly y: number; readonly z: number; readonly w: number; readonly h: number } {
    const door = field.toWorld(house.door.x, house.door.y);
    const centre = house.door.x + house.w / 2 - (house.doorX ?? house.w / 2);
    return {
        ...door,
        x: field.toWorld(centre, house.door.y).x,
        w: house.w * HOME_3D_WORLD_PER_PX,
        h: house.h * HOME_3D_WORLD_PER_PX,
    };
}

/**
 * The road sign as a card piece: the road's picture cut at its feet row,
 * feet on the sign's point.
 */
export function camp3dSignCard(sign: PlotPoint, field: CampHeightfield): Home3dCard {
    const feet = field.toWorld(sign.x, sign.y);
    return {
        kind: 'card',
        instanceId: 'camp-sign',
        furnitureId: 'camp-sign',
        sheet: null,
        animated: false,
        flipX: false,
        tint: LOT_SIGN_TINT,
        w: PLOT_SIGN_ART.w * HOME_3D_WORLD_PER_PX,
        h: PLOT_SIGN_ART.feetRow * HOME_3D_WORLD_PER_PX,
        x: feet.x,
        y: feet.y,
        z: feet.z,
        surface: false,
        shadow: null,
    };
}

/**
 * Stand the road sign's model (`CAMP_3D_LOT_SIGN_MODEL`) where its card stands: its lowest point on the ground at the
 * card's feet, centered there across and deep, and scaled whole so its height is the card's
 * (`PLOT_SIGN_ART`'s cut, `camp3dSignCard`), so the label chip's lift
 * (`CAMP_3D_LOT_SIGN_CHIP_LIFT`) clears it as it clears the card. Its front
 * (+Z, doc 73) faces the camp's open front, as the house does; it never
 * turns to the view. A model with no extent stands on the feet as it came.
 */
export function camp3dStandLotSignModel(
    model: THREE.Object3D, at: { readonly x: number; readonly y: number; readonly z: number }, height: number,
): void {
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    model.scale.setScalar(1);
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    if (box.isEmpty() || size.y <= 0 || height <= 0) {
        model.position.set(at.x, at.y, at.z);
        return;
    }
    const scale = height / size.y;
    const center = box.getCenter(new THREE.Vector3());
    model.scale.setScalar(scale);
    model.position.set(at.x - center.x * scale, at.y - box.min.y * scale, at.z - center.z * scale);
}

export interface Camp3dPropsOptions {
    /** The objects manifest, for an animated piece's strip and the authored house's sheets. */
    readonly sheets: Home3dSheetLookup;
    /** Today's garden day: a flower watered today wears it (`flowerLook`). */
    readonly gardenDay?: string;
    /** The furniture rows; absent, the registry. A spec hands in its own. */
    readonly defs?: Home3dDefLookup;
    /** The model library; absent, every slot stays its placeholder. */
    readonly models?: Camp3dModelSource;
    /** The scene's rim on its standing cards (`rimCard`); absent, the cards take none. */
    readonly rim?: CardRimUniforms;
    /**
     * A restage changed what stands (`restage`): a piece came, went or was
     * swapped for its rebuild, so the lamps' sources moved, and `fires` says
     * whether a campfire came or went with it (a point light in the scene).
     */
    readonly restood?: (change: { readonly fires: boolean }) => void;
    /**
     * The effects chunk (`camp-3d-vfx.ts`: a fire's flames, embers and
     * smoke), asked for the first time a setting lights a standing fire;
     * absent, the fires burn with their light and glow alone.
     */
    readonly vfx?: () => Promise<CampFireVfxChunk>;
}

/** What the props drew, for a spec and the probe. */
export interface Camp3dPropsCounts {
    readonly pieces: number;
    readonly shadows: number;
    readonly house: boolean;
    readonly sign: boolean;
    /** The sign takes the scene's light (and so the night), as every other prop does. */
    readonly signLit: boolean;
    /** Yard-piece placeholders standing unlit (`MeshBasicMaterial`), which the night cannot darken: always 0. */
    readonly unlitPieces: number;
    /** The house's placeholder is held out of the scene, waiting for its model. */
    readonly houseHeld: boolean;
    /** Ground pickups standing now. */
    readonly pickups: number;
    /** Slots drawn as their model rather than their placeholder. */
    readonly models: number;
    /** Campfires burning (`CampFire`), lit or not. */
    readonly fires: number;
    /** The meshes in those models: the budget counts one draw each, in place of the placeholder's one. */
    readonly modelMeshes: number;
}

/** A yard piece as `yardPlans` reads it off the yard: what it draws from, and the key a restage compares. */
interface Camp3dYardPlan {
    readonly entry: Camp3dYardPiece;
    /** It burns as a campfire: the dressing's, or a placed row that burns (`CAMP_3D_LIGHTS.campFirePieces`). */
    readonly burning: boolean;
    /** Everything above, as one string: a piece whose key is the same draws the same. */
    readonly key: string;
}

/**
 * One yard piece as the props stand it (doc 77 §2.2, A3): everything it
 * draws, so a restage keeps it, or builds or takes it down, whole.
 */
interface Camp3dYardStand extends Camp3dYardPlan {
    readonly id: string;
    /** Its picture: standing, held out while its model is asked for, or kept for the editor's looks once the model came. */
    readonly mesh: THREE.Mesh;
    /** Its picture's drawn footprint (`y` on the ground under it, or its host's top), what its blob is laid over while it stands; null for a decal. */
    readonly blob: ContactBlob | null;
    readonly fire: CampFire | null;
    /** The model standing for it now, or null. */
    model: THREE.Object3D | null;
}

/** One ground pickup as the camp stands it: its card, or its model once that is in, and the blob under it. */
interface Camp3dPickup {
    object: THREE.Object3D;
    readonly itemId: string;
    /** Its card's width, world units: its footprint across while the card stands (`contactFootprintFlat`). */
    cardWidth: number;
    readonly feet: THREE.Vector3;
}

/** Where a piece's picture is cut, in its texels' own alpha (the room's cut). */
const PIECE_ALPHA_TEST = 0.5;

/** Is this mesh drawn at its picture's own brightness, whatever the light? */
function isUnlit(mesh: THREE.Mesh): boolean {
    return (mesh.material as THREE.Material & { isMeshBasicMaterial?: boolean }).isMeshBasicMaterial === true;
}

/**
 * The camp's props as three.js objects, with no renderer: the scene owns
 * the renderer and the loop, this owns what they draw, so a spec can build
 * the camp in jsdom and read it back.
 *
 * - Every slot asks the library first, its placeholder held out of the
 *   group meanwhile (`swapIn`'s `hold`). A model the library hands back
 *   takes the placeholder's place: on its feet, turned by the placement,
 *   the placeholder freed. A model is the library's to free. Without a
 *   model the placeholder stands, as it always did. `settled()` says when
 *   every first ask has been answered.
 * - Yard pieces are the room's cards, boxes and floor decals. A flower is
 *   tinted and sized by `flowerLook`; a flower's model has its petals
 *   tinted, its head posed for a bud or a wilt and one plant on each cell
 *   of its bed (`dressFlowerModel`), and its heads lean in the camp's wind
 *   (`CampFlowerSway`, stepped by the scene on its `uTime` and `uWind`).
 * - Ground pickups (`PlotFrame.pickups`, synced every draw) are their
 *   material's `item/` picture on a standing card, feet on the node.
 * - The house is the authored facade (one unlit plane for both sheets), or
 *   the sheet's first frame on a plain plane for a structure without one.
 *   It faces the camp's open front and never turns. Either is only the
 *   stand-in for the house's model (`camp3dHouseModelIds`: a themed house's
 *   own, then the one it is drawn as), which is lit by the scene like every
 *   other model, so the night is the camp's grade and never the night sheet.
 * - The road sign (`PlotFacts.sign`) is the crossroads signpost's model
 *   (`CAMP_3D_LOT_SIGN_MODEL`, `camp3dStandLotSignModel`), the road's card,
 *   turned to the view plane with the pieces, its placeholder by the yard
 *   pieces' rule. It is the camp's one signpost: the friend-plot slots are
 *   rows of its menu (owner 2026-11-24), not signs of their own.
 * - Every contact shadow is one soft instance of ONE mesh (`ContactShadows`):
 *   one draw call however big the yard. Every standing piece and its model,
 *   every pickup and the sign stands on one at every tier, so nothing
 *   floats; while the sun casts a shadow map they are fainter
 *   (`setShadowMapped`), grounding the piece without doubling the map's shade.
 * - Every standing card is lit as a round model is (`roundCardShading`),
 *   takes the sun's shadow map, and is sampled crisp (`crispCardEdges`),
 *   its cut by alpha-to-coverage, so it reads in the models' light and its
 *   edge does not crawl as it turns to the view.
 */
export class Camp3dProps {
    readonly group = new THREE.Group();
    /** Everything turned to the view plane: card pieces and the sign. */
    private readonly cards: THREE.Mesh[] = [];
    private readonly pieces: THREE.Mesh[] = [];
    private facade: Home3dHouseFacade | null = null;
    /** The house as it stands: the placeholder's mesh, or the model that took its place. */
    private house: THREE.Object3D | null = null;
    private readonly signMesh: THREE.Mesh | null = null;
    /** Every blob, each over its drawn footprint (`contactBlobOver`): the yard's pieces', the house's, the sign's, the stall's and the pickups'. */
    private readonly shadows = new ContactShadows('camp-3d-shadows', HOME_3D.shadowAlpha, 8, 'footprint');
    /** The road sign's card, where its footprint lies while the card stands. */
    private signFacts: Home3dCard | null = null;
    /** The house's facade line, where its footprint reaches back from while the placeholder stands. */
    private houseAt: { readonly x: number; readonly y: number; readonly z: number; readonly w: number } | null = null;
    private shadowMapped = false;
    private readonly pickups = new Map<string, Camp3dPickup>();
    /** Every model standing in a placeholder's place. */
    private readonly models = new Set<THREE.Object3D>();
    /** How each standing model was asked for: what `reloadModels` asks again. */
    private readonly slots = new Map<THREE.Object3D, ModelSlotRequest>();
    /** The camp's campfires standing (`CAMP_DRESSING`'s `fire`, and a placed row that burns): a light and a glow on each, and its particles once their chunk lands. */
    private readonly fires: CampFire[] = [];
    /** The last seed a campfire took: each fire flickers out of step with the others. */
    private fireSeed = 0;
    /** The fires' particles, their own chunk: asked for once a setting lights a standing fire (`fireVfxSettled`). */
    private readonly fireVfx: CampLazyFireVfx;
    /** The yard's small flames (torches, lanterns, a candle), the effects chunk's once it lands. */
    private flames: CampPieceFlamesLayer | null = null;
    /** The smoke on the house's chimney, the effects chunk's once it lands (`camp-3d-chimney-smoke.ts`). */
    private chimney: CampChimneySmokeLayer | null = null;
    /** Does a model the house may stand as have a flue (`CAMP_HOUSE_CHIMNEYS`)? Then it wants the effects chunk too. */
    private readonly chimneyHouse: boolean;
    /** The fires' live preset, hour and viewport, for a fire a restage builds (`buildStand`). */
    private fireSettings: Pick<GraphicsSettings, 'foliageDensity'> | null = null;
    private fireTime: CampTimeOfDay | CampTimeBlend | null = null;
    private fireViewport: readonly [number, number] | null = null;
    /** The yard's pieces that give light (`camp3dLampSources`), a burning one marked: the scene's lamps read them. */
    private lamps: readonly Camp3dLampSource[];
    /**
     * The yard's pieces standing, by instance id, in the save's order (doc 77
     * §2.2, A3): a restage keeps each whose key did not change, and builds
     * or takes down only the rest (`restage`).
     */
    private readonly stands = new Map<string, Camp3dYardStand>();
    /** A restage's new stands still waiting on their models' answers, by instance id: the stand they replace stays up meanwhile. */
    private readonly pending = new Map<string, Camp3dYardStand>();
    /** Every first ask still waiting on the library, its placeholder held out (`settled`). */
    private readonly asking = new Set<Promise<void>>();
    /** The placeholders held out of the group meanwhile. */
    private readonly held = new Set<THREE.Object3D>();
    /** The house's first ask (`houseSettled`): resolved at once for a camp with no house or no model source. */
    private houseAsk: Promise<void> = Promise.resolve();
    private disposed = false;
    /** The editor's selection highlight (`setPieceLooks`), by instance id, or null: the scene outlines it. */
    private litPiece: string | null = null;
    /** The pieces the editor draws see-through (`setPieceLooks`), by instance id. */
    private readonly fadedPieces = new Set<string>();
    /** The owner's standing pieces for the editor (`editorStanding`), rebuilt after a model comes or goes. */
    private standingCache: Map<string, THREE.Object3D> | null = null;
    /** The house as drawn see-through now (`setHouseSeeThrough`), or null. */
    private fadedHouse: THREE.Object3D | null = null;
    /** What leaves it one pane deep while it is (`nearestFaceMasks`). */
    private readonly houseMasks: THREE.Mesh[] = [];
    /**
     * A model's own copies of the library's materials (the house's, a yard
     * piece's), made the first time it fades and freed with it: a fade
     * never touches what the library shares with every other placement.
     */
    private readonly modelCopies = new Map<THREE.Object3D, THREE.Material[]>();
    /** The road sign as it stands: its card, or the crossroads model that took its place. */
    private signStanding: THREE.Object3D | null = null;
    /**
     * Where a click on each walk-up the props stand sends the walker, plot
     * px (`walkHit`): the house's door and the road sign's foot, as the facts
     * place them (the plot's own anchors).
     */
    private readonly houseDoor: PlotPoint | null;
    private readonly signPoint: PlotPoint | null;
    /**
     * Sudowoodo's stand as it stands (`PlotFacts.wares`): its model, or null
     * until (and unless) it comes. What the prompt outlines; a click on it
     * walks up to him by the plot's own nearest walk-up (`clickTargetAt`).
     */
    wares: THREE.Object3D | null = null;
    /** The owner's yard, without the camp's dressing: the editor's room (`editorYard`). */
    private ownerYard: RoomLayout | null = null;
    /** The camp's own pieces (the campfire), stood on the yard's grid beside the owner's. */
    private readonly dressing: readonly PlacedItem[];
    /** Their ids: never the editor's to pick or fade. */
    private readonly dressingIds: ReadonlySet<string>;
    /** The camp's terrain: which dressing burns (`dressingHasFire`). */
    private readonly terrainId: PlotFacts['terrainId'];
    /** Today's garden day, which the flowers wear (`flowerLook`): a restage brings a new one. */
    private gardenDay: string | undefined;
    /**
     * The tinted petals materials (`dressFlowerModel`), one per source
     * material and colour, shared by every flower that wears it. The props
     * own these copies, so `dispose` frees them; the sources stay the
     * library's.
     */
    private readonly petals = new Map<string, THREE.Material>();
    /** Each yard piece's placeholder kind (`Home3dPiece['kind']`): which way a ring rocks it (`setRocks`). */
    private readonly pieceKinds = new Map<THREE.Mesh, Home3dPiece['kind']>();
    /** The pieces rocking last draw (`setRocks`), by instance id: a ring that ends sets its piece back at rest. */
    private readonly rocking = new Set<string>();
    /** A rocking model's turn at rest (its heading), restored when its ring ends. */
    private readonly modelRest = new Map<THREE.Object3D, THREE.Quaternion>();
    /** Scratch: the axis a rock turns about, towards the lens on the plan, and the turn about it. */
    private readonly rockAxis = new THREE.Vector3();
    private readonly rockTurn = new THREE.Quaternion();
    /** The yard as these props stand it (the owner's pieces and the camp's dressing), and where it lies on the plot: `seatBounds` reads it. */
    private yardLayout: RoomLayout | null = null;
    private readonly yardOrigin: PlotPoint;
    /** The flower models in the wind: each head about its pivot, a sprout about its feet (`CampFlowerSway`). */
    private readonly flowerSway = new CampFlowerSway();
    /** The yard's animated strips on their cards and decals (a carpet's gust, a sway bed with no model), stepped by `stepStrips`. */
    private readonly strips = new Home3dStrips();
    /** The yard's floor pieces' sampled pictures, at the tier's anisotropy (`setSurfaceAnisotropy`). */
    private readonly decalSampling = new Home3dDecalSampling();
    /** What a floor piece lies on: the drawn ground's relief (`campDecalRelief`), which takes the sun's shadow map. */
    private readonly decalGround: Home3dDecalGround;
    private readonly petalsMaterial: PetalsMaterialSource = (source, tint) => {
        const key = `${source.uuid}:${tint}`;
        let material = this.petals.get(key);
        if (!material) {
            material = source.clone();
            (material as THREE.MeshStandardMaterial).color?.multiply(new THREE.Color(tint));
            this.petals.set(key, material);
        }
        return material;
    };

    constructor(
        facts: PlotFacts,
        private readonly field: CampHeightfield,
        private readonly textures: Home3dTextureSource,
        private readonly options: Camp3dPropsOptions,
    ) {
        this.group.name = 'camp-3d-props';
        // Every fire standing or waiting when the effects land takes its particles then.
        // …and the yard's small flames start, every placed fire's anchor with them (`camp-3d-piece-flames.ts`).
        this.fireVfx = new CampLazyFireVfx(options.vfx ?? null, chunk => {
            if (this.disposed) return;
            for (const fire of this.allFires()) fire.addParticles(chunk);
            const flames = (this.flames = chunk.campPieceFlames());
            if (this.fireSettings) flames.applyGraphics(this.fireSettings);
            this.group.add(flames.mesh);
            // …and the house's chimney smokes, wherever the model standing has a flue.
            const chimney = (this.chimney = chunk.campChimneySmoke());
            if (this.fireSettings) chimney.applyGraphics(this.fireSettings);
            if (this.fireTime) chimney.setTimeOfDay(asCampTimeBlend(this.fireTime));
            this.group.add(chimney.mesh);
        });
        this.decalGround = { relief: campDecalRelief(field) };
        const alive = () => !this.disposed;

        // The camp's own pieces (the campfire) stand on the yard's grid
        // beside the owner's: the plot kept only those it made solid.
        this.dressing = facts.dressing ?? [];
        this.dressingIds = new Set(this.dressing.map(item => item.instanceId));
        this.terrainId = facts.terrainId;
        this.gardenDay = options.gardenDay;
        this.yardOrigin = facts.yardOrigin;
        this.houseDoor = facts.house ? { x: facts.house.door.x, y: facts.house.door.y } : null;
        this.chimneyHouse = facts.house ? camp3dHouseModelIds(facts.house).some(id => campHouseChimney(id) !== null) : false;
        this.signPoint = facts.sign ? { x: facts.sign.x, y: facts.sign.y } : null;
        this.setYard(facts.yard);
        for (const plan of this.yardPlans()) this.buildStand(plan, false);
        this.lamps = this.standingLamps();

        if (facts.house) {
            const at = camp3dHouseUpright(facts.house, field);
            this.houseAt = at;
            const { visual, sheet } = facts.house;
            const plain = () => this.plainHouse(at, home3dFurnitureArt(sheet, true, options.sheets));
            // The authored picture stands only where no model comes: its chunk and its sheets are asked for then.
            const houseMesh = visual ? new THREE.Group() : plain();
            if (houseMesh) {
                houseMesh.name = 'camp-3d-house';
                houseMesh.position.y = at.y;
                this.group.add(houseMesh);
                this.house = houseMesh;
            }
            // A structure with no picture still takes its model: the placeholder is then nothing at all.
            // A themed house asks its own model first (`camp3dHouseModelIds`).
            this.houseAsk = this.swapIn(camp3dHouseModelIds(facts.house), houseMesh ?? new THREE.Object3D(), standing => {
                // Its front on the door line and its body behind it, on the ground the
                // plot's walker collides with (`houseColliderBoxes`, owner 2026-11-21):
                // stood on its middle, half the house was in front of the doorway.
                // On a tight camp it stands at the size that keeps every route open (`fitHouseModel`).
                const id: unknown = standing.userData['model'];
                const scale = facts.house?.modelScale ?? 1;
                standing.scale.multiplyScalar(scale);
                standing.position.set(at.x, at.y, at.z - (typeof id === 'string' ? (facts.house?.modelSetbacks?.[id] ?? 0) * scale : 0));
                standing.name = 'camp-3d-house';
                this.house = standing;
            }, undefined, true).then(async () => {
                if (!visual || this.house !== houseMesh || this.disposed) return;
                const { home3dHouseFacade } = await import('../home/home-3d-house');
                if (this.disposed) return;
                this.facade = home3dHouseFacade(at, visual, options.sheets, textures, alive);
                const picture = this.facade?.mesh ?? plain();
                if (picture) houseMesh?.add(picture);
            });
        }

        if (facts.sign) {
            const sign = camp3dSignCard(facts.sign, field);
            this.signMesh = this.signCard(sign);
            this.signMesh.name = 'camp-3d-sign';
            this.group.add(this.signMesh);
            this.signStanding = this.signMesh;
            this.signFacts = sign;
            // The crossroads model (operator screenshots 2026-11-19: the
            // road sign was the last flat signpost); the card stands only
            // if no model comes.
            void this.swapIn(CAMP_3D_LOT_SIGN_MODEL, this.signMesh, model => {
                camp3dStandLotSignModel(model, sign, sign.h);
                this.signStanding = model;
            }, undefined, true);
        }

        // Sudowoodo's stand (owner playtest 2026-11-21, `wares-stall.ts`): the
        // operator's model, its front (+Z) to the camp's open front, on its
        // point (in front of where he stands, so he is behind its counter),
        // at its row's own size. Nothing stands in for
        // it (no box, no card) while it loads or on a miss; it casts the
        // sun's shadow as every model does. Kept this small on purpose: the
        // chunk has no room (`CAMP_3D.maxGzipBytes`).
        const wares = facts.wares;
        if (wares) {
            const feet = field.toWorld(wares.x, wares.y);
            void this.swapIn(WARES_STALL_MODEL, new THREE.Object3D(), model => {
                model.position.set(feet.x, feet.y, feet.z);
                model.name = 'camp-3d-wares';
                this.wares = model;
            });
        }
        this.layBlobs();
        this.group.add(this.shadows.group);
    }


    /**
     * The yard moved under the open view (doc 77 §2.2, A3): the garden's
     * sync, or an editor's commit on every Lift and placement. Only what
     * changed is built or taken down, by instance id: a piece whose key
     * (`yardPlans`) is the same keeps its picture, model, blob, strip, sway,
     * fire and lamp; a piece gone from the yard goes at once; a piece added,
     * moved, turned or grown is built beside the one it replaces, held out
     * of sight, and swapped for it only once its model has answered
     * (`land`), so it never shows late nor flashes its 2D art. The house,
     * the signs, the pickups and the dressing stay. Resolves once every
     * piece this restage built has its answer (`settled`). Never rejects.
     */
    restage(facts: PlotFacts, gardenDay: string | undefined): Promise<void> {
        if (this.disposed) return Promise.resolve();
        this.gardenDay = gardenDay;
        this.setYard(facts.yard);
        const plans = this.yardPlans();
        const ids = new Set(plans.map(plan => plan.entry.piece.instanceId));
        let gone = false;
        let fires = false;
        for (const [id, stand] of this.pending) {
            if (ids.has(id)) continue;
            this.pending.delete(id);
            this.takeDownStand(stand);
        }
        for (const [id, stand] of this.stands) {
            if (ids.has(id)) continue;
            this.stands.delete(id);
            this.rocking.delete(id);
            this.takeDownStand(stand);
            gone = true;
            fires ||= stand.fire !== null;
        }
        for (const plan of plans) {
            const id = plan.entry.piece.instanceId;
            const waiting = this.pending.get(id);
            if (waiting?.key === plan.key) continue;
            // A rebuild still waiting is overtaken: it never showed.
            if (waiting) {
                this.pending.delete(id);
                this.takeDownStand(waiting);
            }
            if (this.stands.get(id)?.key !== plan.key) this.buildStand(plan, true);
        }
        if (gone) this.restood(fires);
        return this.settled();
    }

    /** The yard these props stand: the owner's, and with it the camp's dressing (the plot kept only those it made solid). */
    private setYard(yard: RoomLayout | null): void {
        this.ownerYard = yard;
        this.yardLayout = yard && this.dressing.length ? { ...yard, placed: [...yard.placed, ...this.dressing] } : yard;
    }

    /** The yard's pieces on the camp (`camp3dYardPieces`), each with whether it burns and its key. */
    private yardPlans(): Camp3dYardPlan[] {
        const layout = this.yardLayout;
        if (!layout) return [];
        const yard = camp3dYardPieces(layout, this.yardOrigin, this.field, { gardenDay: this.gardenDay, defs: this.options.defs });
        return yard.map(entry => {
            const burning = dressingHasFire(this.terrainId, entry.piece.instanceId) || burnsAsCampFire(entry.piece.furnitureId);
            return { entry, burning, key: JSON.stringify([entry, burning]) };
        });
    }

    /**
     * Build one yard piece's stand. With `pending` (a restage's) it waits
     * in `pending` for its model's answer and joins the yard then (`land`);
     * otherwise (the props' first build) it stands at once, its placeholder
     * held for its model as every first ask is.
     */
    private buildStand(plan: Camp3dYardPlan, pending: boolean): Camp3dYardStand {
        const { entry: { piece, flower, model, ground }, burning } = plan;
        const alive = () => !this.disposed;
        // The dressing's campfire, and a placed row that burns as it does
        // (`CAMP_3D_LIGHTS.campFirePieces`): on its model slot's middle,
        // or the piece's own feet for a row with no slot.
        let fire: CampFire | null = null;
        if (burning) {
            const at = model ? new THREE.Vector3(model.x, model.y, model.z) : new THREE.Vector3(piece.x, ground, piece.z);
            fire = new CampFire(at.setY(at.y + CAMP_3D_VFX.fire.baseLift), ++this.fireSeed);
            if (this.fireSettings) fire.applyGraphics(this.fireSettings);
            if (this.fireTime) fire.setTimeOfDay(this.fireTime);
            if (this.fireViewport) fire.setViewport(...this.fireViewport);
            // Its light and glow stand at once; its particles once the effects chunk is here.
            const vfx = this.fireVfx.chunk;
            if (vfx) fire.addParticles(vfx);
            else if (this.fireSettings) this.fireVfx.want(this.fireSettings);
        }
        // Lit, as the sign, the pickups and the shipped models are: drawn
        // at its picture's own brightness a placed piece stayed at noon
        // all night (owner 2026-11-10, the wood stack).
        // An animated strip plays as 2D plays it (gap 14), but a seed or a
        // wilted bloom holds its frame (`FlowerLook.still`), as 2D holds it.
        const strips = flower?.still ? undefined : this.strips;
        // A floor piece whose picture is never drawn (#4720): it stands as its model or nothing,
        // so its picture is never loaded, and never joins the group, even while the model loads.
        const pictureless = piece.kind === 'floor' && piece.pictureless === true;
        const art = pictureless ? null : home3dFurnitureArt(piece.sheet, piece.animated, this.options.sheets);
        const mesh = home3dPieceMesh(piece, art, this.textures, alive, {
            lit: true, strips, ground: this.decalGround, sampling: this.decalSampling,
        });
        if (flower) this.dressFlower(mesh, flower);
        this.pieceKinds.set(mesh, piece.kind);
        mesh.userData['pieceKind'] = piece.kind;
        if (piece.kind === 'card' || piece.kind === 'turnaround') this.faceCard(mesh);
        this.pieces.push(mesh);
        if (pictureless) mesh.userData['pictureless'] = true;
        else this.group.add(mesh);
        // A piece on a heading off the quarter-turns turns its blob with it (doc 73).
        const shadow = 'shadow' in piece ? piece.shadow : null;
        // On the ground under it, or a host's top over that.
        const blob = shadow ? {
            x: shadow.x, y: this.field.heightAt(shadow.x / this.field.worldPerPx, shadow.z / this.field.worldPerPx) + (shadow.y ?? 0),
            z: shadow.z, w: shadow.w, d: shadow.d, yaw: shadow.yaw,
        } : null;
        const stand: Camp3dYardStand = { ...plan, id: piece.instanceId, mesh, blob, fire, model: null };
        if (pending) {
            this.pending.set(stand.id, stand);
        } else {
            this.stands.set(stand.id, stand);
            if (fire) this.standFire(fire);
        }
        // The editor's see-through reaches a rebuilt piece under the same id.
        if (this.fadedPieces.has(stand.id)) fadePicture(mesh, true);
        if (!model) {
            if (pending) this.land(stand);
            return stand;
        }
        const asked = this.swapIn(model.id, mesh, loaded => {
            const standing = camp3dStandYardModel(loaded, model);
            stand.model = standing;
            if (flower) {
                standing.userData['flower'] = flower.stage;
                // The petals tinted, the head posed for a bud or a
                // wilt, one plant a cell (`dressFlowerModel`).
                const species = flowerSpeciesOf(piece.furnitureId);
                dressFlowerModel(standing, flower, species, model.cells, this.petalsMaterial);
                // In the camp's wind, seeded by the bed as the 2D bed is.
                this.flowerSway.add(standing, flower, species, piece.instanceId, model);
            }
            return standing;
        }, () => this.stands.get(stand.id) === stand || this.pending.get(stand.id) === stand, true);
        if (pending) {
            // `settled` waits for the swap itself, not only the answer.
            const landed = asked.then(() => this.land(stand));
            this.asking.add(landed);
            void landed.finally(() => this.asking.delete(landed));
        }
        return stand;
    }

    /** A restage's stand, its model answered: it takes the place of the one it rebuilds, which goes in the same step. */
    private land(stand: Camp3dYardStand): void {
        if (this.disposed || this.pending.get(stand.id) !== stand) return;
        this.pending.delete(stand.id);
        const old = this.stands.get(stand.id);
        if (old) this.takeDownStand(old);
        // A rebuilt piece keeps its place in the save's order.
        this.stands.set(stand.id, stand);
        if (stand.fire) this.standFire(stand.fire);
        this.showPiece(stand.id);
        this.restood(stand.fire !== null || !!old?.fire);
    }

    private standFire(fire: CampFire): void {
        this.fires.push(fire);
        this.group.add(fire.group);
    }

    /** What stands moved: the pieces on tables seated again, the blobs laid again, the lamps read again, and the scene told. */
    private restood(fires: boolean): void {
        this.seatSurfaceModels();
        this.standingCache = null;
        this.lamps = this.standingLamps();
        this.layBlobs();
        this.wantVfx();
        this.options.restood?.({ fires });
    }

    /**
     * Every piece on a yard table onto the top of the model it stands on (a
     * candle on its table), wherever that top came out once the host stood
     * (`home3dSeat`, the room's own seat), or table high over the ground
     * while the host has no model. Run whenever a model lands or a stand
     * goes, as the room's `seatSurfaceModels` is.
     */
    private seatSurfaceModels(): void {
        for (const stand of [...this.stands.values(), ...this.pending.values()]) {
            const seat = stand.model && this.seatOn(stand.entry.model);
            if (seat) stand.model?.position.copy(seat);
        }
    }

    /** Where a slot on a yard table stands (`home3dSeat` on its host's model, if one stands), or null for a slot on no table. */
    private seatOn(slot: Camp3dModelSlot | null): { x: number; y: number; z: number } | null {
        const spot = slot?.spot;
        if (!spot || spot.on === undefined) return null;
        const host = this.stands.get(spot.on)?.model ?? null;
        return home3dSeat(spot, host && this.models.has(host) ? host : null, slot.y);
    }

    /** The lamps of the pieces standing now, in the save's order (`camp3dLampSources`). */
    private standingLamps(): Camp3dLampSource[] {
        const stands = [...this.stands.values()];
        return camp3dLampSources(stands.map(stand => stand.entry), new Set(stands.filter(stand => stand.burning).map(stand => stand.id)), this.options.defs);
    }

    /** Take a stand down whole: its model, its picture wherever it is, its fire. Its blob and lamp go with the next `restood`. */
    private takeDownStand(stand: Camp3dYardStand): void {
        const { mesh, fire, model } = stand;
        if (model && this.models.has(model)) this.takeDown(model);
        this.held.delete(mesh);
        this.pieceKinds.delete(mesh);
        // Freeing its material takes its strip out too (`Home3dStrips.add`).
        this.takeDown(mesh);
        if (fire) {
            const index = this.fires.indexOf(fire);
            if (index >= 0) this.fires.splice(index, 1);
            fire.dispose();
        }
        this.standingCache = null;
    }

    /** Is this placeholder a restage's rebuild, not yet standing (`pending`)? */
    private isPending(mesh: THREE.Object3D): boolean {
        for (const stand of this.pending.values()) if (stand.mesh === mesh) return true;
        return false;
    }


    /**
     * A lit standing card: the scene's rim on its picture's lit edge
     * (`rimCard`), lit as a round model beside it is and its picture
     * sampled crisp with its cut by coverage (`standingCard`), so it reads
     * in the models' light and its edge holds still as it turns.
     */
    private standCard(mesh: THREE.Mesh): void {
        const material = mesh.material;
        if (!(material instanceof THREE.MeshLambertMaterial)) return;
        if (this.options.rim) rimCard(material, this.options.rim, mesh.scale.x);
        standingCard(material, { coverage: !material.transparent });
    }

    /**
     * A signpost's card, the road's or a slot's: lit, as the trees and the
     * models round it are (drawn at its picture's own brightness it glowed
     * at night, owner 2026-11-05, the Snow), stood as a card and turned with
     * the view.
     */
    private signCard(card: Home3dCard): THREE.Mesh {
        const mesh = home3dPieceMesh(card, home3dLotSignArt(), this.textures, () => !this.disposed, { lit: true });
        this.faceCard(mesh);
        return mesh;
    }

    /** A standing card (a yard piece's, a sign's, a pickup's): normals lifted, stood (`standCard`) and turned with the view (`faceView`). */
    private faceCard(mesh: THREE.Mesh): void {
        liftCardNormals(mesh.geometry);
        this.standCard(mesh);
        this.cards.push(mesh);
    }

    /**
     * A yard piece's footprint: its picture's, reaching back from the
     * picture's contact line, or once a model stands for it the model's own,
     * under the middle of its visible base at its holder's height (the
     * ground, or its host's top): a fitted model's as `home3dStandModel`
     * recorded it (`home3dModelBlob`), as the room lays it (owner
     * 2026-11-23: "some plants / pot floats in the air it seems"), any
     * other model's visible bounds (`contactFootprintOf`). Null for a floor
     * piece (#4720).
     */
    private standFootprint(stand: Camp3dYardStand): ContactBlob | null {
        const picture = stand.blob;
        const model = stand.model?.parent ? stand.model : null;
        if (!picture || !model) return picture;
        return home3dModelBlob(model) ?? contactFootprintOf(model) ?? picture;
    }

    /**
     * Every footprint standing now, each laid over by its blob (`layBlobs`):
     * the yard's pieces', the house's (its model's visible bounds, or its
     * facade's line with the house behind it), the road sign's (its model,
     * or its card), the stall's and each pickup's (its model, or its card on
     * its feet).
     */
    private footprints(): ContactBlob[] {
        const out: ContactBlob[] = [];
        const take = (footprint: ContactBlob | null): void => {
            if (footprint) out.push(footprint);
        };
        for (const stand of this.stands.values()) {
            const plants = stand.blob && stand.model?.parent ? flowerFootprints(stand.model) : null;
            if (plants) out.push(...plants);
            else take(this.standFootprint(stand));
        }
        const house = this.house?.parent ? this.house : null;
        if (house && this.models.has(house)) take(contactFootprintOf(house));
        else if (house && this.houseAt) take(contactFootprintFlat(this.houseAt.x, this.houseAt.y, this.houseAt.z, this.houseAt.w, true));
        const sign = this.signStanding?.parent ? this.signStanding : null;
        if (sign && sign !== this.signMesh) take(contactFootprintOf(sign));
        else if (sign && this.signFacts) take(contactFootprintFlat(this.signFacts.x, this.signFacts.y, this.signFacts.z, this.signFacts.w));
        if (this.wares?.parent) take(contactFootprintOf(this.wares));
        for (const pickup of this.pickups.values()) {
            const object = pickup.object.parent ? pickup.object : null;
            if (object && this.models.has(object)) take(contactFootprintOf(object));
            else if (object) take(contactFootprintFlat(pickup.feet.x, pickup.feet.y, pickup.feet.z, pickup.cardWidth));
        }
        return out;
    }

    /** Every blob laid again, over every footprint standing now (`footprints`), each `view.shadowLift` over what it lies on. */
    private layBlobs(): void {
        if (this.disposed) return;
        const shadows = this.shadows;
        shadows.begin();
        for (const footprint of this.footprints()) {
            const blob = contactBlobOver(footprint);
            shadows.push(blob.x, blob.y + CAMP_3D.view.shadowLift, blob.z, blob.w, blob.d, blob.yaw);
        }
        shadows.end();
    }

    /** Turn every card and the sign to the view plane, at the camera's yaw (the room's `faceView`). */
    faceView(yaw: number): void {
        for (const mesh of this.cards) mesh.rotation.y = yaw;
    }

    /** The owner's yard as these props stand it (the camp's dressing left out), and its grid's top-left on the plot. */
    editorYard(): { readonly layout: RoomLayout | null; readonly origin: PlotPoint } {
        return { layout: this.ownerYard, origin: this.yardOrigin };
    }

    /**
     * The owner's STANDING yard pieces (cards, turnarounds, boxes) by
     * instance id, camp world space: the model standing for each, else its
     * picture (`Home3dRoom.standingPieces`' camp twin). What the editor
     * picks and tests its sight lines against (`Camp3dEditor`). A piece
     * whose model came is its model, lit or faded (it fades in place), so
     * its own fade never changes the shape the next frame's test reads. The
     * camp's dressing is not the editor's.
     */
    editorStanding(): ReadonlyMap<string, THREE.Object3D> {
        if (this.standingCache) return this.standingCache;
        const standing = new Map<string, THREE.Object3D>();
        const owned = (object: THREE.Object3D) => {
            const id = object.userData['instanceId'];
            return typeof id === 'string' && !this.dressingIds.has(id) && isStandingKind(object.userData['pieceKind']) ? id : null;
        };
        for (const mesh of this.pieces) {
            // A rebuild waiting on its model is not drawn: the piece it replaces is.
            const id = this.isPending(mesh) ? null : owned(mesh);
            if (id) standing.set(id, mesh);
        }
        for (const model of this.models) {
            const id = model.userData['yardPiece'] === true ? owned(model) : null;
            if (id) standing.set(id, model);
        }
        this.standingCache = standing;
        return standing;
    }

    /**
     * The editor's looks, by the room's rules (`Home3dRoom.setHighlight`,
     * `setSeeThrough`): `lit` is the piece the scene outlines
     * (`pieceObjects`, `ObjectOutline`), its model or picture drawn exactly
     * as before, and each of `faded` is drawn at
     * `HOME_3D.seeThrough.opacity` with its cut scaled to match, a model
     * in its own copies of the library's materials. A piece is NEVER
     * swapped for its 2D picture by a look (owner 2026-11-20: hovering a
     * piece "switches to the 2d sprite of that object which is very
     * jarring"). Every other piece is as the walk draws it. Idempotent:
     * only a piece whose look changed is touched.
     */
    setPieceLooks(lit: string | null, faded: ReadonlySet<string>): void {
        if (this.disposed) return;
        const changed = new Set<string>();
        if (lit !== this.litPiece) {
            if (this.litPiece) changed.add(this.litPiece);
            if (lit) changed.add(lit);
            this.litPiece = lit;
        }
        for (const id of this.fadedPieces) if (!faded.has(id)) changed.add(id);
        for (const id of faded) if (!this.fadedPieces.has(id)) changed.add(id);
        if (changed.size === 0) return;
        this.fadedPieces.clear();
        for (const id of faded) this.fadedPieces.add(id);
        for (const id of changed) this.showPiece(id);
    }

    /**
     * The editor's piece in hand as its model (owner playtest 2026-11-21: a
     * lifted piece must never switch to its 2D picture): the slot this yard
     * would stand the placement on (`yardModelSlot`), stood by
     * `camp3dStandYardModel` and dressed as a bed is (`dressFlowerModel`), a
     * piece on a table seated on its host's model (`piece` is its picture,
     * whose height bounds a fitted row's), moved by `-shift` from
     * camp world space into the editor's cursor space (`Camp3dEditor`). Null
     * for a piece the camp draws as its picture (a decal, a row with no yard
     * model) or with no library.
     */
    ghostModel(item: PlacedItem, piece: Home3dPiece, shift: THREE.Vector3Like): Home3dGhostModel | null {
        const models = this.options.models;
        const yard = this.yardLayout;
        const defs = this.options.defs ?? getFurnitureDef;
        const flower = flowerLook(item, this.gardenDay);
        const slot = yard && models && !this.disposed ? yardModelSlot(yard, item, flower, defs, this.yardOrigin, this.field, piece.h) : null;
        if (!slot || !models) return null;
        return {
            // Its slot (a bed's stage with it) and heading decide its size and top (`home3dModelShapeKey`).
            key: `${slot.id}:${slot.heading}:${slot.spot?.on}:${flower?.tint}`,
            stand: async () => {
                const placeholder = new THREE.Object3D();
                const loaded = await models.load(slot.id, placeholder);
                if (loaded === placeholder) return null;
                const standing = camp3dStandYardModel(loaded, slot);
                // Where it stands off its slot (a held top shrinks about its middle), kept as it moves.
                standing.userData['ghostOffset'] = standing.position.clone().sub(slot);
                if (flower) dressFlowerModel(standing, flower, flowerSpeciesOf(item.furnitureId), slot.cells, this.petalsMaterial);
                return standing;
            },
            place: standing => {
                // On a table, its host's top, as the placed piece is seated; else its slot.
                const seat = this.seatOn(slot);
                standing.position.copy(seat ?? slot).sub(shift);
                if (!seat) standing.position.add(standing.userData['ghostOffset'] as THREE.Vector3);
            },
        };
    }

    /** The highlighted piece and the see-through ones, as drawn now: for a spec and the probe. */
    pieceLooks(): { readonly lit: string | null; readonly faded: readonly string[] } {
        return { lit: this.litPiece, faded: [...this.fadedPieces] };
    }

    /**
     * What is drawn of one yard piece now, by instance id: its model where
     * one stands, else its picture (a restage waiting on its model is not
     * drawn: the piece it replaces is). Empty for a piece not standing.
     * What the scene's outline rings (`ObjectOutline`).
     */
    pieceObjects(instanceId: string): THREE.Object3D[] {
        if (this.disposed) return [];
        const models = [...this.models].filter(model =>
            model.userData['yardPiece'] === true && model.userData['instanceId'] === instanceId && model.parent !== null && model.visible);
        if (models.length) return models;
        return this.pieces.filter(mesh => mesh.userData['instanceId'] === instanceId && mesh.parent !== null && !this.isPending(mesh));
    }

    /** The camp's house as it stands now (its model, else its facade or card); null with none standing. */
    houseObject(): THREE.Object3D | null {
        const house = this.house;
        return !this.disposed && house && inScene(house, this.group) ? house : null;
    }

    /** The road sign as it stands now (its model, else its card); null with none. */
    signObject(): THREE.Object3D | null {
        const sign = this.signStanding;
        return !this.disposed && sign && inScene(sign, this.group) ? sign : null;
    }

    /** A ground pickup as it lies now (its model, else its card); null for one not lying here. */
    pickupObject(id: string): THREE.Object3D | null {
        const object = this.pickups.get(id)?.object;
        return !this.disposed && object && inScene(object, this.group) ? object : null;
    }

    /**
     * Draw the house see-through (`HOME_3D.seeThrough.opacity`) while
     * `hides` says what of it stands this frame (its model, else its facade
     * or card) is in the way of the editor's cursor (`Home3dOccluders.hides`),
     * else as the walk draws it: the room's rule (`Home3dRoom.setHouseSeeThrough`).
     * A model fades in its own copies of the library's materials, made the
     * first time it fades; the facade fades in its shader.
     */
    setHouseSeeThrough(hides: (house: THREE.Object3D) => boolean): void {
        const house = this.house;
        const fade = !this.disposed && house !== null && inScene(house, this.group) && house.visible && hides(house) ? house : null;
        if (fade === this.fadedHouse) return;
        // A house its model replaced went with its materials; the one standing is opaque.
        if (this.fadedHouse && this.fadedHouse === house) this.fadeModel(house, false);
        for (const mask of this.houseMasks.splice(0)) freeMask(mask);
        if (fade) {
            this.fadeModel(fade, true);
            this.houseMasks.push(...nearestFaceMasks(fade));
        }
        this.fadedHouse = fade;
    }

    /** Is the house drawn see-through now? */
    get houseSeeThrough(): boolean {
        return this.fadedHouse !== null;
    }

    /**
     * Rock these yard pieces this draw (a rung bell, `home3dRingRocks`):
     * radians clockwise on screen, by instance id, each about its own feet,
     * and every piece that rocked last draw and is not listed now set back
     * at rest: the room's rule (`Home3dRoom.setRocks`). A card turns in its
     * own plane (it already faces the view plane, `faceView`); a box and a
     * piece's model turn about the axis towards the lens on the plan, at the
     * camera's `yaw`, through its feet on the ground (a model's footprint
     * centre), after the model's own heading. Either way the piece leans
     * across the screen, as the 2D sprite does about its origin. Call it
     * after `faceView`, every draw; a floor decal never rocks.
     */
    setRocks(rocks: ReadonlyMap<string, number>, yaw: number): void {
        if (this.disposed || (rocks.size === 0 && this.rocking.size === 0)) return;
        this.rockAxis.set(Math.sin(yaw), 0, Math.cos(yaw));
        for (const id of this.rocking) if (!rocks.has(id)) this.rockPiece(id, 0);
        this.rocking.clear();
        for (const [id, angle] of rocks) {
            if (this.rockPiece(id, angle)) this.rocking.add(id);
        }
    }

    /**
     * The seat under a sitter's feet at `at` (plot-world px, the frame's), as
     * drawn this frame: its card, box or model, world space
     * (`expandByVisibleObject`), after `faceView` and `setRocks`. The seated
     * leader is drawn over it (doc 77 §6). False, with `out` empty, where
     * no seat stands.
     */
    seatBounds(at: PlotPoint, out: THREE.Box3): boolean {
        out.makeEmpty();
        if (this.disposed || !this.yardLayout) return false;
        const cell = { x: Math.floor((at.x - this.yardOrigin.x) / CELL_PX), y: Math.floor((at.y - this.yardOrigin.y) / CELL_PX) };
        const seat = seatItemAt(this.yardLayout, cell);
        if (!seat) return false;
        for (const mesh of this.pieces) {
            if (mesh.userData['instanceId'] === seat.instanceId && mesh.parent) expandByVisibleObject(out, mesh);
        }
        for (const model of this.models) {
            if (model.userData['yardPiece'] === true && model.userData['instanceId'] === seat.instanceId && model.parent) expandByVisibleObject(out, model);
        }
        return !out.isEmpty();
    }

    /** The yard pieces rocking now, in the save's order: for a spec and the probe. */
    rockingPieces(): string[] {
        const order = [...this.pieceKinds.keys()].map(mesh => mesh.userData['instanceId'] as string);
        return order.filter(id => this.rocking.has(id));
    }

    /** One piece's rock, radians clockwise on screen: its placeholder or its model, whichever stands. False when the yard has no such piece. */
    private rockPiece(instanceId: string, angle: number): boolean {
        const turn = -angle || 0;
        let found = false;
        for (const mesh of this.pieces) {
            if (mesh.userData['instanceId'] !== instanceId) continue;
            const kind = this.pieceKinds.get(mesh);
            // A card's local z is the view axis once `faceView` turned it.
            if (kind === 'card' || kind === 'turnaround') mesh.rotation.z = turn;
            else if (kind === 'box') mesh.quaternion.setFromAxisAngle(this.rockAxis, turn);
            else continue;
            found = true;
        }
        for (const model of this.models) {
            if (model.userData['yardPiece'] !== true || model.userData['instanceId'] !== instanceId) continue;
            found = true;
            let rest = this.modelRest.get(model);
            if (!rest) {
                rest = model.quaternion.clone();
                this.modelRest.set(model, rest);
            }
            if (turn === 0) {
                model.quaternion.copy(rest);
                this.modelRest.delete(model);
            } else {
                model.quaternion.copy(this.rockTurn.setFromAxisAngle(this.rockAxis, turn)).multiply(rest);
            }
        }
        return found;
    }

    /**
     * Stand the plot's ground pickups (`PlotFrame.pickups`): one the plot
     * drew is stood, and one it no longer draws (taken, or a visit begun)
     * goes. Called every draw; idempotent.
     */
    syncPickups(pickups: readonly WalkPickupFrame[]): void {
        if (this.disposed) return;
        let moved = false;
        for (const [id, pickup] of this.pickups) {
            if (pickups.some(lying => lying.id === id)) continue;
            this.pickups.delete(id);
            this.takeDown(pickup.object);
            moved = true;
        }
        for (const pickup of pickups) {
            if (this.pickups.has(pickup.id)) continue;
            moved = true;
            const card = this.pickupCard(pickup);
            const entry: Camp3dPickup = {
                object: card, itemId: pickup.itemId, feet: card.position.clone(), cardWidth: Math.abs(card.scale.x),
            };
            card.userData['blob'] = entry;
            this.pickups.set(pickup.id, entry);
            this.group.add(card);
            this.swapIn(pickupModelId(pickup.itemId), card, standing => {
                standing.position.copy(entry.feet);
                entry.object = standing;
            }, () => this.pickups.get(pickup.id) === entry, true);
        }
        if (moved) this.layBlobs();
    }

    /** The authored house's flicker cell for this draw; reduced motion holds its first phase. */
    stepHouse(nowMs: number, reducedMotion: boolean): void {
        if (!this.disposed) this.facade?.step(nowMs, reducedMotion);
    }

    /** Each campfire's flicker and particles, the small flames and the chimney's smoke, this draw. */
    stepFires(seconds: number, reducedMotion: boolean): void {
        if (this.disposed) return;
        this.flames?.step(this.stands.values(), seconds, reducedMotion);
        this.chimney?.step(this.houseObject(), seconds, reducedMotion);
        // After the flames moved each fire onto its wood: who stands near whom.
        campFireCrowd(this.fires);
        for (const fire of this.fires) fire.step(seconds, reducedMotion);
    }

    /**
     * Lean every flower model's heads for this draw, on the scene's clock
     * and wind (`uTime`, `uWind`: 0 under Reduce Motion, which holds them
     * at their pose).
     */
    stepFlowers(seconds: number, wind: number): void {
        if (!this.disposed) this.flowerSway.step(seconds, wind);
    }

    /** Every animated strip's frame for this draw (Reduce Motion holds frame one, as 2D does). */
    stepStrips(nowMs: number, reducedMotion: boolean): void {
        if (!this.disposed) this.strips.step(nowMs, reducedMotion);
    }

    /** How many yard pieces play an animated strip, for a spec and the probe. */
    stripCount(): number {
        return this.strips.size;
    }

    /** The flower head nodes (and headless plants) swaying now. */
    swayingFlowerNodes(): number {
        return this.flowerSway.nodeCount;
    }

    /** Light the campfires for the video preset (Medium and up); true when a point light came or went. */
    applyFireGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): boolean {
        this.fireSettings = settings;
        let changed = false;
        for (const fire of this.fires) changed = fire.applyGraphics(settings) || changed;
        for (const { fire } of this.pending.values()) fire?.applyGraphics(settings);
        this.flames?.applyGraphics(settings);
        this.chimney?.applyGraphics(settings);
        this.wantVfx();
        return changed;
    }

    /**
     * Settles once the fires' effects chunk has landed and dressed every
     * fire, or failed; at once while none was asked for (Low, the software
     * row, a camp with no fire, or no loader).
     */
    fireVfxSettled(): Promise<void> {
        return this.fireVfx.ready;
    }

    setFireTime(time: CampTimeOfDay | CampTimeBlend): void {
        this.fireTime = time;
        for (const fire of this.allFires()) fire.setTimeOfDay(time);
        this.chimney?.setTimeOfDay(asCampTimeBlend(time));
    }

    setFireViewport(heightPx: number, fovDeg: number): void {
        this.fireViewport = [heightPx, fovDeg];
        for (const fire of this.allFires()) fire.setViewport(heightPx, fovDeg);
    }

    /** The effects chunk, asked for while a fire, a flickering lamp (a flame) or a house with a chimney stands. */
    private wantVfx(): void {
        if (this.fireSettings && (this.chimneyHouse || this.allFires().length || this.lamps.some(lamp => lamp.light.flicker))) this.fireVfx.want(this.fireSettings);
    }

    /** The fires standing and those a restage's rebuilds carry. */
    private allFires(): CampFire[] {
        const waiting = [...this.pending.values()].flatMap(stand => (stand.fire ? [stand.fire] : []));
        return waiting.length ? [...this.fires, ...waiting] : this.fires;
    }

    /** The fires' points and glow, and the chimney's smoke: not surfaces, so GTAO's normal pass must not see them. */
    fireMeshes(): readonly THREE.Object3D[] {
        return [...this.fires.flatMap(fire => fire.hiddenFromAo), ...(this.flames ? [this.flames.mesh] : []), ...(this.chimney?.meshes ?? [])];
    }

    /** The draws the fires cost now, the chimney's smoke with them. */
    fireDrawCalls(): number {
        return this.fires.reduce((sum, fire) => sum + fire.drawCalls, (this.flames?.drawCalls ?? 0) + (this.chimney?.drawCalls ?? 0));
    }

    /** The yard's pieces that give light, each where its light sits, a burning one marked (`Camp3dLights`). */
    lampSources(): readonly Camp3dLampSource[] {
        return this.lamps;
    }

    /** Where each fire burns, world units: the probe's and the spec's. */
    firePositions(): readonly THREE.Vector3[] {
        return this.fires.map(fire => fire.group.position.clone());
    }

    /**
     * The sun casts a shadow map now (or not): the blobs stay, at
     * `contactShadow.underShadowMap` of their darkness under one, so a
     * piece is grounded at every tier and never shaded twice over.
     */
    setShadowMapped(mapped: boolean): void {
        this.shadowMapped = mapped;
        this.shadows.setOpacity(HOME_3D.shadowAlpha * (mapped ? HOME_3D.contactShadow.underShadowMap : 1));
    }

    /** Is the sun's shadow map on (`setShadowMapped`)? */
    get isShadowMapped(): boolean {
        return this.shadowMapped;
    }

    /**
     * The anisotropy the yard's floor pieces are sampled with: the tier's,
     * under the GPU's cap (`home3dSurfaceAnisotropy`), as the room's floor
     * and its rugs are. Live: every picture already drawn moves with it.
     */
    setSurfaceAnisotropy(anisotropy: number): void {
        if (!this.disposed) this.decalSampling.setAnisotropy(anisotropy);
    }

    /** The floor pieces' sampling now: their anisotropy and how many pictures are drawn at it. For a spec. */
    decalSamplingState(): { readonly anisotropy: number; readonly pictures: number } {
        return { anisotropy: this.decalSampling.anisotropy, pictures: this.decalSampling.size };
    }

    /** The blobs' one mesh: not a surface, so GTAO's normal pass must not see it. */
    shadowMesh(): THREE.InstancedMesh {
        return this.shadows.mesh;
    }

    /** Every blob laid now, for a spec and the probe. */
    blobs(): NonNullable<ReturnType<ContactShadows['blobAt']>>[] {
        return Array.from({ length: this.shadows.count }, (_, i) => this.shadows.blobAt(i)!);
    }

    /** The cut-out cards still standing: the card pieces, the pickups and the sign. */
    cardMeshes(): readonly THREE.Mesh[] {
        return this.cards;
    }

    /** The yard pieces' placeholder meshes still standing, in the save's order. */
    pieceMeshes(): readonly THREE.Mesh[] {
        return this.pieces;
    }

    /** The models standing in their placeholders' places. */
    modelObjects(): readonly THREE.Object3D[] {
        return [...this.models];
    }

    /** What the authored house shows now, or null without one. */
    houseLook(): Home3dHouseLook | null {
        return this.facade?.look() ?? null;
    }

    /**
     * Resolves once every slot asked so far (the house, the yard's pieces,
     * the pickups stood) has its answer from the model library: its model
     * standing, or its placeholder back in the group. Never rejects. The
     * view holds the door's curtain on it, within its own time limit.
     */
    async settled(): Promise<void> {
        while (!this.disposed && this.asking.size > 0) await Promise.all([...this.asking]);
        // Then the picture of a house no model came for.
        if (!this.disposed) await this.houseSettled();
    }

    /**
     * Resolves once the house's first ask has its answer: its model
     * standing, or its placeholder back in the group (`houseHeld` false
     * either way). Never rejects. The view holds the door's curtain on it
     * with no time limit of its own (the library bounds each ask), because
     * a camp whose curtain lifts with the house still held shows no house at
     * all, and then the house pops in (owner: no pop-in at arrival).
     */
    houseSettled(): Promise<void> {
        return this.houseAsk.then(() => undefined, () => undefined);
    }

    /**
     * Every object the props stand or may stand: the group's, and each
     * placeholder held out of it while its model is asked for, so a rule
     * the scene applies to its meshes (they cast and take shadow) reaches
     * a placeholder that comes back.
     */
    traverseAll(visit: (object: THREE.Object3D) => void): void {
        this.group.traverse(visit);
        for (const placeholder of this.held) placeholder.traverse(visit);
        // A rebuild's fire, out of the group until it lands.
        for (const { fire } of this.pending.values()) fire?.group.traverse(visit);
    }

    /** Is the house's placeholder waiting out of the scene for its model? */
    houseHeld(): boolean {
        return this.house !== null && !this.models.has(this.house) && this.house.parent === null && !this.disposed;
    }

    counts(): Camp3dPropsCounts {
        let modelMeshes = 0;
        const drawn = [...this.models].filter(model => this.inGroup(model));
        for (const model of drawn) {
            model.traverse(child => {
                if ((child as THREE.Mesh).isMesh) modelMeshes += 1;
            });
        }
        const pieceModels = [...this.models].filter(model => model.userData['yardPiece'] === true).length;
        // A rebuild waiting on its model is not drawn yet, nor ever a picture that is never drawn.
        const pieces = this.pieces.filter(mesh => !this.isPending(mesh) && mesh.userData['pictureless'] !== true);
        return {
            pieces: pieces.length + pieceModels,
            shadows: this.shadows.count,
            house: this.house !== null,
            sign: this.signMesh !== null,
            signLit: !!this.signMesh && !isUnlit(this.signMesh),
            unlitPieces: pieces.filter(isUnlit).length,
            houseHeld: this.houseHeld(),
            pickups: this.pickups.size,
            models: drawn.length,
            modelMeshes,
            fires: this.fires.length,
        };
    }

    /** Is `object` under the props' group (a model held out of it is not drawn)? */
    private inGroup(object: THREE.Object3D): boolean {
        for (let parent = object.parent; parent; parent = parent.parent) if (parent === this.group) return true;
        return false;
    }

    /**
     * Takes the props out of the scene and frees every geometry and
     * material it made; the textures are the source's and the models the
     * library's, so a model is only taken out.
     */
    /**
     * What a ray from the lens hits first among the props, for the walk's
     * click (owner 2026-11-21): the house (its door), the road sign or a
     * slot's sign (its foot), a ground pickup (where it lies) or a yard
     * piece (by instance id, with the point hit), each in plot px. Anything
     * else standing (the camp's own campfire) is the point hit. A card is
     * hit only where its picture is drawn (`home3dOpaqueAt`, for a cut
     * material), so the gap round a sign's post is the ground behind. Null
     * when the ray hits nothing here.
     */
    walkHit(raycaster: THREE.Raycaster): PlotTap | null {
        if (this.disposed) return null;
        this.group.updateWorldMatrix(true, true);
        for (const hit of raycaster.intersectObject(this.group, true)) {
            if (!this.drawnHit(hit)) continue;
            return this.walkTapOf(hit);
        }
        return null;
    }

    /** A hit on something drawn: no blob, no outline, nothing hidden, and a cut card's picture where it landed. */
    private drawnHit(hit: THREE.Intersection): boolean {
        for (let node: THREE.Object3D | null = hit.object; node && node !== this.group; node = node.parent) {
            if (!node.visible || node === this.shadows.group) return false;
        }
        if (isOutlineMesh(hit.object)) return false;
        const material = (hit.object as THREE.Mesh).material;
        const cut = !!material && !Array.isArray(material) && material.alphaTest > 0;
        return !cut || home3dOpaqueAt(hit);
    }

    /** What a drawn hit means to the walk: the walk-up it belongs to, the yard piece, or the bare point. */
    private walkTapOf(hit: THREE.Intersection): PlotTap {
        const worldPerPx = this.field.worldPerPx;
        const plot = (at: THREE.Vector3Like): PlotPoint => ({ x: at.x / worldPerPx, y: at.z / worldPerPx });
        for (let node: THREE.Object3D | null = hit.object; node && node !== this.group; node = node.parent) {
            if (node === this.house && this.houseDoor) return { point: this.houseDoor, piece: null };
            if ((node === this.signStanding || node === this.signMesh) && this.signPoint) return { point: this.signPoint, piece: null };
            for (const pickup of this.pickups.values()) {
                if (node === pickup.object) return { point: plot(pickup.feet), piece: null };
            }
            const id: unknown = node.userData['instanceId'];
            if (typeof id === 'string' && !this.dressingIds.has(id) && this.stands.has(id)) return { point: plot(hit.point), piece: id };
        }
        return { point: plot(hit.point), piece: null };
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        for (const model of this.models) model.removeFromParent();
        this.models.clear();
        this.slots.clear();
        // A placeholder held out of the group is the props' own to free too.
        for (const placeholder of this.held) disposeObject(placeholder);
        this.held.clear();
        this.shadows.dispose();
        for (const material of this.petals.values()) material.dispose();
        this.petals.clear();
        this.flowerSway.clear();
        this.strips.dispose();
        this.decalSampling.dispose();
        this.pieceKinds.clear();
        this.rocking.clear();
        this.modelRest.clear();
        for (const fire of this.allFires()) fire.dispose();
        this.fires.length = 0;
        this.flames?.dispose();
        this.chimney?.dispose();
        this.fireVfx.dispose();
        this.stands.clear();
        this.pending.clear();
        // A faded model's material copies are the props' own too.
        for (const copies of this.modelCopies.values()) for (const material of copies) material.dispose();
        this.modelCopies.clear();
        for (const mask of this.houseMasks.splice(0)) freeMask(mask);
        this.signStanding = null;
        this.fadedHouse = null;
        this.standingCache = null;
        disposeObject(this.group);
        this.cards.length = 0;
        this.pieces.length = 0;
        this.pickups.clear();
    }

    /**
     * Ask the source again for every model that stands (the video tier
     * changed, `Camp3dScene.setGraphics`). Each stays until its replacement
     * lands, and stays for good if the source hands it back (no file at the
     * new tier). Resolves once every ask has settled, so the caller can free
     * what nothing stands as any more.
     */
    reloadModels(): Promise<void> {
        if (this.disposed) return Promise.resolve();
        const asks = [...this.slots].map(([standing, slot]) =>
            this.swapIn(slot.ids, standing, slot.place, () => this.models.has(standing) && slot.wanted(), false, slot.into));
        return Promise.all(asks).then(() => undefined);
    }

    /**
     * Ask the library for a slot's model, or for each of a list's in turn
     * until one comes (a themed house, then the house it stands in for). A
     * model that comes back takes the placeholder's place in the group,
     * placed by `place`, and the placeholder is freed. `wanted` says the
     * placeholder still stands (a pickup taken while its model loaded).
     *
     * `hold` (a slot's first ask): the placeholder waits out of the group
     * until the answer, so the 2D-art stand-in is never seen before the
     * model replaces it; it goes back only when no model comes. Without it
     * (a reload) what stands keeps standing until its replacement lands.
     *
     * `into`: what the model stands in, the group itself unless the slot has
     * a holder of its own.
     */
    private swapIn(
        slot: string | readonly string[],
        placeholder: THREE.Object3D,
        place: ModelPlacer,
        wanted: () => boolean = () => true,
        hold = false,
        into: THREE.Object3D = this.group,
    ): Promise<void> {
        const models = this.options.models;
        if (!models) return Promise.resolve();
        const ids = typeof slot === 'string' ? [slot] : slot;
        const parent = hold ? placeholder.parent : null;
        if (parent) {
            parent.remove(placeholder);
            this.held.add(placeholder);
        }
        const standBack = () => {
            this.held.delete(placeholder);
            if (parent && !this.disposed && wanted() && !placeholder.parent) {
                parent.add(placeholder);
                // What stands again stands on its blob (`footprints`).
                this.layBlobs();
            }
        };
        const asked = this.loadFirst(models, ids, placeholder).then(
            ({ id, model: loaded }) => {
                if (this.disposed || !wanted()) return;
                if (loaded === placeholder) {
                    standBack();
                    return;
                }
                // A reload that resolved to the file already standing (an untiered row) changes nothing.
                const file: unknown = loaded.userData[MODEL_FILE];
                if (file !== undefined && file === placeholder.userData[MODEL_FILE]) {
                    standBack();
                    return;
                }
                const yardPiece = this.pieces.includes(placeholder as THREE.Mesh) || placeholder.userData['yardPiece'] === true;
                // The library's own key (the file it is a clone of) survives the placeholder's.
                const userData = { ...placeholder.userData, [MODEL_FILE]: file, model: id, yardPiece };
                loaded.userData = userData;
                loaded.name = `camp-3d-model:${id}`;
                loaded.traverse(child => {
                    if (!(child as THREE.Mesh).isMesh) return;
                    child.castShadow = true;
                    child.receiveShadow = true;
                });
                // What stands: the model, or the holder its place stood it in (a `fitted` row's).
                const model = place(loaded) ?? loaded;
                if (model !== loaded) {
                    // The holder keeps what its stand recorded on it (its base, `home3dModelBlob`).
                    model.userData = { ...model.userData, ...userData };
                    model.name = loaded.name;
                }
                into.add(model);
                this.models.add(model);
                this.slots.set(model, { ids, place, wanted, into });
                this.held.delete(placeholder);
                // The model is the piece now; its picture goes, and no look ever brings it back.
                this.takeDown(placeholder);
                this.standingCache = null;
                if (yardPiece) this.seatSurfaceModels();
                // Its blob moves under the model, whatever it stands for (`footprints`).
                this.layBlobs();
                const instanceId: unknown = model.userData['instanceId'];
                // A piece faded as its model comes fades its model.
                if (yardPiece && typeof instanceId === 'string' && this.fadedPieces.has(instanceId)) this.showPiece(instanceId);
            },
            standBack,
        );
        if (!hold) return asked;
        this.asking.add(asked);
        return asked.finally(() => this.asking.delete(asked));
    }

    /**
     * The first of `ids` whose model comes, or the placeholder once each has
     * answered with it. A failed download is a miss like any other, so the
     * next slot is asked; with one slot it rejects as the source did.
     */
    private async loadFirst(
        models: Camp3dModelSource, ids: readonly string[], placeholder: THREE.Object3D,
    ): Promise<{ readonly id: string; readonly model: THREE.Object3D }> {
        for (const [index, id] of ids.entries()) {
            const last = index === ids.length - 1;
            const model = last ? await models.load(id, placeholder) : await models.load(id, placeholder).catch(() => placeholder);
            if (model !== placeholder || last || this.disposed) return { id, model };
        }
        return { id: ids[0], model: placeholder };
    }

    /** Take a placeholder or a model out: a placeholder is freed, a model only taken out. */
    private takeDown(object: THREE.Object3D): void {
        if (this.models.delete(object)) {
            this.slots.delete(object);
            this.standingCache = null;
            for (const material of this.modelCopies.get(object) ?? []) material.dispose();
            this.modelCopies.delete(object);
            this.modelRest.delete(object);
            this.flowerSway.remove(object);
            object.removeFromParent();
            return;
        }
        const card = this.cards.indexOf(object as THREE.Mesh);
        if (card >= 0) this.cards.splice(card, 1);
        const piece = this.pieces.indexOf(object as THREE.Mesh);
        if (piece >= 0) this.pieces.splice(piece, 1);
        disposeObject(object);
    }

    /**
     * One piece's see-through now (`Home3dRoom.showModel`'s rule): what of
     * it is drawn — its model, else its picture — at
     * `HOME_3D.seeThrough.opacity` while faded, else as the walk draws it.
     * A model fades in place, in its own copies of the library's materials;
     * it is never hidden for its picture.
     */
    private showPiece(instanceId: string): void {
        const faded = this.fadedPieces.has(instanceId);
        for (const model of this.models) {
            if (model.userData['yardPiece'] !== true || model.userData['instanceId'] !== instanceId) continue;
            this.fadeModel(model, faded);
        }
        for (const mesh of this.pieces) if (mesh.userData['instanceId'] === instanceId) fadePicture(mesh, faded);
    }

    /**
     * A model (or the house's facade) drawn see-through, or back as the
     * walk draws it, in materials it may change: a model's own copies,
     * made the first time it fades. An outline's ring is left alone.
     */
    private fadeModel(object: THREE.Object3D, faded: boolean): void {
        if (faded && this.models.has(object) && !this.modelCopies.has(object)) {
            const copies: THREE.Material[] = [];
            object.traverse(node => {
                const mesh = node as THREE.Mesh;
                if (!mesh.isMesh || isOutlineMesh(mesh)) return;
                const copy = (material: THREE.Material) => {
                    const own = material.clone();
                    copies.push(own);
                    return own;
                };
                mesh.material = Array.isArray(mesh.material) ? mesh.material.map(copy) : copy(mesh.material);
            });
            this.modelCopies.set(object, copies);
        }
        object.traverse(node => {
            if (isOutlineMesh(node)) return;
            for (const material of [(node as THREE.Mesh).material ?? []].flat()) seeThroughMaterial(material, faded);
        });
    }

    /**
     * A pickup's placeholder, the 2D plot's own picture of it: its
     * material's `item/` sprite on a standing card at its own size, feet on
     * the node, hidden until the picture is in. Without one, or if it never
     * comes, the 2D stand-in's brown dot.
     */
    private pickupCard(pickup: WalkPickupFrame): THREE.Mesh {
        const feet = this.field.toWorld(pickup.x, pickup.y);
        const standIn = CAMP_3D.view.pickupStandIn;
        // Lit like the sign: a card on the ground at night is as dark as the ground round it.
        const material = new THREE.MeshLambertMaterial({ color: standIn.colour, alphaTest: PIECE_ALPHA_TEST, side: THREE.DoubleSide });
        const geometry = new THREE.PlaneGeometry(1, 1);
        geometry.translate(0, 0.5, 0);
        const mesh = new THREE.Mesh(geometry, material);
        this.faceCard(mesh);
        mesh.name = `camp-3d-pickup:${pickup.id}`;
        mesh.userData['pickup'] = pickup.id;
        mesh.userData['itemId'] = pickup.itemId;
        mesh.position.set(feet.x, feet.y, feet.z);
        mesh.scale.setScalar(standIn.px * HOME_3D_WORLD_PER_PX);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const texture = getItemDef(pickup.itemId)?.texture;
        if (!texture) return mesh;
        mesh.visible = false;
        void this.textures.load({ kind: 'image', image: `item/${texture}.png`, region: null }).then(
            map => {
                if (this.disposed) return;
                const image = map.image as { width?: number; height?: number } | null;
                material.map = map;
                material.color.set(0xffffff);
                material.needsUpdate = true;
                if (image?.width && image.height) {
                    mesh.scale.set(image.width * HOME_3D_WORLD_PER_PX, image.height * HOME_3D_WORLD_PER_PX, 1);
                    // The blob follows the picture's own width.
                    const blob = mesh.userData['blob'] as Camp3dPickup | undefined;
                    if (blob) {
                        blob.cardWidth = mesh.scale.x;
                        this.layBlobs();
                    }
                }
                mesh.visible = true;
            },
            () => {
                mesh.visible = true;
            },
        );
        return mesh;
    }

    /**
     * A flower's look over its strip: the tint, and a wilt or a seed drawn
     * see-through by its alpha, with the cut scaled to match (the room's
     * see-through rule), so a faint flower is not cut away whole.
     */
    private dressFlower(mesh: THREE.Mesh, look: FlowerLook): void {
        const material = mesh.material as THREE.MeshLambertMaterial;
        material.color.set(look.tint);
        if (look.alpha < 1) {
            material.transparent = true;
            material.opacity = look.alpha;
            material.alphaTest = PIECE_ALPHA_TEST * look.alpha;
            material.depthWrite = false;
        }
        mesh.userData['flower'] = look.stage;
    }

    /**
     * A structure without an authored pair: its sheet's first frame on one
     * lit plane, hidden until the picture is in and absent if it never
     * comes — the yard pane's fallback house.
     */
    private plainHouse(at: { x: number; z: number; w: number; h: number }, art: ReturnType<typeof home3dFurnitureArt>): THREE.Mesh | null {
        if (!art) return null;
        const material = new THREE.MeshLambertMaterial({ color: 0xffffff, alphaTest: PIECE_ALPHA_TEST, side: THREE.DoubleSide });
        const geometry = new THREE.PlaneGeometry(at.w, at.h);
        geometry.translate(0, at.h / 2, 0);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(at.x, 0, at.z);
        mesh.visible = false;
        void this.textures.load(art).then(
            texture => {
                if (this.disposed) return;
                material.map = texture;
                material.needsUpdate = true;
                mesh.visible = true;
            },
            () => undefined,
        );
        return mesh;
    }
}

function isCardKind(kind: unknown): boolean {
    return kind === 'card' || kind === 'turnaround';
}

/** A piece the editor picks before the ground and fades out of the cursor's way: the room's standing kinds. */
function isStandingKind(kind: unknown): boolean {
    return isCardKind(kind) || kind === 'box';
}

/** Is `object` drawn under `root` (every parent up to it present and visible)? The editor's test too. */
export function inScene(object: THREE.Object3D, root: THREE.Object3D): boolean {
    for (let parent = object.parent; parent; parent = parent.parent) {
        if (parent === root) return true;
        if (!parent.visible) return false;
    }
    return false;
}

/** What a material was as the walk drew it, before the editor's look: kept on it while a look holds. */
interface WalkLook {
    readonly opacity: number;
    readonly alphaTest: number;
    readonly transparent: boolean;
    readonly depthWrite: boolean;
    readonly alphaToCoverage: boolean;
    readonly uOpacity: number | null;
}

const WALK_LOOK = 'camp3dWalkLook';

function walkLookOf(material: THREE.Material): WalkLook {
    const kept = material.userData[WALK_LOOK] as WalkLook | undefined;
    if (kept) return kept;
    const uniform = (material as THREE.ShaderMaterial).uniforms?.['uOpacity'];
    const look: WalkLook = {
        opacity: material.opacity,
        alphaTest: material.alphaTest,
        transparent: material.transparent,
        depthWrite: material.depthWrite,
        alphaToCoverage: material.alphaToCoverage,
        uOpacity: typeof uniform?.value === 'number' ? uniform.value : null,
    };
    material.userData[WALK_LOOK] = look;
    return look;
}

/**
 * See-through (`HOME_3D.seeThrough.opacity`) or as the walk drew it. The cut
 * scales with the opacity (`alphaTest` is compared with the texel's alpha
 * TIMES the opacity), or a faded piece would be cut away whole: the room's
 * `fadePiece`. Alpha to coverage is off while faded, since a blended piece
 * is not cut by coverage.
 */
function seeThroughMaterial(material: THREE.Material, faded: boolean, release = !faded): void {
    const walk = walkLookOf(material);
    const share = faded ? HOME_3D.seeThrough.opacity : 1;
    material.opacity = walk.opacity * share;
    material.alphaTest = walk.alphaTest * share;
    material.transparent = walk.transparent || faded;
    material.depthWrite = walk.depthWrite && !faded;
    material.alphaToCoverage = walk.alphaToCoverage && !faded;
    const uniform = (material as THREE.ShaderMaterial).uniforms?.['uOpacity'];
    if (uniform && walk.uOpacity !== null) uniform.value = walk.uOpacity * share;
    material.needsUpdate = true;
    if (release) delete material.userData[WALK_LOOK];
}

/** The house's draw order while it is see-through: its masks, then itself, after all the rest it may stand before. */
const MASK_ORDER = 20;

/**
 * Only a see-through house's nearest faces may show: its walls, beams and
 * roof one behind the other added up to a solid house again. Each mesh gets
 * a twin that writes depth and no color, drawn just before it.
 */
function nearestFaceMasks(house: THREE.Object3D): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    house.traverse(node => {
        if ((node as THREE.Mesh).isMesh && !isOutlineMesh(node)) meshes.push(node as THREE.Mesh);
    });
    return meshes.map(mesh => {
        const only = (material: THREE.Material) => {
            const mask = material.clone();
            mask.colorWrite = false;
            mask.depthWrite = true;
            return mask;
        };
        const mask = new THREE.Mesh(mesh.geometry, Array.isArray(mesh.material) ? mesh.material.map(only) : only(mesh.material));
        mask.raycast = () => {};
        mask.renderOrder = MASK_ORDER;
        mesh.userData['walkOrder'] = mesh.renderOrder;
        mesh.renderOrder = MASK_ORDER + 1;
        mesh.add(mask);
        return mask;
    });
}

function freeMask(mask: THREE.Mesh): void {
    const mesh = mask.parent!;
    mesh.renderOrder = mesh.userData['walkOrder'] as number;
    delete mesh.userData['walkOrder'];
    mask.removeFromParent();
    for (const material of [mask.material].flat()) material.dispose();
}

/** A yard piece's picture faded or not, over its walk look. */
function fadePicture(mesh: THREE.Mesh, faded: boolean): void {
    for (const material of [mesh.material].flat()) seeThroughMaterial(material, faded);
}
