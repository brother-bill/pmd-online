import { HOME_3D } from '../../../shared/config/home-3d.config';
import type { SceneryKind } from '../../../shared/config/model-registry';

/**
 * The scale standard every 3D model in the camp and the room is held to
 * (part of #4859, owner 2026-11-24: "some fences are hugely tall compared to
 * the pokemon sprites, we need to make sure the size of all of our 3d objects
 * are relative to each other and scaled correctly/realistically"). The
 * reading is `docs/design/80-3d-scale-standard.md`; the check is
 * `model-scale.spec.ts`, over the audit in `src/testing/model-scale-audit.ts`.
 *
 * ONE ruler for both views: the leader's sprite as it is drawn there. Both
 * views draw a sprite at one texel to `HOME_3D.worldPerTexel` (a cell is 16
 * texels), so a Pikachu standing in the yard and one standing in the room
 * are the same height, and that height is what every model is sized
 * against. Every class below is a band in LEADER HEIGHTS (`L`), so the
 * world units follow the sprites if the texel size ever changes.
 *
 * Deliberately free of three.js: the audit, the script and the specs read it.
 */
export const MODEL_SCALE = {
    /**
     * The reference: Pikachu's Idle facing down, its opaque body from the
     * top of its ears to its feet, in texels (`sprite-pose-bodies.json`'s
     * `0025.idleDown`, up 25 and down 5 from the frame's middle). The
     * leader is any of sixteen starters, all drawn within a few texels of
     * this; Pikachu is the one the brief names.
     */
    leaderTexels: 30,
    /** Pikachu's Pokédex height: the meter the world is built to. */
    leaderMeters: 0.4,
    /**
     * The tall Pokémon the review sheet stands beside every model, and the
     * one a doorway must clear: Dragonite (`0149`), Idle facing down, 36
     * texels. PMD draws a tall Pokémon only a little taller than a small one
     * (a 2.2 m Dragonite is 1.2 L), so a door sized for it clears every
     * sprite but the few serpents.
     */
    tall: { dex: '0149', name: 'Dragonite', texels: 36 },
} as const;

/** The leader's drawn height in world units, in both views: 0.9375 (30 texels). */
export const LEADER_WORLD = MODEL_SCALE.leaderTexels * HOME_3D.worldPerTexel;

/**
 * World units per meter, anchored on the leader (`MODEL_SCALE.leaderMeters`):
 * 2.34. A meter in this table is a meter in the PMD world, where the
 * furniture is built for Pokémon: a table is a crate high because the
 * Pokémon that eat at it are a Pikachu high.
 */
export const WORLD_PER_METER = LEADER_WORLD / MODEL_SCALE.leaderMeters;

/** The tall Pokémon's drawn height in world units (1.125). */
export const TALL_POKEMON_WORLD = MODEL_SCALE.tall.texels * HOME_3D.worldPerTexel;

/** A class of 3D model, by what it is (not by where it stands). */
export type ModelScaleClass =
    | 'fence'
    | 'stool'
    | 'seat'
    | 'table'
    | 'counter'
    | 'surface'
    | 'bed'
    | 'piece'
    | 'large'
    | 'lampPost'
    | 'sign'
    | 'stall'
    | 'tent'
    | 'structure'
    | 'tree'
    | 'plant'
    | 'flower'
    | 'pickup'
    | 'landform';

/**
 * One class's target and band, in leader heights (`L`, `LEADER_WORLD`): the
 * height a model of the class should stand at, and the band it must stand
 * inside. `what` is the class in words, for the doc and a failing spec.
 */
export interface ModelScaleClassRow {
    readonly target: number;
    readonly min: number;
    readonly max: number;
    readonly what: string;
}

/**
 * The classes. A model's drawn height is its stood box's height (ground to
 * its highest point), as each view stands it: the fit for a furniture model,
 * the row's size for the rest.
 *
 * The furniture classes `stool`, `seat`, `table`, `counter`, `surface` and
 * `piece` are the fit audit's height bands (`FURNITURE_3D_HEIGHTS.bands`, in
 * table tops of 0.425 world units) restated in leader heights; a table's own
 * top (`furniture3dTopCells`) caps its band. `model-scale.spec.ts` holds the
 * two tables equal, so neither can move alone.
 */
export const MODEL_SCALE_CLASSES: Readonly<Record<ModelScaleClass, ModelScaleClassRow>> = {
    fence: { target: 0.45, min: 0.3, max: 0.6, what: 'a fence or a low wall: about a small Pokémon\'s shoulder, so the leader looks over it' },
    stool: { target: 0.4, min: 0.227, max: 0.453, what: 'a seat with no back: its seat no higher than the table it is pulled up to (a chair seat stands here too)' },
    seat: { target: 0.55, min: 0.227, max: 0.68, what: 'a chair, a sofa, a bench: a seat at a stool\'s height and a back over it, under the leader\'s chin' },
    table: { target: 0.453, min: 0.181, max: 0.453, what: 'a table: its top a crate high (0.425 world units), under a Pokémon\'s shoulder' },
    counter: { target: 0.533, min: 0.181, max: 0.533, what: 'a counter or a desk, worked at standing: a little over a table, a cell high' },
    surface: { target: 0.25, min: 0, max: 0.453, what: 'a thing on a table (a vase, a candle): no taller than the table under it' },
    bed: { target: 0.65, min: 0.3, max: 1.4, what: 'a bed: its mattress at a stool\'s height, its headboard or bunk under the leader\'s height and a half' },
    piece: { target: 0.7, min: 0, max: 1.133, what: 'any other piece of one or two cells (a wardrobe, a clock, a fridge, a statue): it may top the leader, by a fifth at most' },
    large: { target: 1.2, min: 0.1, max: 2, what: 'a piece of four cells or more that no other class names (a log pile, an open chest, a well): sized by its footprint, never more than twice the leader' },
    lampPost: { target: 1.4, min: 0.9, max: 2, what: 'a lamp post or a torch on a post: its light at or over the leader\'s head' },
    sign: { target: 1, min: 0.5, max: 2, what: 'a signpost or a notice board: its face at the leader\'s eye' },
    stall: { target: 1.6, min: 1, max: 2, what: 'a market stall: its counter at a keeper\'s waist and its poles over the keeper\'s head' },
    tent: { target: 2, min: 1.1, max: 2.8, what: 'a tent: tall enough for the leader to walk in, a little one (a camping tent) just over its head' },
    structure: { target: 3, min: 2.2, max: 3.4, what: 'a house: its door over the tall Pokémon (1.6 L) and its eaves over the door' },
    tree: { target: 3, min: 1.7, max: 4.5, what: 'a tree: two to four leaders tall, a sapling or a town tree at the low end' },
    plant: { target: 0.7, min: 0.25, max: 1.3, what: 'a bush, a fern, a clump of grass: from the leader\'s knee to a little over its head' },
    flower: { target: 0.45, min: 0.15, max: 0.85, what: 'a flower or a crop at any stage, one plant a cell: a seed mound to a sunflower at the leader\'s chin' },
    pickup: { target: 0.4, min: 0.2, max: 0.6, what: 'a material on the ground (wood, twigs, fiber): a thing the leader picks up' },
    landform: { target: 1.5, min: 0, max: 4, what: 'the ground\'s own shapes (a rock, a ledge, a log, a cave mouth, a bridge): terrain, never over four leaders' },
};

/**
 * The furniture models whose class is not their fit band's: by model id.
 * Every other furniture model takes its class from `furniture3dHeightBand`
 * (a `top` band is a `table`, or a `counter` when its top is over a
 * table's; `picture` is `large`).
 */
export const MODEL_SCALE_FURNITURE_CLASS: Readonly<Partial<Record<string, ModelScaleClass>>> = {
    fence: 'fence',
    hedge: 'fence',
    bed: 'bed',
    bed_double: 'bed',
    bunk_bed: 'bed',
    bed_canopy: 'bed',
    patchwork_quilt_bed: 'bed',
    garden_lantern_post: 'lampPost',
    beach_tiki_torch: 'lampPost',
    guild_lantern: 'lampPost',
    sign: 'sign',
    sign_crossroads: 'sign',
    mission_board: 'sign',
    outlaw_board: 'sign',
    cafe_menu_board: 'sign',
    market_stall: 'stall',
    tent: 'tent',
    tent_plain: 'tent',
    tent_camping: 'tent',
    tree_town: 'tree',
};

/**
 * The Canyon's leafless trees stand on the painting's one-cell map boxes, and a tree's trunk keeps inside its box
 * (`camp-3d-scenery.spec.ts`): the file's spread is half its height, so its trunk reaches the box's edge at 1.5 L.
 */
const DEAD_TREE = 'a leafless tree on a one-cell map box: its trunk must keep inside the box, which holds the file (as wide as it is tall) under 1.5 L; a re-export a third as wide as tall stands it at two leaders on the same box';

/**
 * The rows the scale audit lets stand outside their class's band, by audit
 * key (a furniture id, `scenery:<camp>/<piece>`, a model id), each with its
 * reason. A row here that stands inside its band fails the spec as stale,
 * so the list only holds what is still out. Each one names what would bring
 * it in (a re-export, a footprint), never "it looks fine".
 */
export const MODEL_SCALE_EXCEPTIONS: Readonly<Partial<Record<string, string>>> = {
    // The yard's Tent piece is the camp's tent file on a 3 x 2 footprint (1.5 x 1 world units): as deep as it is
    // wide, the file fills the footprint's depth at 0.87 L. Raising it by data would stand it a cell and a half past
    // its footprint, into its neighbors' cells.
    tent: 'the footprint (3 × 2 cells) holds the square tent file only at 0.87 L; a tent the leader walks into wants a 3 × 3 footprint, or a re-export wider than deep',
    // A 2 x 1 stall (1 x 0.5 world units) whose file is nearly as deep as wide: its depth holds it at 0.64 L.
    market_stall: 'the footprint (2 × 1 cells) holds the deep stall file only at 0.64 L; a stall a keeper stands behind wants a 2 × 2 footprint, or a re-export a third as deep as wide',
    // Emberglow Parlor's chimney breast hangs on the wall at its picture's 2.5 cells, from the fireplace's
    // mantel to the ceiling (art-order/ember.json); the room hangs a wall model at its picture's height.
    ember_chimney_breast: 'a wall piece that rises from the fireplace to the ceiling: it hangs at its picture\'s 2.5 cells (1.33 L), over the leader\'s head by design, never standing on the floor',
    ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => [`scenery:canyon/dead-tree-${n}`, DEAD_TREE])),
};

/** A furniture tent of a starter (`tent_<starter>`) is a tent. */
export const FURNITURE_TENT_ID = /^tent_/;

/** Each landscape kind's class (`SCENERY_KINDS`), every kind named. */
export const MODEL_SCALE_SCENERY_CLASS: Readonly<Record<SceneryKind, ModelScaleClass>> = {
    conifer_a: 'tree',
    conifer_c: 'tree',
    pine_small: 'tree',
    dead_tree: 'tree',
    bush_round: 'plant',
    bush_leafy: 'plant',
    flower_bush: 'plant',
    fern: 'plant',
    grass_clump: 'plant',
    mushroom_cluster: 'plant',
    canyon_shrub: 'plant',
    torch_post: 'lampPost',
    rail_fence: 'fence',
    rock_mossy_a: 'landform',
    rock_mossy_b: 'landform',
    boulder: 'landform',
    log_fallen: 'landform',
    stump_small: 'landform',
    spring_ledge: 'landform',
    spring_boulder: 'landform',
    spring_crystal: 'landform',
    ice_pillar: 'landform',
    ice_arch: 'landform',
    snowflake_dais: 'landform',
    snow_rock: 'landform',
    gracidea_stump: 'landform',
    garden_boulder: 'landform',
    cliff_rocks: 'landform',
    plank_bridge: 'landform',
    red_rocks: 'landform',
    mesa_wall: 'landform',
    cave_boulder: 'landform',
    cave_mouth: 'landform',
};

/**
 * A class's band in world units (`LEADER_WORLD` times its leader heights).
 */
export function modelScaleBandWorld(cls: ModelScaleClass): { readonly target: number; readonly min: number; readonly max: number } {
    const row = MODEL_SCALE_CLASSES[cls];
    return { target: row.target * LEADER_WORLD, min: row.min * LEADER_WORLD, max: row.max * LEADER_WORLD };
}

/**
 * A landscape kind that is a RUN of panels (a rail fence): its piece's
 * `scale` sets how long the run is, never how tall. The run is laid as
 * whole panels end to end along the piece's own x, each at the uniform
 * size that stands it at its class's target height
 * (`camp-3d-scenery.ts`'s `campSceneryPlacements`), so a long fence is
 * more panels, not a taller one. Each row: the model's height at scale 1
 * is read off its file, so this is the target alone.
 */
export const SCENERY_RUNS: Readonly<Partial<Record<SceneryKind, { readonly heightL: number }>>> = {
    rail_fence: { heightL: MODEL_SCALE_CLASSES.fence.target },
};
