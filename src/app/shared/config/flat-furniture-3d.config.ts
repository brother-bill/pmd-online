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
/** Flat, its art foreshortened by the 2D view (checked against the art, 2026-11-23). */
const SLANTED: FlatFurniture3d = { kind: 'flat', slanted: true };
const THIN: FlatFurniture3d = { kind: 'panel', depth: 'thin' };
const FRAMED: FlatFurniture3d = { kind: 'panel', depth: 'framed' };
const RELIEF: FlatFurniture3d = { kind: 'panel', depth: 'relief' };

/** A piece with a slot of its own, named by its furniture id (art order: `docs/art/flat-pieces-3d/README.md`). */
function ownModel(id: string, meanwhile?: string): FlatFurniture3d {
    return meanwhile ? { kind: 'model', modelId: id, meanwhile } : { kind: 'model', modelId: id };
}

/** The 73 flat rows, by furniture id, grouped as the parent plan sorts them. */
export const FLAT_FURNITURE_3D: Readonly<Record<string, FlatFurniture3d>> = {
    // Floor and rug: truly flat.
    tile_compass: FLAT,
    tile_rescue: FLAT,
    tile_reset: FLAT,
    tile_shop: FLAT,
    tile_switch: FLAT,
    tile_wonder: FLAT,
    tile_signal: FLAT,
    floor_tiles: FLAT,
    // A circle drawn 32x24 with its rings as ellipses: the round rug at the 2D view's slant.
    rug_round: SLANTED,
    rug_long: FLAT,
    // A square mat drawn 16x10, its far edge narrower and its front edge's thickness showing.
    fiber_mat: SLANTED,
    carpet_gust: FLAT,
    carpet_tidepool: FLAT,
    hearth_rag_rug: FLAT,
    brook_bath_mat: FLAT,
    chart_compass_rug: FLAT,
    // Floor and rug: something stands in the art.
    picnic_blanket: ownModel('picnic_blanket'),
    flowerbed: ownModel('flowerbed'),
    fairy_ring: ownModel('fairy_ring'),
    // The three cushions with no model yet stand as a shipped set's floor cushion meanwhile (#6016):
    // the square, red, tufted one for the cushion and the yarn cushion, the round one for the Poké Ball cushion.
    cushion: ownModel('cushion', 'ember_floor_cushion'),
    pokeball_cushion: ownModel('pokeball_cushion', 'burrow_floor_cushion'),
    yarn_cushion: ownModel('yarn_cushion', 'ember_floor_cushion'),
    burrow_floor_cushion: ownModel('burrow_floor_cushion'),
    ember_floor_cushion: ownModel('ember_floor_cushion'),
    // A weed patch is the landscape's grass clump; the clover patch has its own, the clump until it ships.
    weeds: { kind: 'model', modelId: 'scenery_grass_clump' },
    weeds_clover: ownModel('weeds_clover', 'scenery_grass_clump'),
    // Floor and rug: nothing in 3D.
    carpet_blossom: {
        kind: 'hidden',
        reason: 'Its art is the Flowers_Town_2 bed\'s animation, a stand-in carpet until a real one is drawn (doc 31 §4 D6 B3).',
    },
    // Wall: something stands out from the wall.
    wall_plant_shelf: ownModel('wall_plant_shelf'),
    explorer_bag: ownModel('explorer_bag'),
    festival_wind_chime: ownModel('festival_wind_chime'),
    hearth_chimney_hood: ownModel('hearth_chimney_hood'),
    hearth_wall_cabinet: ownModel('hearth_wall_cabinet'),
    hearth_spice_shelf: ownModel('hearth_spice_shelf'),
    hearth_pot_rack: ownModel('hearth_pot_rack'),
    hearth_hanging_lamp: ownModel('hearth_hanging_lamp'),
    brook_wall_shelf: ownModel('brook_wall_shelf'),
    brook_sconce: ownModel('brook_sconce'),
    chart_ship_lantern: ownModel('chart_ship_lantern'),
    burrow_headboard_shelf: ownModel('burrow_headboard_shelf'),
    burrow_peg_rail: ownModel('burrow_peg_rail'),
    burrow_wall_sconce: ownModel('burrow_wall_sconce'),
    ember_chimney_breast: ownModel('ember_chimney_breast'),
    ember_sconce: ownModel('ember_sconce'),
    // Wall panels, thin: paper or cloth hung flat.
    wall_calendar: THIN,
    explorer_poster: THIN,
    explorer_map: THIN,
    wall_star_chart: THIN,
    banner: THIN,
    cloth_banner: THIN,
    wall_guild_tapestry: THIN,
    guild_banner_wigglytuff: THIN,
    expedition_map_wall: THIN,
    festival_fan: THIN,
    winter_stocking: THIN,
    burrow_curtains: THIN,
    ember_drapes: THIN,
    // Wall panels, framed: a picture, glass or face in a frame.
    painting_small: FRAMED,
    painting_large: FRAMED,
    window: FRAMED,
    clock: FRAMED,
    pokeball_clock: FRAMED,
    wall_mirror: FRAMED,
    extra_mirror_gold: FRAMED,
    bidoof_plaque: FRAMED,
    brook_frosted_window: FRAMED,
    // Wall panels, relief: a shaped object with depth to its outline.
    wall_wreath: RELIEF,
    twig_wreath: RELIEF,
    wreath_flower: RELIEF,
    wreath_ribbon: RELIEF,
    beach_lifebuoy: RELIEF,
    fish_mount: RELIEF,
    tool_rack: RELIEF,
    bath_towel_rack: RELIEF,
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
