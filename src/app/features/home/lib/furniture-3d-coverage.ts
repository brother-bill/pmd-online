import { FURNITURE_REGISTRY, type FurnitureDef } from '../../../shared/config/furniture-registry';
import { cropOf } from '../../../shared/config/crops.config';
import { flatFurniture3d, flatModelAsk, flatPanelDepth, flatPictureHeld, type FlatPanelDepth } from '../../../shared/config/flat-furniture-3d.config';
import { flowerSpeciesOf, FLOWER_STAGE_LADDER, type FlowerStage } from '../../../shared/config/flower-genetics';
import {
    FLOWER_MODEL_STAGES,
    MODEL_REGISTRY,
    ROOM_MODEL_FURNITURE,
    roomModelId,
    type ModelRow,
} from '../../../shared/config/model-registry';
import { flowerLook } from '../../../shared/lib/garden/garden';
import { furniture3dKind, type Furniture3dKind } from '../../../shared/lib/home-layout/furniture-3d-kind';
import { EXTERIOR_ID, validatePlacement, type PlacedItem, type PlacementReason } from '../../../shared/lib/home-layout/placement';
import { camp3dPieceModelId } from './camp-model-ids';

/**
 * How every furniture row draws in 3D, in a room and in a yard — a PURE
 * list, so the operator making `models/<furnitureId>.glb` files reads what
 * still lacks one instead of guessing (the Dev tools hub's "Furniture in
 * 3D" panel shows it).
 *
 * Nothing here is a rule of its own. Each answer is the views' own
 * function's:
 *  - the picture a piece draws while it has no model is `furniture3dKind`
 *    (doc 58 §2.4);
 *  - a room piece stands as a model when it is on the object or surface layer and
 *    `roomModelId` finds it a slot, as `home3dModelSpots` asks; the slot is
 *    the row's own room slot (`ROOM_MODEL_FURNITURE`) or its yard slot;
 *  - a floor or rug row with something standing in its art stands as the
 *    slot `flatModelAsk` names, in a room and a yard alike, and its picture
 *    never draws (`flatPictureHeld`, `pictureless`), nor a hidden row's;
 *  - in a room, a wall row is a panel of its depth class (`flatPanelDepth`)
 *    or, with something standing out of its art, the slot `flatModelAsk`
 *    names, hung on the face, its picture never drawn (#4720);
 *  - a yard piece's slot is `camp3dPieceModelId`, which is
 *    `hasYardModel` / `yardModelId` for a standing piece, `roomModelId`
 *    for a surface piece on a yard table, `flatModelAsk` for a flat row, and
 *    `flowerModelId` / `cropModelId` for a bed at each stage it can show
 *    (`flowerLook` and `asCrop` read the stage off a placed bed's state,
 *    exactly as `camp3dYardPieces` does);
 *  - whether a row goes in a room or a yard at all is `validatePlacement`'s
 *    refusal (`outdoors-only`, `indoors-only`, `yard-only`).
 *
 * A slot draws its model only when its `MODEL_REGISTRY` row is `shipped`
 * (`PmdModelLibrary.load`); a placeholder row draws the picture meanwhile.
 * `furniture-3d-coverage.spec.ts` holds the result to `home3dModelSpots`
 * and `camp3dYardPieces` on a sample room and yard.
 */

/** A picture the 3D view cuts from a row's 2D art: the one it draws with no model. */
export type Furniture3dPicture = Furniture3dKind;

/** One stage of a flower or crop bed: its slot and whether that slot has shipped. */
export interface Furniture3dStageSlot {
    readonly stage: FlowerStage;
    readonly modelId: string;
    readonly shipped: boolean;
}

/** How a row draws in one place. */
export type Furniture3dDraw =
    /** A shipped slot: the model, the picture only while it loads or on a miss. */
    | {
        readonly kind: 'model';
        readonly modelId: string;
        readonly tiered: boolean;
        /** A room piece's slot: its own (`ROOM_MODEL_FURNITURE`) or its yard slot. Absent in a yard. */
        readonly slot?: 'room' | 'yard';
        readonly meanwhile: Furniture3dPicture;
        /** A flat row's model (`flatPictureHeld`): `meanwhile` is the picture it is cut from, never drawn; nothing stands until the model does. */
        readonly pictureless?: true;
    }
    /** A placeholder slot: no file yet, the picture draws meanwhile (nothing, when `pictureless`). */
    | {
        readonly kind: 'model-pending';
        readonly modelId: string;
        readonly slot?: 'room' | 'yard';
        readonly meanwhile: Furniture3dPicture;
        readonly pictureless?: true;
    }
    /** A flower or crop bed: one slot a stage, `shipped` of `total` up. */
    | {
        readonly kind: 'garden';
        readonly bed: 'flower' | 'crop';
        readonly stages: readonly Furniture3dStageSlot[];
        readonly shipped: number;
        readonly total: number;
        readonly meanwhile: Furniture3dPicture;
    }
    /**
     * The picture, for good. `slotless` when the view WOULD stand a model
     * here had the row a slot (an object-layer or surface piece: a slot is
     * the one thing missing); false for a decal, which never stands as one.
     */
    | {
        readonly kind: Furniture3dPicture;
        readonly slotless: boolean;
        /** A row hidden in 3D (`flatFurniture3d`'s `hidden`): the picture it is cut from is never drawn. */
        readonly pictureless?: true;
        /** A wall panel in a room (`flatPanelDepth`): its picture stands this proud of the wall, edges and all. */
        readonly panel?: FlatPanelDepth;
    }
    /** The row is never placed here. */
    | { readonly kind: 'not-placed' };

export type Furniture3dDrawKind = Furniture3dDraw['kind'];

export interface Furniture3dCoverageRow {
    readonly id: string;
    /** The English label (`FurnitureDef.label`). */
    readonly label: string;
    readonly nameKey: string;
    readonly room: Furniture3dDraw;
    readonly yard: Furniture3dDraw;
    /** Gives light at dusk and night (`FurnitureDef.emissive`). */
    readonly emissive: boolean;
}

/** What the coverage reads from the model registry; a spec can hand in its own. */
export type Furniture3dModelLookup = Readonly<Record<string, ModelRow>>;

/** The refusals that mean "never in this place", decided before anything about the room's shape. */
const NOT_HERE: ReadonlySet<PlacementReason> = new Set<PlacementReason>(['outdoors-only', 'indoors-only', 'yard-only']);

/** A garden day for the stand-in bed's state: any well-formed key will do, the stage is what is read. */
const SAMPLE_DAY = '2026-01-01';

/** A seed genotype every flower accepts: the colour does not change the slot. */
const SAMPLE_GENES = '111';

/** A placement of `def` with no pose of note, as the views and the placement rule read one. */
function sampleItem(def: FurnitureDef, state?: PlacedItem['state']): PlacedItem {
    return { instanceId: `${def.id}-coverage`, furnitureId: def.id, x: 0, y: 0, rot: 0, layer: def.layer, ...(state ? { state } : {}) };
}

/** Does the placement rule ever let `def` into a room (`exterior` false) or the yard? */
function placeableIn(def: FurnitureDef, exterior: boolean): boolean {
    const result = validatePlacement(
        { room: { id: exterior ? EXTERIOR_ID : 'coverage-room', w: 32, h: 32, placed: [] }, tier: Number.MAX_SAFE_INTEGER, placedInBucket: 0 },
        sampleItem(def),
    );
    return result.ok || !NOT_HERE.has(result.reason);
}

/** A slot as it draws: shipped, a placeholder, or (no row) the picture; `pictureless` for a flat row's, whose picture never draws. */
function slotDraw(
    modelId: string, meanwhile: Furniture3dPicture, models: Furniture3dModelLookup, slot?: 'room' | 'yard', pictureless = false,
): Furniture3dDraw {
    const row = Object.prototype.hasOwnProperty.call(models, modelId) ? models[modelId] : undefined;
    const held = pictureless ? { pictureless: true as const } : {};
    if (!row) return { kind: meanwhile, slotless: true, ...held };
    const where = slot ? { slot } : {};
    return row.status === 'shipped'
        ? { kind: 'model', modelId, tiered: row.tiered === true, ...where, meanwhile, ...held }
        : { kind: 'model-pending', modelId, ...where, meanwhile, ...held };
}

/** A flat row's slot (`flatModelAsk`, read off `models`) as it draws, or its picture, never drawn for a hidden row; null for a row the flat table does not stand. */
function flatDraw(def: FurnitureDef, picture: Furniture3dPicture, models: Furniture3dModelLookup, slot?: 'room'): Furniture3dDraw | null {
    if (!flatPictureHeld(def)) return null;
    const modelId = flatModelAsk(def, models);
    if (modelId) return slotDraw(modelId, picture, models, slot, true);
    // A hidden row (`flatFurniture3d`'s `hidden`): nothing draws, and no slot is wanted.
    return flatFurniture3d(def.id)?.kind === 'hidden' ? { kind: picture, slotless: false, pictureless: true } : null;
}

/** In a room: `home3dModelSpots`'s test, an object-layer or surface piece with a `roomModelId`, or a flat row that stands; a wall panel is its picture with depth. */
function roomDraw(def: FurnitureDef, models: Furniture3dModelLookup): Furniture3dDraw {
    if (!placeableIn(def, false)) return { kind: 'not-placed' };
    const picture = furniture3dKind(def);
    const flat = flatDraw(def, picture, models, 'room');
    if (flat) return flat;
    const depth = flatPanelDepth(def);
    if (depth) return { kind: picture, slotless: false, panel: depth };
    const standing = def.layer === 'object' || def.layer === 'surface';
    const modelId = standing ? roomModelId(def.id) : null;
    if (!modelId) return { kind: picture, slotless: standing };
    return slotDraw(modelId, picture, models, ROOM_MODEL_FURNITURE.includes(def.id) ? 'room' : 'yard');
}

/** In the yard: `camp3dPieceModelId`, for a bed once a stage. */
function yardDraw(def: FurnitureDef, models: Furniture3dModelLookup): Furniture3dDraw {
    if (!placeableIn(def, true)) return { kind: 'not-placed' };
    const picture = furniture3dKind(def);
    const bed = flowerSpeciesOf(def.id) ? 'flower' : cropOf(def.id) ? 'crop' : null;
    if (bed) {
        const ladder = bed === 'flower' ? FLOWER_MODEL_STAGES : FLOWER_STAGE_LADDER;
        const stages: Furniture3dStageSlot[] = [];
        for (const stage of ladder) {
            const item = sampleItem(def, { genes: SAMPLE_GENES, stage, birthDay: SAMPLE_DAY });
            const modelId = camp3dPieceModelId(item, flowerLook(item));
            if (modelId) stages.push({ stage, modelId, shipped: models[modelId]?.status === 'shipped' });
        }
        if (stages.length) {
            const shipped = stages.filter(stage => stage.shipped).length;
            return { kind: 'garden', bed, stages, shipped, total: stages.length, meanwhile: picture };
        }
        return { kind: picture, slotless: true };
    }
    const flat = flatDraw(def, picture, models);
    if (flat) return flat;
    const modelId = camp3dPieceModelId(sampleItem(def), null);
    // A surface piece on a yard table stands as a model as in a room: with no slot, a slot is what it lacks.
    return modelId ? slotDraw(modelId, picture, models) : { kind: picture, slotless: def.layer === 'surface' };
}

/**
 * Every row of `rows` (the furniture registry's, in its order) and how it
 * draws in a room and in a yard. `models` is the model registry.
 */
export function furniture3dCoverage(
    rows: readonly FurnitureDef[] = Object.values(FURNITURE_REGISTRY),
    models: Furniture3dModelLookup = MODEL_REGISTRY,
): Furniture3dCoverageRow[] {
    return rows.map(def => ({
        id: def.id,
        label: def.label,
        nameKey: def.nameKey,
        room: roomDraw(def, models),
        yard: yardDraw(def, models),
        emissive: def.emissive !== undefined,
    }));
}

/** Does this draw still want a model: a placeholder slot, a bed stage not shipped, or a standing piece with no slot? */
export function needsModel(draw: Furniture3dDraw): boolean {
    switch (draw.kind) {
        case 'model':
        case 'not-placed':
            return false;
        case 'model-pending':
            return true;
        case 'garden':
            return draw.shipped < draw.total;
        default:
            return draw.slotless;
    }
}

/** Does this draw stand as a model (every stage of it, for a bed)? */
export function standsAsModel(draw: Furniture3dDraw): boolean {
    return draw.kind === 'model' || (draw.kind === 'garden' && draw.shipped === draw.total);
}

/** Is a model still missing for this row, in a room or a yard it may go in? */
export function missingModel(row: Furniture3dCoverageRow): boolean {
    return needsModel(row.room) || needsModel(row.yard);
}

/** Is there a slot waiting for its file (a placeholder, or a bed stage not shipped)? */
export function awaitingFile(row: Furniture3dCoverageRow): boolean {
    const waits = (draw: Furniture3dDraw): boolean =>
        draw.kind === 'model-pending' || (draw.kind === 'garden' && draw.shipped < draw.total);
    return waits(row.room) || waits(row.yard);
}

/** The counts the panel's line reads. */
export interface Furniture3dCoverageCounts {
    readonly rows: number;
    /** Rows still missing a model somewhere they go. */
    readonly missing: number;
    /** Of those, rows with a slot waiting for its file (`models/<id>.glb`). */
    readonly awaitingFile: number;
    /** Rows that stand as a model everywhere a model would stand. */
    readonly modeled: number;
    /** Rows that draw flat everywhere (decals): no model wanted. */
    readonly flat: number;
    readonly emissive: number;
}

export function furniture3dCoverageCounts(rows: readonly Furniture3dCoverageRow[]): Furniture3dCoverageCounts {
    const missing = rows.filter(missingModel);
    const modeled = rows.filter(row => !missingModel(row) && (standsAsModel(row.room) || standsAsModel(row.yard)));
    return {
        rows: rows.length,
        missing: missing.length,
        awaitingFile: missing.filter(awaitingFile).length,
        modeled: modeled.length,
        flat: rows.length - missing.length - modeled.length,
        emissive: rows.filter(row => row.emissive).length,
    };
}
