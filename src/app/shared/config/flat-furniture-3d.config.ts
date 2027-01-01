import type { FurnitureDef } from './furniture-registry';
import { MODEL_REGISTRY, type ModelRow } from './model-registry';

/**
 * How each flat furniture row draws in 3D (#4720): one explicit entry per
 * floor, rug and wall row of `FURNITURE_REGISTRY`, bar the flower and crop
 * beds, which have their stage's slot already (`flowerModelId`,
 * `cropModelId`). The room and the yard read it for a floor or rug row
 * (`flatModelAsk`, `flatPictureHeld`): such a row stands its model, or
 * nothing, and never its picture of a standing thing. Wall rows are not
 * read here yet.
 *
 * - `flat`: truly flat (a tile, a rug, a mat). The piece draws as its lit
 *   picture, flat on the ground. `slanted`: the art is the 2D view's slant
 *   of it (a round rug drawn as an ellipse), so 3D stretches the picture to
 *   its footprint's depth.
 * - `model`: something stands in the art (a basket on the blanket, flowers
 *   in the bed, a bag on its hook). `modelId` is its slot in
 *   `MODEL_REGISTRY`; `meanwhile` names a SHIPPED slot that stands until
 *   `modelId` ships.
 * - `panel`: a wall piece drawn as its picture on a panel against the wall.
 *   `depth` is how far it stands proud of it: `thin` (paper or cloth hung
 *   flat), `framed` (a picture, glass or face set in a frame), `relief` (a
 *   shaped object whose outline has depth: a wreath, a ring, a rack).
 * - `hidden`: nothing draws in 3D, for the `reason` given.
 *
 * Deliberately free of three.js, and it imports nothing from a feature:
 * the room and the yard both read it. `flat-furniture-3d.config.spec.ts`
 * holds the table complete against the furniture registry.
 */
export type FlatPanelDepth = 'thin' | 'framed' | 'relief';

export type FlatFurniture3d =
    | { readonly kind: 'flat'; readonly slanted?: true }
    | { readonly kind: 'model'; readonly modelId: string; readonly meanwhile?: string }
    | { readonly kind: 'panel'; readonly depth: FlatPanelDepth }
    | { readonly kind: 'hidden'; readonly reason: string };

export type FlatFurniture3dKind = FlatFurniture3d['kind'];

const FLAT: FlatFurniture3d = { kind: 'flat' };
const FRAMED: FlatFurniture3d = { kind: 'panel', depth: 'framed' };

/** A piece with a slot of its own, named by its furniture id (art order: `docs/art/flat-pieces-3d/README.md`). */
function ownModel(id: string, meanwhile?: string): FlatFurniture3d {
    return meanwhile ? { kind: 'model', modelId: id, meanwhile } : { kind: 'model', modelId: id };
}

/** The flat rows, by furniture id. */
export const FLAT_FURNITURE_3D: Readonly<Record<string, FlatFurniture3d>> = {
    // Floor and rug: truly flat.
    tile_compass: FLAT,
    tile_rescue: FLAT,
    tile_reset: FLAT,
    tile_shop: FLAT,
    tile_switch: FLAT,
    tile_wonder: FLAT,
    rug_long: FLAT,
    // Floor and rug: something stands in the art.
    flowerbed: ownModel('flowerbed'),
    // A weed patch is the landscape's grass clump; the clover patch has its own, the clump until it ships.
    weeds: { kind: 'model', modelId: 'scenery_grass_clump' },
    weeds_clover: ownModel('weeds_clover', 'scenery_grass_clump'),
    // Wall panels: a picture, glass or face in a frame.
    painting_small: FRAMED,
    window: FRAMED,
    clock: FRAMED,
    bidoof_plaque: FRAMED,
};

/** What the helpers read from the model registry; a spec can hand in its own. */
export type FlatFurnitureModelLookup = Readonly<Record<string, ModelRow>>;

/** A flat row's entry, or null for a row the table does not hold (a standing piece, a flower or crop bed). */
export function flatFurniture3d(id: string): FlatFurniture3d | null {
    return Object.prototype.hasOwnProperty.call(FLAT_FURNITURE_3D, id) ? FLAT_FURNITURE_3D[id] : null;
}

function isShipped(id: string, models: FlatFurnitureModelLookup): boolean {
    return Object.prototype.hasOwnProperty.call(models, id) && models[id].status === 'shipped';
}

/**
 * The slot that stands for a flat row now: its own `modelId` once shipped,
 * else its `meanwhile` when that is shipped, else null. Null too for any
 * entry that is not a `model` and for a row the table does not hold.
 */
export function flatModelSlot(def: Pick<FurnitureDef, 'id'>, models: FlatFurnitureModelLookup = MODEL_REGISTRY): string | null {
    const entry = flatFurniture3d(def.id);
    if (entry?.kind !== 'model') return null;
    if (isShipped(entry.modelId, models)) return entry.modelId;
    if (entry.meanwhile !== undefined && isShipped(entry.meanwhile, models)) return entry.meanwhile;
    return null;
}

/**
 * Does this row draw nothing in 3D? A `hidden` entry, or a `model` entry
 * with no slot standing yet (`flatModelSlot` null): its picture would read
 * as a flat sticker of a thing that stands, so it waits for its model.
 */
export function hiddenIn3d(def: Pick<FurnitureDef, 'id'>, models: FlatFurnitureModelLookup = MODEL_REGISTRY): boolean {
    const entry = flatFurniture3d(def.id);
    if (!entry) return false;
    if (entry.kind === 'hidden') return true;
    return entry.kind === 'model' && flatModelSlot(def, models) === null;
}

/** The layers a flat row's model or held picture is read for: a yard has no wall, so only the room reads `wall`. */
function standsFlat(layer: FurnitureDef['layer']): boolean {
    return layer === 'floor' || layer === 'rug' || layer === 'wall';
}

/**
 * The slot a view asks the model library for, for a floor, rug or wall row
 * that stands as a model: `flatModelSlot` when one stands now, else the
 * row's own slot while it is a placeholder. The library makes no request
 * for a placeholder and hands nothing back, so nothing stands until the
 * slot ships (`hiddenIn3d`), but a view whose registry treats it as shipped
 * (a staging server, `?assets=`, or the camp's model preview) stands the
 * staged file. Null for a row that is not a floor, rug or wall `model`
 * entry. Only the room stands a wall row's (on the wall face,
 * `home3dModelSpot`); the camp asks for floor and rug rows only.
 */
export function flatModelAsk(
    def: Pick<FurnitureDef, 'id' | 'layer'>, models: FlatFurnitureModelLookup = MODEL_REGISTRY,
): string | null {
    if (!standsFlat(def.layer)) return null;
    const entry = flatFurniture3d(def.id);
    if (entry?.kind !== 'model') return null;
    return flatModelSlot(def, models) ?? entry.modelId;
}

/**
 * Is this floor, rug or wall row's picture never drawn in 3D? A `model`
 * entry (it stands as its model, or as nothing while none stands, never as
 * a flat sticker of a thing that stands, not even while the model loads)
 * and a `hidden` one. False for a truly flat row, a wall panel and any row
 * the table does not hold.
 */
export function flatPictureHeld(def: Pick<FurnitureDef, 'id' | 'layer'>): boolean {
    if (!standsFlat(def.layer)) return false;
    const kind = flatFurniture3d(def.id)?.kind;
    return kind === 'model' || kind === 'hidden';
}

/** Is this flat row's art the 2D view's slant of it, to be stretched to its footprint's depth in 3D? */
export function flatPictureSlanted(def: Pick<FurnitureDef, 'id'>): boolean {
    const entry = flatFurniture3d(def.id);
    return entry?.kind === 'flat' && entry.slanted === true;
}

/**
 * A wall row's panel depth class (`thin`, `framed`, `relief`), or null for
 * a row that is not a wall `panel` entry. The room stands the panel that far
 * proud of the wall face (`HOME_3D.wallPanel.depth`).
 */
export function flatPanelDepth(def: Pick<FurnitureDef, 'id' | 'layer'>): FlatPanelDepth | null {
    if (def.layer !== 'wall') return null;
    const entry = flatFurniture3d(def.id);
    return entry?.kind === 'panel' ? entry.depth : null;
}
