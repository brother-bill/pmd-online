import { isArtPreview } from '../../../shared/lib/graphics/art-preview';
/**
 * The per-model exceptions to the one fit rule (`furniture3dFit`,
 * `furniture-3d-fit.ts`), keyed by model id (`MODEL_REGISTRY`): the room
 * (`home3dStandModel`) and the yard (`camp3dStandYardModel`) read the same
 * row, so a model stands the same in either view. A model with no row takes
 * every default: no turn, the uniform fit, `FURNITURE_3D_FIT.maxStretch`,
 * anchored to any wall it touches, and fitted to its footprint in the yard.
 *
 * Deliberately free of three.js: the materials script and the specs read it.
 */

/**
 * Where a model stands in its footprint indoors (outdoors it is always
 * centered):
 *  - `wall`, the default: its box against each wall the footprint touches
 *    (the back wall, the left or the right side), centered along the rest;
 *  - `back`: against the back wall only, centered between the sides;
 *  - `center`: centered whatever it touches.
 */
export type Furniture3dAnchor = 'center' | 'wall' | 'back';

export interface Furniture3dFitRow {
    /**
     * The turn (radians about +y, three.js's sense) that brings the file's
     * front (`FURNITURE_MODEL_FRONTS`) round to the way the piece's rot-0
     * picture faces (`FurnitureDef.facing`): +z, the camera, for a front-on
     * picture. Absent: it faces that way already, or is round.
     * `furniture-facing.spec.ts` fails a turn that leaves the two views
     * facing different ways.
     */
    readonly yaw?: number;
    /** A multiplier on the fitted uniform scale: below 1 for a model that should not fill its footprint. Absent: 1. */
    readonly scale?: number;
    /**
     * This model's own cap on the per-axis stretch (`FURNITURE_3D_FIT.maxStretch`); 1 turns it off.
     * Above the default, a model whose proportions are wrong for its footprint (a square kotatsu on
     * a two-cell one) is pulled out to fill it.
     */
    readonly stretch?: number;
    /**
     * The tallest it stands, in placement cells (`HOME_3D.cellWorld`): a model taller than this
     * after the fit is scaled down whole to it, never pressed (a fridge, a stool under its table).
     */
    readonly heightCells?: number;
    /** Where it stands in its footprint indoors (`Furniture3dAnchor`). Absent: `wall`. */
    readonly anchor?: Furniture3dAnchor;
    /**
     * The yard stands it at its registry size (`ModelRow.scale`, `yOffset`)
     * instead of fitting it to its footprint: a model whose size is tuned
     * against its neighbors.
     */
    readonly ownSize?: true;
    /**
     * Why this model is let off the fit audit's thresholds
     * (`furniture-3d-fit-audit.spec.ts`: the footprint's fill and the
     * height bands, `FURNITURE_3D_HEIGHTS.bands`). The audit fails a model
     * that misses one without it, and a model that carries one and misses
     * none. `docs/implementation/3d-look/furniture-fit.md` lists each.
     */
    readonly exception?: string;
}

/*
 * The audit's exceptions share their reasons: one wording a kind of model
 * (`docs/implementation/3d-look/furniture-fit.md` reads them, grouped).
 */

/** A flat or one-sided thing: a board, a flag, a panel. The open cell around it is its shape. */
const THIN = 'a flat or one-sided thing (a sign, a flag, a panel, a frame): it fills its width, and the open cell in front of and behind it is its shape';
/** A thin upright: its picture's height holds it, and it is narrower than its cell because it is thin. */
const UPRIGHT = 'a thin upright (a post, a torch, a tall lamp, a clock): its picture\'s height holds it, and the thing itself is narrower than its cell';
/** A Pokémon's shape: never stretched, so it stands at its own proportions in its footprint. */
const FIGURE = 'a Pokémon\'s shape, never stretched: it keeps its own proportions, a near-square figure on a two-cell footprint';
/** Deeper than it is wide: its body runs along the depth, facing the room. */
const DEEP = 'deeper than it is wide (its body runs along the depth, towards the room): if the model viewer shows it side-on, a `yaw` cures it instead';
/** A square model on a two-cell footprint, too far from it for a stretch to cure. */
const SQUARE = 'a near-square model on a two-cell footprint, which a stretch over 1.5 would distort: listed for a re-export two cells wide';
/** A big outdoor piece sized by its own model: a tent, a house, a landmark. */
const OWN_SHAPE = 'a big outdoor piece (a tent, a house, a landmark) that keeps its own shape: its door and its face would read stretched';
/** A tuft: the weeds' grass clump, a landscape model in the middle of its cell. */
const TUFT = 'a tuft of grass in the middle of its cell (the weeds stand the landscape\'s grass clump): its open ground round it is the weed patch\'s look';
/** A wall piece that rises to the ceiling: it hangs at its picture's height, which no standing band holds. */
const CEILING = 'a wall piece that rises to the ceiling (a chimney breast over its fireplace): it hangs on the face at its picture\'s height, taller than a standing piece may be';
/** Smaller than its cell by the owner's call (2026-11-24: "oversized"). */
const SMALLER = 'held smaller than its cell (owner 2026-11-24: "oversized"): the height cap shrinks it whole and it keeps its proportions';

export const FURNITURE_3D_FIT_ROWS: Readonly<Partial<Record<string, Furniture3dFitRow>>> = {
    // The room's Tripo pieces (2026-11-04) were generated facing +x, so a
    // bookshelf stood side-on and the bed lay across its 2x3 footprint; a
    // quarter turn puts the headboard and the shelves' face against the back
    // wall, as the 2D sprites have them.
    // The bed is 0.89 by 1 against a 2 by 3 footprint: stretched along its
    // length to fill it (a mattress reads longer, never wrong).
    bed: { yaw: -Math.PI / 2, stretch: 1.35 },
    // The owner's "oversized" four (2026-11-24): each fills its cell at its
    // picture's height, and stands smaller now, at its own proportions.
    // The table is the one of the room's Tripo pieces generated facing +Z:
    // unturned, its planks run across the room as its 2D top's do (they ran
    // front to back under a quarter turn, until the facing audit of 2026-11-29).
    table: { scale: 0.85, stretch: 1, exception: SMALLER },
    chair_wood: { yaw: -Math.PI / 2, heightCells: 1.1, stretch: 1, exception: SMALLER },
    lamp: { yaw: -Math.PI / 2, heightCells: 1.1, stretch: 1, exception: SMALLER },
    kitchen_fridge: { heightCells: 1.75, stretch: 1, exception: SMALLER },
    // Hearthside Kitchen's ladder-back chair: the dining table's matching chair, so it stands
    // at the wooden chair's height (its master's front already faces +Z).
    hearth_chair: { heightCells: 1.1, stretch: 1, exception: SMALLER },
    // Snug Burrow's arch-backed chair: `table`'s matching chair, at the same height (its
    // master's front already faces +Z). Its 1.4-cell picture would stand it over the seat band.
    burrow_chair: { heightCells: 1.1, stretch: 1, exception: SMALLER },
    bookshelf: { yaw: -Math.PI / 2, anchor: 'back' },
    // One panel: a post at each end and two rails. Its registry size puts
    // its posts one cell apart, so a row's panels share the post between
    // them (`MODEL_REGISTRY.fence`); fitted to a cell, each panel would
    // stand its own posts beside its neighbor's.
    fence: { ownSize: true, exception: THIN },

    // Tiny, by the owner (2026-11-24): neither is pressed by a top nor held
    // by its picture; each is a near-square model on a two-cell footprint,
    // so it filled half its width. Pulled out along the width to fill it.
    kotatsu: { stretch: 2 },
    patchwork_quilt_bed: { stretch: 1.5 },

    // Stools sit under the table they are pulled up to (`bands.stool`).
    rustic_stool: { heightCells: 0.85 },
    pokeball_stool: { heightCells: 0.85 },
    cottage_mushroom_stool: { heightCells: 0.85 },
    // Ornaments no taller than the table under them (`bands.surface`).
    vase: { heightCells: 0.85 },
    bouquet_vase: { heightCells: 0.85 },
    // Tall pieces held to a fifth over a Pokémon (`bands.piece`).
    arcade_cabinet: { heightCells: 2 },
    loom: { heightCells: 2.1 },
    // Brookstone Washroom's two tall pieces, at their pictures' 1.9 cells (art-order/brook.json). The
    // water heater is a narrow boiler on its firebox with a flue up the wall, so it is narrower than its cell.
    brook_water_heater: { heightCells: 1.9, exception: UPRIGHT },
    brook_linen_cupboard: { heightCells: 1.9 },
    // Emberglow Parlor's chimney breast hangs on the face at its picture's 2.5 cells, from the
    // fireplace's mantel to the ceiling (art-order/ember.json); a wall model hangs at its picture's
    // height, so no `heightCells` holds it.
    ember_chimney_breast: { exception: CEILING },
    // Its floor lamp, at its picture's 1.9 cells: a brass stem under a linen shade, narrower than its cell.
    ember_floor_lamp: { heightCells: 1.9, exception: UPRIGHT },

    // Plain boxes and tops whose model is a little short of a long
    // footprint: stretched to fill it (1.5 at most on one axis).
    stump_table: { stretch: 1.6 },
    stump_table_indoors: { stretch: 1.6 },
    storage_box: { stretch: 1.15 },
    pool_table: { stretch: 1.35 },
    crafting_table: { stretch: 1.3 },
    wardrobe_closet: { stretch: 1.5 },
    outlaw_board: { stretch: 1.5 },

    // Wall pieces: their thinness is their depth, against the back wall.
    extra_bookcase_tall: { anchor: 'back' },
    extra_fireplace_small: { anchor: 'back' },
    extra_fireplace_tools: { anchor: 'back' },
    extra_grandfather_clock: { anchor: 'back' },
    pokeball_shelf: { anchor: 'back' },
    extra_grandfather_clock_2: { anchor: 'back', exception: UPRIGHT },

    // The weeds' landscape clump (`flatModelAsk`), measured in the camp's table (`CAMP_MODEL_BOUNDS`).
    scenery_grass_clump: { exception: TUFT },
    sign: { exception: THIN },
    mission_board: { exception: THIN },
    sign_crossroads: { exception: THIN },
    bell: { exception: THIN },
    explorer_compass: { exception: THIN },
    festival_koi_flag: { exception: THIN },
    garden_scarecrow: { exception: THIN },
    garden_wheelbarrow: { exception: THIN },
    music_stand: { exception: THIN },
    spooky_candelabra: { exception: THIN },
    toys_kite: { exception: THIN },
    toys_rocking_horse: { exception: THIN },
    winter_candy_cane: { exception: THIN },
    spinning_wheel: { exception: THIN },
    trophy_master: { exception: THIN },
    chimecho_bell_stand: { exception: THIN },
    // Brookstone Washroom's three-panel slatted screen, the tub's length, standing flush behind it.
    brook_tub_screen: { exception: THIN },

    beach_tiki_torch: { exception: UPRIGHT },
    // A brass oil lamp on a wall bracket, hung on the face: narrower than its cell, as the lamp is.
    hearth_hanging_lamp: { exception: UPRIGHT },
    // A brass arm and a frosted globe, hung on the face: narrower than its cell, as the lamp is.
    brook_sconce: { exception: UPRIGHT },
    // Emberglow Parlor's two-candle brass sconce, hung on the face: narrower than its cell, as the lamp is.
    ember_sconce: { exception: UPRIGHT },
    // Snug Burrow's sconce: a brass arm and a small shade on the face, narrower than its cell.
    burrow_wall_sconce: { exception: UPRIGHT },
    garden_lantern_post: { exception: UPRIGHT },
    tech_lava_lamp: { exception: UPRIGHT },
    garden_sunflower: { exception: UPRIGHT },
    guild_lantern: { exception: UPRIGHT },
    // Chartroom Study's brass ship's lantern on a walnut bracket, hung on the face: narrower than its cell.
    chart_ship_lantern: { exception: UPRIGHT },
    music_guitar: { exception: UPRIGHT },
    beach_surfboard: { exception: UPRIGHT },

    statue_friend: { exception: FIGURE },
    statue_lugia: { exception: FIGURE },
    statue_dungeon: { exception: FIGURE },
    snorlax_beanbag: { exception: FIGURE },
    // Side-on in 2D, head to the left (`facing: 'W'`), and generated facing
    // +Z: a quarter turn shows the same profile (facing audit, 2026-11-29).
    doll_bulbasaur: { yaw: -Math.PI / 2, exception: DEEP },
    statue_cyndaquil: { yaw: -Math.PI / 2, exception: DEEP },
    statue_totodile: { yaw: -Math.PI / 2, exception: DEEP },
    pelipper_post_box: { yaw: -Math.PI / 2, exception: DEEP },

    stove: { exception: SQUARE },
    chess_table: { exception: SQUARE },
    card_table: { exception: SQUARE },
    gummi_table: { exception: SQUARE },
    plank_table: { exception: SQUARE },
    campfire_set: { exception: SQUARE },
    explorer_campfire_set: { exception: SQUARE },
    dresser: { exception: SQUARE },
    fountain_stone: { exception: SQUARE },
    hot_spring: { exception: SQUARE },
    market_stall: { exception: SQUARE },
    spinda_juice_bar: { exception: SQUARE },
    // Its picture is a low hearth (16 px), its model a tall chimney piece: held by the picture to 0.6 of its width.
    fireplace: { exception: 'its picture is a low hearth and its model a tall chimney breast, so the picture\'s height holds it to 0.6 of its width: listed for a re-export as low and wide as the picture' },
    // A potted plant: its footprint is two cells deep for its 2D height, and the plant stands in their middle.
    plant_tall: { exception: 'a potted plant on a footprint two cells deep (the 2D picture\'s height, not the plant\'s): it stands in the middle of the two' },

    tent: { exception: OWN_SHAPE },
    tent_plain: { exception: OWN_SHAPE },
    house_normal: { exception: OWN_SHAPE },
    chest_open: { exception: OWN_SHAPE },
    tent_bulbasaur: { exception: OWN_SHAPE },
    tent_chikorita: { exception: OWN_SHAPE },
    tent_cyndaquil: { exception: OWN_SHAPE },
    tent_piplup: { exception: OWN_SHAPE },
    tent_shinx: { exception: OWN_SHAPE },
    tent_squirtle: { exception: OWN_SHAPE },
    tent_totodile: { exception: OWN_SHAPE },
    tent_turtwig: { exception: OWN_SHAPE },
};

/** A model's row (`FURNITURE_3D_FIT_ROWS`), empty for one with none. */
export function furniture3dFitRow(modelId: string): Furniture3dFitRow {
    if (isArtPreview(modelId)) return {};
    return FURNITURE_3D_FIT_ROWS[modelId] ?? {};
}
