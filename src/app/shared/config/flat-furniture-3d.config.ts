import type { FurnitureDef } from './furniture-registry';
import { MODEL_REGISTRY, type ModelRow } from './model-registry';

/**
 * How each flat furniture row draws in 3D (#4720): one explicit entry per
 * floor, rug and wall row of `FURNITURE_REGISTRY`, bar the flower and crop
 * beds, which have their stage's slot already (`flowerModelId`,
 * `cropModelId`). Data only: no view reads it yet, and every one that will
 * (the room, the yard) gates its model lookup on the row's layer today, so
 * the slots below stay inert until a view reads this table.
 *
 * - `flat`: truly flat (a tile, a rug, a mat). The piece draws as its lit
 *   picture, flat on the ground.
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
    | { readonly kind: 'flat' }
    | { readonly kind: 'model'; readonly modelId: string; readonly meanwhile?: string }
    | { readonly kind: 'panel'; readonly depth: FlatPanelDepth }
    | { readonly kind: 'hidden'; readonly reason: string };

export type FlatFurniture3dKind = FlatFurniture3d['kind'];

const FLAT: FlatFurniture3d = { kind: 'flat' };
const THIN: FlatFurniture3d = { kind: 'panel', depth: 'thin' };
const FRAMED: FlatFurniture3d = { kind: 'panel', depth: 'framed' };
const RELIEF: FlatFurniture3d = { kind: 'panel', depth: 'relief' };

/** A piece with a slot of its own, named by its furniture id (art order: `docs/art/flat-pieces-3d/README.md`). */
function ownModel(id: string, meanwhile?: string): FlatFurniture3d {
    return meanwhile ? { kind: 'model', modelId: id, meanwhile } : { kind: 'model', modelId: id };
}

/** The 52 flat rows, by furniture id, grouped as the parent plan sorts them. */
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
    rug_round: FLAT,
    rug_long: FLAT,
    fiber_mat: FLAT,
    carpet_gust: FLAT,
    carpet_tidepool: FLAT,
    // Floor and rug: something stands in the art.
    picnic_blanket: ownModel('picnic_blanket'),
    flowerbed: ownModel('flowerbed'),
    fairy_ring: ownModel('fairy_ring'),
    cushion: ownModel('cushion'),
    pokeball_cushion: ownModel('pokeball_cushion'),
    yarn_cushion: ownModel('yarn_cushion'),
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
    // Wall panels, framed: a picture, glass or face in a frame.
    painting_small: FRAMED,
    painting_large: FRAMED,
    window: FRAMED,
    clock: FRAMED,
    pokeball_clock: FRAMED,
    wall_mirror: FRAMED,
    extra_mirror_gold: FRAMED,
    bidoof_plaque: FRAMED,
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
