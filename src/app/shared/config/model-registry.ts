import { CROPS, cropOf, type CropId } from './crops.config';
import { FLOWER_SPECIES, FLOWER_STAGE_LADDER, isFlowerRow, type FlowerSpecies, type FlowerStage } from './flower-genetics';
import type { FurnitureDef } from './furniture-registry';
import type { CampId } from './terrain-registry';
import { artPreview } from '../lib/graphics/art-preview';
import { packFlowerModelId, packFlowerRow, packFlowers } from './pack-flowers.config';

/**
 * The 3D models a view may ask `PmdModelLibrary` for (ticket #3303, step 5),
 * by id. A row says where its file is on the CDN and how it stands in the
 * world; the library reads nothing else.
 *
 * - `status: 'placeholder'` — no file yet. The library hands back the
 *   caller's own placeholder and makes no request at all, so a row can be
 *   written (and a view built against it) before the model exists.
 * - `status: 'shipped'` — the file is uploaded. The library HEAD-checks it
 *   and still falls back to the placeholder on a miss. A shipped row must
 *   have its credit row, `kind: "model"` at the same `path`, in
 *   `public/asset-attribution/manual.json` (`model-registry.spec.ts`; the
 *   kind is documented in `docs/asset-attribution.md`).
 *
 * Deliberately free of three.js: the spec and any main-chunk reader take it
 * without pulling the renderer in.
 *
 * - `tiered: true` — the file ships as one GLB per video tier,
 *   `models/<id>.<tier>.glb` (`phone`, `desktop`, `high`), derived from one
 *   Tripo master as the pilot's `tools/tiers.mjs` does. A view loads the
 *   tier its video preset names (`GraphicsSettings.modelTier`). The credit
 *   row stays at `path`: one master, one credit.
 *
 * Every model renders SMOOTH (owner, 2026-11-02): linear texture filtering
 * and normal shading, never nearest-filtered or pixelated, whatever the
 * file's samplers say (`PmdModelLibrary` sets both). Every model is MATTE
 * as the surfaces around it are (#4819, doc 79 §8): metalness 0 and
 * roughness 1, unless its row says `metal`. A file's front faces +Z, which
 * is where the camp's camera looks from; a file exported facing elsewhere
 * says so in its row's `frontYaw`, and the library turns it.
 */
export type ModelStatus = 'placeholder' | 'shipped';

/** Which of a tiered model's GLBs a view loads (`<id>.<tier>.glb`): a video preset's `modelTier`. */
export type ModelTier = 'phone' | 'desktop' | 'high';

export interface ModelRow {
    /** CDN-relative, always `models/<id>.glb`. */
    readonly path: string;
    /** Uniform scale from the file's units to world units. */
    readonly scale: number;
    /** Lift (world units) so the model's base sits on the ground it is placed on. */
    readonly yOffset: number;
    readonly status: ModelStatus;
    /** One file per tier, `<id>.<tier>.glb`, beside `path`; absent, the one file at `path`. */
    readonly tiered?: boolean;
    /**
     * The file carries no size of its own (`scale` 1, `yOffset` 0): every
     * view fits it to its piece's footprint and height (`home3dStandModel`),
     * the yard as the room does. Absent: the row's `scale` and `yOffset`
     * stand it, and the room alone re-fits it.
     */
    readonly fitted?: boolean;
    /**
     * The file's metalness and roughness stand as authored: a model that
     * really is metal. Absent, `PmdModelLibrary` holds the model to the
     * stage rule at load (`STAGE_MODEL_MATERIAL`: metalness 0, roughness 1,
     * matte as the surfaces around it). No row sets it. The material audit
     * (`docs/implementation/3d-look/model-materials.md`) found every metal-looking
     * piece's metal painted into its albedo, and no view has the
     * environment a metal surface reflects, so a metal row draws dark.
     */
    readonly metal?: boolean;
    /**
     * The turn about +Y (radians, three.js's sense: positive turns +X toward
     * -Z) that brings the FILE's front round to +Z, for a file exported
     * facing another way. The library applies it inside the model's root
     * (`PmdModelLibrary`), so every view, every measured box and a caller's
     * own heading on the root see a model that already faces +Z, and the
     * footprint the 2D walker collides with turns with it
     * (`house-model-footprint.ts`). A quarter turn at most either way, and
     * only ever a multiple of one (`model-registry.spec.ts`), so a turned
     * footprint stays an axis-aligned box. Absent: the file already faces +Z.
     */
    readonly frontYaw?: number;
    /** The art reset's preview candidate (`art-preview.ts`, dev only): drawn as the file has it, with no smoothing and no grade. */
    readonly authored?: boolean;
}

/** The file a view at `tier` fetches for a row: `path`, or its tier's beside it. */
export function modelFilePath(row: ModelRow, tier: ModelTier): string {
    return row.tiered ? row.path.replace(/\.glb$/, `.${tier}.glb`) : row.path;
}

function placeholder(id: string, scale = 1, yOffset = 0): ModelRow {
    return { path: `models/${id}.glb`, scale, yOffset, status: 'placeholder' };
}

/**
 * A room piece's uploaded tiers: the view fits each model to its piece's
 * footprint and height itself (`home-3d-models.ts`; the yard too, for the
 * outdoor rows among them), so the row carries no size or base of its own.
 */
function roomShipped(id: string): ModelRow {
    return { ...placeholder(id), status: 'shipped', tiered: true, fitted: true };
}

/**
 * A row whose tiers are published (`models:tiers derive`, then the operator):
 * shipping a slot is swapping its `placeholder(...)` for this, plus its
 * credit row. The pilot's masters, and every `models:tiers` output, are
 * a unit cube centred on the origin, so `size` is the model's longest
 * side in world units and `base` its lowest point in the file's units
 * (`-min.y`, read off the desktop tier): the row lifts it onto the ground.
 */
function shipped(id: string, size: number, base: number): ModelRow {
    return { path: `models/${id}.glb`, scale: size, yOffset: Math.round(base * size * 1000) / 1000, status: 'shipped', tiered: true };
}

/**
 * A flower's model (art order §3): authored as one plant, its pivot at the
 * stem's base (y = 0) and its footprint inside 1 × 1 units, so the row
 * halves it to one cell (`CAMP_3D.worldPerPx` is 0.5 a 16 px cell) and
 * lifts it by nothing. Measured off the desktop tiers on 2026-11-18: every
 * file's lowest point is at y = 0, and the widest is 1.0 across.
 */
function flowerShipped(id: string): ModelRow {
    return { path: `models/${id}.glb`, scale: 0.5, yOffset: 0, status: 'shipped', tiered: true };
}

/**
 * A starter tent's model (owner 2026-11-04: "my mudkip tent"): every
 * starter's tent stands at the same size on the same door, the 2D tent's
 * 80 px art (2.5 world units) at a touch under its width, so the next
 * tent ships as `starterTent('<id>', <its base>)` and nothing else moves.
 */
function starterTent(id: `house_tent_${string}`, base: number): ModelRow {
    return shipped(id, 2.4, base);
}

/**
 * A crafted starter tent's model (the yard piece, `tent_<starter>`): the
 * camp's own starter tent (`house_tent_<starter>`, made from the same
 * `Tent_<Starter>` sprite) copied to this id, at the furniture row's 64 px
 * art (2 world units) instead of the house's 80 px.
 */
function furnitureTent(id: `tent_${string}`, base: number): ModelRow {
    return shipped(id, 2.0, base);
}

/**
 * A hero house's model (#2474, owner 2026-11-10: the 3D camp stands a
 * themed house as a model, not its sheet on a plane): the plain house's
 * size, since every hero house shares its 112 px box and door, and the base
 * measured off its desktop tier (`-min.y`).
 */
function heroHouseModel(id: `house_h1s${string}`, base: number): ModelRow {
    return shipped(id, 3.0, base);
}

/**
 * A landscape model's slot (#3519): `scenery_<kind>`, tiered, its size and
 * base measured off its file (`models:tiers` output, desktop tier). All 33
 * are uploaded (2026-11-05), each with its credit row; a camp's scenery
 * (`camp-scenery.config.ts`) draws nothing of its own while a model is
 * missing or still loading, bar the stand-in rocks on a painted solid lump.
 */
function scenery(kind: string, size: number, base: number): ModelRow {
    return shipped(`scenery_${kind}`, size, base);
}

/**
 * Whiscash Pond's own scenery (doc 44 §13), each slot's size its longest
 * side in LAKE units (`FISHING_3D.worldPerTexel`, 1/24 a texel), not the
 * camp's: the lake stands a `lake_*` model at its row's size, and a camp
 * model at `FISHING_3D.dressing.campToLake` times its row's. The Tripo set
 * shipped on 2026-11-20: each row is `shipped('<id>', <size>, <base>)`, its
 * base measured off the desktop tier, with a credit row beside it. A file
 * that misses still falls back to the procedural piece for the jetty, the
 * reeds and the pebbles.
 */
export const LAKE_MODEL_SIZES = {
    lake_jetty: 7.5,
    lake_mooring_post: 0.9,
    lake_reeds_a: 1.8,
    lake_reeds_b: 1.4,
    lake_lily_pads: 1.2,
    lake_pebbles: 0.8,
    lake_driftwood: 2.0,
    lake_tackle_box: 0.45,
    lake_bait_bucket: 0.35,
    lake_signboard: 1.4,
} as const;

/** A lake scenery slot: `lake_<piece>`. */
export type LakeModelId = keyof typeof LAKE_MODEL_SIZES;

/** The lake's slots, in the order doc 44 §13 lists them: the family `model-registry.spec.ts` holds complete. */
export const LAKE_MODEL_IDS = Object.keys(LAKE_MODEL_SIZES) as readonly LakeModelId[];

/**
 * The forest camp's set dressing and its props (#3303, steps 5 and 6).
 * Every row is a placeholder until the operator uploads its model (Tripo3D)
 * and adds its credit row; shipping one is this one row's `status` and
 * `scale`/`yOffset`, plus the credit. A slot's id is built by the helpers
 * below, never by hand, and `model-registry.spec.ts` holds every family
 * complete against the registry it is keyed off.
 */
export const MODEL_REGISTRY = {
    'forest-tree': placeholder('forest-tree'),
    'forest-stump': placeholder('forest-stump'),
    'forest-rock': placeholder('forest-rock'),
    'camp-fire': placeholder('camp-fire'),
    // The structures, one a house id (`house-registry.ts`).
    'house_tent': shipped('house_tent', 2.48, 0.411),
    // Exported with its door on +X (owner 2026-11-24, the Spring camp: "the
    // door is facing to the right which is off screen"): a quarter turn back
    // stands it facing the camp's camera, as every other structure's file does.
    'house_house': { ...shipped('house_house', 3.0, 0.489), frontYaw: -Math.PI / 2 },
    'house_dome': shipped('house_dome', 2.98, 0.43),
    'house_hut': shipped('house_hut', 2.83, 0.5),
    'house_tent_bulbasaur': starterTent('house_tent_bulbasaur', 0.46),
    'house_tent_charmander': starterTent('house_tent_charmander', 0.5),
    'house_tent_squirtle': starterTent('house_tent_squirtle', 0.5),
    'house_tent_pikachu': starterTent('house_tent_pikachu', 0.481),
    'house_tent_chikorita': starterTent('house_tent_chikorita', 0.449),
    'house_tent_cyndaquil': starterTent('house_tent_cyndaquil', 0.5),
    'house_tent_totodile': starterTent('house_tent_totodile', 0.499),
    'house_tent_treecko': starterTent('house_tent_treecko', 0.5),
    'house_tent_torchic': starterTent('house_tent_torchic', 0.448),
    'house_tent_mudkip': starterTent('house_tent_mudkip', 0.484),
    'house_tent_turtwig': starterTent('house_tent_turtwig', 0.439),
    'house_tent_chimchar': starterTent('house_tent_chimchar', 0.5),
    'house_tent_piplup': starterTent('house_tent_piplup', 0.491),
    'house_tent_shinx': starterTent('house_tent_shinx', 0.488),
    'house_tent_riolu': starterTent('house_tent_riolu', 0.5),
    'house_tent_phanpy': starterTent('house_tent_phanpy', 0.396),
    // The hero houses (#2474), one a starter line, by house id (`h1s02` is
    // Charmander's): Tripo models, approved by the owner 2026-11-10. A camp
    // whose hero sheets are not up yet still stands its own (`camp3dHouseModelIds`).
    'house_h1s01': heroHouseModel('house_h1s01', 0.5), // bulbasaur
    'house_h1s02': heroHouseModel('house_h1s02', 0.5), // charmander
    'house_h1s03': heroHouseModel('house_h1s03', 0.371), // squirtle
    'house_h1s04': heroHouseModel('house_h1s04', 0.473), // pikachu
    'house_h1s05': heroHouseModel('house_h1s05', 0.5), // chikorita
    'house_h1s06': heroHouseModel('house_h1s06', 0.499), // cyndaquil
    'house_h1s07': heroHouseModel('house_h1s07', 0.447), // totodile
    'house_h1s08': heroHouseModel('house_h1s08', 0.498), // treecko
    'house_h1s09': heroHouseModel('house_h1s09', 0.5), // torchic
    'house_h1s10': heroHouseModel('house_h1s10', 0.434), // mudkip
    'house_h1s11': heroHouseModel('house_h1s11', 0.497), // turtwig
    'house_h1s12': heroHouseModel('house_h1s12', 0.352), // chimchar
    'house_h1s13': heroHouseModel('house_h1s13', 0.457), // piplup
    'house_h1s14': heroHouseModel('house_h1s14', 0.496), // shinx
    'house_h1s15': heroHouseModel('house_h1s15', 0.447), // riolu
    'house_h1s16': heroHouseModel('house_h1s16', 0.377), // phanpy
    // The yard's standing pieces, one an outdoor object-layer furniture row, by its id.
    'sign': shipped('sign', 0.85, 0.5),
    'pot': shipped('pot', 0.41, 0.5),
    'tent': shipped('tent', 2.48, 0.411),
    // One panel: a post at each end and two rails. Its posts stand 0.618 of its length apart, so
    // at 0.81 they are one cell (0.5) apart and a row's panels share the post between them.
    'fence': shipped('fence', 0.81, 0.211),
    'campfire': shipped('campfire', 0.8, 0.163),
    'flowerpot_pink': shipped('flowerpot_pink', 0.55, 0.5),
    'flowerpot_white': shipped('flowerpot_white', 0.55, 0.5),
    'hedge': shipped('hedge', 0.7, 0.486),
    'stump_chair': shipped('stump_chair', 0.44, 0.337),
    'stump_table': shipped('stump_table', 1.5, 0.291),
    'logs_small': shipped('logs_small', 0.67, 0.286),
    'logs_large': shipped('logs_large', 1.12, 0.5),
    'logs_stacked': shipped('logs_stacked', 1.66, 0.383),
    'trunk_small': shipped('trunk_small', 0.63, 0.337),
    'trunk_large': shipped('trunk_large', 1.01, 0.337),
    'tree_town': shipped('tree_town', 2.22, 0.401),
    'berry_basket_blue': shipped('berry_basket_blue', 0.6, 0.25),
    'berry_basket_red': shipped('berry_basket_red', 0.63, 0.25),
    'block_blank': shipped('block_blank', 0.75, 0.414),
    'block_guild': shipped('block_guild', 0.69, 0.5),
    'block_vault': shipped('block_vault', 0.7, 0.495),
    'chest_open': shipped('chest_open', 1.1, 0.5),
    'mission_board': shipped('mission_board', 1.83, 0.401),
    'sign_crossroads': shipped('sign_crossroads', 1.75, 0.5),
    'tent_plain': shipped('tent_plain', 2.56, 0.5),
    'house_normal': shipped('house_normal', 1.69, 0.5),
    'statue_guild': shipped('statue_guild', 0.84, 0.395),
    'statue_dungeon': shipped('statue_dungeon', 0.89, 0.5),
    'statue_friend': shipped('statue_friend', 0.66, 0.5),
    'plant_leafy': shipped('plant_leafy', 0.62, 0.499),
    'plant_tall': shipped('plant_tall', 0.6, 0.5),
    'crate': shipped('crate', 0.75, 0.433),
    'barrel': shipped('barrel', 0.55, 0.447),
    'bench': shipped('bench', 1.19, 0.289),
    'mailbox': shipped('mailbox', 0.86, 0.5),
    'well': shipped('well', 1.15, 0.489),
    'bell': shipped('bell', 0.89, 0.499),
    'lantern_paper': shipped('lantern_paper', 0.89, 0.5),
    'lantern_stone': shipped('lantern_stone', 0.86, 0.5),
    'campfire_set': shipped('campfire_set', 1.25, 0.213),
    'fountain_stone': shipped('fountain_stone', 1.16, 0.337),
    'hammock': shipped('hammock', 1.34, 0.303),
    'hot_spring': shipped('hot_spring', 0.92, 0.096),
    'market_stall': shipped('market_stall', 1.06, 0.5),
    // Sudowoodo's stand on the base (owner playtest 2026-11-21, `wares-stall.ts`), generated by the
    // operator (Tripo, 2026-11-22): a low open counter (pots, seed sacks, saplings) and two tall poles
    // holding leaf pennants and a hanging sign, nothing behind it. Its longest side is the counter's
    // width; at 1.6 the counter top (about 27% of its height) stands at Sudowoodo's waist and the
    // counter is as wide as the stall's 48 px solid box. Base `-min.y` 0.483, off the desktop tier.
    'sudowoodo_stand': shipped('sudowoodo_stand', 1.6, 0.483),
    'tent_camping': shipped('tent_camping', 0.95, 0.5),
    'beach_ball': shipped('beach_ball', 0.46, 0.5),
    'beach_sandcastle': shipped('beach_sandcastle', 0.56, 0.5),
    'beach_surfboard': shipped('beach_surfboard', 0.79, 0.5),
    'beach_tiki_torch': shipped('beach_tiki_torch', 0.77, 0.5),
    'cafe_herb_pot': shipped('cafe_herb_pot', 0.65, 0.5),
    'cafe_menu_board': shipped('cafe_menu_board', 0.78, 0.5),
    'cottage_birdhouse': shipped('cottage_birdhouse', 0.65, 0.5),
    'cottage_fern': shipped('cottage_fern', 0.81, 0.5),
    'cottage_honey_pot': shipped('cottage_honey_pot', 0.5, 0.499),
    'cottage_log_stool': shipped('cottage_log_stool', 0.61, 0.27),
    'cottage_mushroom_stool': shipped('cottage_mushroom_stool', 0.52, 0.5),
    'craft_barrel_of_wood': shipped('craft_barrel_of_wood', 0.65, 0.5),
    'crystal_cluster': shipped('crystal_cluster', 0.55, 0.5),
    'crystal_glow_shroom': shipped('crystal_glow_shroom', 0.48, 0.499),
    'extra_crates': shipped('extra_crates', 0.24, 0.433),
    'extra_succulent': shipped('extra_succulent', 0.53, 0.5),
    'festival_drum': shipped('festival_drum', 0.51, 0.388),
    'festival_koi_flag': shipped('festival_koi_flag', 0.5, 0.5),
    'festival_lantern_stand': shipped('festival_lantern_stand', 0.67, 0.5),
    'garden_beehive': shipped('garden_beehive', 0.58, 0.5),
    'garden_bird_bath': shipped('garden_bird_bath', 0.5, 0.463),
    'garden_lantern_post': shipped('garden_lantern_post', 0.71, 0.5),
    'garden_scarecrow': shipped('garden_scarecrow', 0.52, 0.5),
    'garden_sunflower': shipped('garden_sunflower', 0.69, 0.5),
    'garden_wheelbarrow': shipped('garden_wheelbarrow', 0.62, 0.39),
    'spooky_cauldron': shipped('spooky_cauldron', 0.5, 0.441),
    'spooky_gravestone': shipped('spooky_gravestone', 0.48, 0.5),
    'spooky_pumpkin': shipped('spooky_pumpkin', 0.5, 0.435),
    'toys_kite': shipped('toys_kite', 0.63, 0.5),
    'winter_candy_cane': shipped('winter_candy_cane', 0.63, 0.5),
    'winter_pine': shipped('winter_pine', 0.67, 0.5),
    'winter_snowman': shipped('winter_snowman', 0.48, 0.46),
    'crafting_table': shipped('crafting_table', 0.69, 0.373),
    'anvil': shipped('anvil', 0.67, 0.432),
    'potters_wheel': shipped('potters_wheel', 0.75, 0.379),
    'rustic_stool': shipped('rustic_stool', 0.46, 0.491),
    'plank_table': shipped('plank_table', 1.02, 0.242),
    'woven_basket': shipped('woven_basket', 0.5, 0.45),
    'iron_lantern': shipped('iron_lantern', 0.69, 0.499),
    'clay_vase': shipped('clay_vase', 0.58, 0.5),
    'clay_planter': shipped('clay_planter', 0.5, 0.5),
    // Crafting v2's yard pieces (doc 53 §15).
    'statue_wigglytuff': shipped('statue_wigglytuff', 0.72, 0.5),
    'statue_chatot': shipped('statue_chatot', 0.72, 0.5),
    'statue_pikachu': shipped('statue_pikachu', 0.66, 0.5),
    'statue_piplup': shipped('statue_piplup', 0.54, 0.5),
    'statue_riolu': shipped('statue_riolu', 0.66, 0.5),
    'statue_chikorita': shipped('statue_chikorita', 0.66, 0.5),
    'statue_cyndaquil': shipped('statue_cyndaquil', 0.73, 0.415),
    'statue_totodile': shipped('statue_totodile', 0.71, 0.464),
    'statue_eevee': shipped('statue_eevee', 0.63, 0.5),
    'statue_lugia': shipped('statue_lugia', 0.75, 0.436),
    'statue_jirachi': shipped('statue_jirachi', 0.92, 0.5),
    'statue_manaphy': shipped('statue_manaphy', 0.63, 0.5),
    'statue_groudon': shipped('statue_groudon', 0.64, 0.496),
    'kangaskhan_rock': shipped('kangaskhan_rock', 1.09, 0.5),
    'wonder_tile_plinth': shipped('wonder_tile_plinth', 0.92, 0.5),
    'guild_lantern': shipped('guild_lantern', 1.09, 0.5),
    'kecleon_wares_crate': shipped('kecleon_wares_crate', 0.62, 0.394),
    'chimecho_bell_stand': shipped('chimecho_bell_stand', 0.97, 0.5),
    'outlaw_board': shipped('outlaw_board', 1.24, 0.473),
    'apple_display': shipped('apple_display', 0.63, 0.5),
    'spinda_juice_bar': shipped('spinda_juice_bar', 0.88, 0.458),
    'dojo_dummy': shipped('dojo_dummy', 0.66, 0.498),
    'pelipper_post_box': shipped('pelipper_post_box', 0.74, 0.407),
    'explorer_campfire_set': shipped('explorer_campfire_set', 1.31, 0.403),
    'tent_bulbasaur': furnitureTent('tent_bulbasaur', 0.46),
    'tent_charmander': furnitureTent('tent_charmander', 0.5),
    'tent_chikorita': furnitureTent('tent_chikorita', 0.449),
    'tent_chimchar': furnitureTent('tent_chimchar', 0.5),
    'tent_cyndaquil': furnitureTent('tent_cyndaquil', 0.5),
    'tent_mudkip': furnitureTent('tent_mudkip', 0.484),
    'tent_phanpy': furnitureTent('tent_phanpy', 0.396),
    'tent_pikachu': furnitureTent('tent_pikachu', 0.481),
    'tent_piplup': furnitureTent('tent_piplup', 0.491),
    'tent_riolu': furnitureTent('tent_riolu', 0.5),
    'tent_shinx': furnitureTent('tent_shinx', 0.488),
    'tent_squirtle': furnitureTent('tent_squirtle', 0.5),
    'tent_torchic': furnitureTent('tent_torchic', 0.448),
    'tent_totodile': furnitureTent('tent_totodile', 0.499),
    'tent_treecko': furnitureTent('tent_treecko', 0.5),
    'tent_turtwig': furnitureTent('tent_turtwig', 0.439),
    // The flowers (art order §3, Tripo 2026-11-18): the seed mound and the
    // sprout every species shares, then one bloom a species (its bud and
    // wilt are that model posed, `flowerModelId`).
    'flower_seed': flowerShipped('flower_seed'),
    'flower_sprout': flowerShipped('flower_sprout'),
    'flower_daisy_bloom': flowerShipped('flower_daisy_bloom'),
    'flower_tulip_bloom': flowerShipped('flower_tulip_bloom'),
    'flower_pansy_bloom': flowerShipped('flower_pansy_bloom'),
    'flower_hibiscus_bloom': flowerShipped('flower_hibiscus_bloom'),
    'flower_lily_bloom': flowerShipped('flower_lily_bloom'),
    'flower_rose_bloom': flowerShipped('flower_rose_bloom'),
    'flower_sunflower_bloom': flowerShipped('flower_sunflower_bloom'),
    'flower_cosmos_bloom': flowerShipped('flower_cosmos_bloom'),
    'flower_hyacinth_bloom': flowerShipped('flower_hyacinth_bloom'),
    'flower_mum_bloom': flowerShipped('flower_mum_bloom'),
    'flower_windflower_bloom': flowerShipped('flower_windflower_bloom'),
    'flower_lavender_bloom': flowerShipped('flower_lavender_bloom'),
    'flower_bellflower_bloom': flowerShipped('flower_bellflower_bloom'),
    'flower_orchid_bloom': flowerShipped('flower_orchid_bloom'),
    'flower_poppy_bloom': flowerShipped('flower_poppy_bloom'),
    'flower_lotus_bloom': flowerShipped('flower_lotus_bloom'),
    'flower_gracidea_bloom': flowerShipped('flower_gracidea_bloom'),
    // The crop beds, one a crop and stage (a crop never wilts).
    'crop_reviver_seed': flowerShipped('crop_reviver_seed'),
    'crop_reviver_sprout': flowerShipped('crop_reviver_sprout'),
    'crop_reviver_bud': shipped('crop_reviver_bud', 0.55, 0.5),
    'crop_reviver_bloom': shipped('crop_reviver_bloom', 0.55, 0.5),
    // A beach table for the yard or a room (owner playtest 2026-11-20: a driftwood table with a
    // candle on it, out in the yard). Its file is the room's, sized by nothing, so the yard fits it
    // to its footprint as the room does (`fitted`).
    'driftwood_table': roomShipped('driftwood_table'),
    // The ground pickups, one a material (`camp-pickups.config.ts`).
    // The fallen log scenery model (`scenery_log_fallen`) copied to this id and stood at a pickup's size.
    'pickup_wood': shipped('pickup_wood', 0.6, 0.302),
    'pickup_twigs': shipped('pickup_twigs', 0.4, 0.5),
    'pickup_plant_fiber': shipped('pickup_plant_fiber', 0.4, 0.499),
    // The room's indoor-only pieces (`ROOM_MODEL_FURNITURE`), one a furniture
    // id, tiered (`models:tiers`). An outdoor row standing in a room uses its
    // yard slot above: one object, one model.
    'bed': roomShipped('bed'),
    'table': roomShipped('table'),
    'chair_wood': roomShipped('chair_wood'),
    'lamp': roomShipped('lamp'),
    'bookshelf': roomShipped('bookshelf'),
    // The sanded stump stool is the yard's stump chair recolored; the sanded stump table reuses the stump table's files.
    'stump_chair_indoors': roomShipped('stump_chair_indoors'),
    'stump_table_indoors': roomShipped('stump_table_indoors'),
    'bookcase_wide': roomShipped('bookcase_wide'),
    'dresser': roomShipped('dresser'),
    'wardrobe_closet': roomShipped('wardrobe_closet'),
    'extra_desk_writing': roomShipped('extra_desk_writing'),
    'extra_dresser_small': roomShipped('extra_dresser_small'),
    'extra_fireplace_small': roomShipped('extra_fireplace_small'),
    'pokeball_shelf': roomShipped('pokeball_shelf'),
    'plank_shelf': roomShipped('plank_shelf'),
    'storage_box': roomShipped('storage_box'),
    'punching_bag': roomShipped('punching_bag'),
    'fireplace': roomShipped('fireplace'),
    'beach_shell_lamp': roomShipped('beach_shell_lamp'),
    'cottage_acorn_lamp': roomShipped('cottage_acorn_lamp'),
    'crystal_stool': roomShipped('crystal_stool'),
    'explorer_compass': roomShipped('explorer_compass'),
    'explorer_globe': roomShipped('explorer_globe'),
    'explorer_scrolls': roomShipped('explorer_scrolls'),
    'extra_bookcase_tall': roomShipped('extra_bookcase_tall'),
    'extra_fireplace_tools': roomShipped('extra_fireplace_tools'),
    'extra_globe_blue': roomShipped('extra_globe_blue'),
    'extra_grandfather_clock': roomShipped('extra_grandfather_clock'),
    'extra_grandfather_clock_2': roomShipped('extra_grandfather_clock_2'),
    'extra_rug_rolled': roomShipped('extra_rug_rolled'),
    'extra_side_table_lamp': roomShipped('extra_side_table_lamp'),
    'extra_wardrobe_small': roomShipped('extra_wardrobe_small'),
    'festival_daruma': roomShipped('festival_daruma'),
    'music_drum': roomShipped('music_drum'),
    'music_gramophone': roomShipped('music_gramophone'),
    'music_guitar': roomShipped('music_guitar'),
    'music_harp': roomShipped('music_harp'),
    'music_stand': roomShipped('music_stand'),
    'music_violin': roomShipped('music_violin'),
    'pokeball_bin': roomShipped('pokeball_bin'),
    'pokeball_lamp': roomShipped('pokeball_lamp'),
    'pokeball_stool': roomShipped('pokeball_stool'),
    'spooky_candelabra': roomShipped('spooky_candelabra'),
    'spooky_crystal_ball': roomShipped('spooky_crystal_ball'),
    'spooky_ghost_lamp': roomShipped('spooky_ghost_lamp'),
    'tech_lava_lamp': roomShipped('tech_lava_lamp'),
    'tech_pc': roomShipped('tech_pc'),
    'tech_speaker': roomShipped('tech_speaker'),
    'tech_tv': roomShipped('tech_tv'),
    'toys_ball_pit': roomShipped('toys_ball_pit'),
    'toys_blocks': roomShipped('toys_blocks'),
    'toys_plush': roomShipped('toys_plush'),
    'toys_train': roomShipped('toys_train'),
    'winter_cocoa': roomShipped('winter_cocoa'),
    'winter_present': roomShipped('winter_present'),
    'doll_bulbasaur': roomShipped('doll_bulbasaur'),
    'doll_charmander': roomShipped('doll_charmander'),
    'doll_squirtle': roomShipped('doll_squirtle'),
    'doll_eevee': roomShipped('doll_eevee'),
    'doll_jigglypuff': roomShipped('doll_jigglypuff'),
    'doll_togepi': roomShipped('doll_togepi'),
    'doll_psyduck': roomShipped('doll_psyduck'),
    'doll_mudkip': roomShipped('doll_mudkip'),
    'bath_rubber_duck': roomShipped('bath_rubber_duck'),
    'kitchen_stove_small': roomShipped('kitchen_stove_small'),
    'kitchen_fridge': roomShipped('kitchen_fridge'),
    'glass_lamp': roomShipped('glass_lamp'),
    'trophy_gold': roomShipped('trophy_gold'),
    'trophy_master': roomShipped('trophy_master'),
    'treasure_chest_deluxe': roomShipped('treasure_chest_deluxe'),
    'gummi_jar_shelf': roomShipped('gummi_jar_shelf'),
    'cafe_juice_press': roomShipped('cafe_juice_press'),
    'chair_soft': roomShipped('chair_soft'),
    // The surface pieces (owner 2026-11-20: "the candle in my base is still 2D"): what stands on a table top.
    'candle': roomShipped('candle'),
    'vase': roomShipped('vase'),
    'teaset': roomShipped('teaset'),
    'cafe_bread_basket': roomShipped('cafe_bread_basket'),
    'cafe_cake_stand': roomShipped('cafe_cake_stand'),
    'cafe_coffee_machine': roomShipped('cafe_coffee_machine'),
    'cafe_cup_stack': roomShipped('cafe_cup_stack'),
    'crystal_geode': roomShipped('crystal_geode'),
    'crystal_lamp': roomShipped('crystal_lamp'),
    'crystal_vase': roomShipped('crystal_vase'),
    'extra_teapot': roomShipped('extra_teapot'),
    'tech_console': roomShipped('tech_console'),
    'tech_radio': roomShipped('tech_radio'),
    'bouquet_vase': roomShipped('bouquet_vase'),
    'bouquet_wrapped': roomShipped('bouquet_wrapped'),
    'bathtub': roomShipped('bathtub'),
    'bed_double': roomShipped('bed_double'),
    'bunk_bed': roomShipped('bunk_bed'),
    'kotatsu': roomShipped('kotatsu'),
    'sofa_cozy': roomShipped('sofa_cozy'),
    'extra_armchair_leather': roomShipped('extra_armchair_leather'),
    'toys_rocking_horse': roomShipped('toys_rocking_horse'),
    'bath_toilet': roomShipped('bath_toilet'),
    'snorlax_beanbag': roomShipped('snorlax_beanbag'),
    'bed_canopy': roomShipped('bed_canopy'),
    'spinning_wheel': roomShipped('spinning_wheel'),
    'loom': roomShipped('loom'),
    'sewing_machine': roomShipped('sewing_machine'),
    'patchwork_quilt_bed': roomShipped('patchwork_quilt_bed'),
    'trophy_bronze': roomShipped('trophy_bronze'),
    'trophy_silver': roomShipped('trophy_silver'),
    'trophy_diamond': roomShipped('trophy_diamond'),
    'chest': roomShipped('chest'),
    'stove': roomShipped('stove'),
    'aquarium': roomShipped('aquarium'),
    'arcade_cabinet': roomShipped('arcade_cabinet'),
    'piano_upright': roomShipped('piano_upright'),
    'chess_table': roomShipped('chess_table'),
    'card_table': roomShipped('card_table'),
    'gummi_table': roomShipped('gummi_table'),
    'dining_table': roomShipped('dining_table'),
    'desk_study': roomShipped('desk_study'),
    'pool_table': roomShipped('pool_table'),
    'bath_sink': roomShipped('bath_sink'),
    'kitchen_microwave': roomShipped('kitchen_microwave'),
    'kitchen_counter': roomShipped('kitchen_counter'),
    'trophy_shelf': roomShipped('trophy_shelf'),
    // The flat pieces with something standing in their art (#4720, `FLAT_FURNITURE_3D`), one a
    // floor, rug or wall furniture id; the art order is `docs/art/flat-pieces-3d/README.md`. Not in
    // `ROOM_MODEL_FURNITURE`: the room and the yard look a slot up for object and surface rows only,
    // so these stand nowhere until a view reads `flatModelSlot`.
    'picnic_blanket': placeholder('picnic_blanket'),
    'flowerbed': placeholder('flowerbed'),
    'weeds_clover': placeholder('weeds_clover'),
    'fairy_ring': placeholder('fairy_ring'),
    'cushion': placeholder('cushion'),
    'pokeball_cushion': placeholder('pokeball_cushion'),
    'yarn_cushion': placeholder('yarn_cushion'),
    'wall_plant_shelf': placeholder('wall_plant_shelf'),
    'explorer_bag': placeholder('explorer_bag'),
    'festival_wind_chime': placeholder('festival_wind_chime'),
    // Hearthside Kitchen (2026-11-24, docs/art/furniture-sets-2026-11/art-order/hearth.json): its
    // standing and surface pieces (in `ROOM_MODEL_FURNITURE`), then its wall pieces with a model
    // of their own (`FLAT_FURNITURE_3D`'s `ownModel`), all thirteen published as tiers.
    'hearth_sink': roomShipped('hearth_sink'),
    'hearth_counter_drawers': roomShipped('hearth_counter_drawers'),
    'hearth_counter_corner': roomShipped('hearth_counter_corner'),
    'hearth_work_table': roomShipped('hearth_work_table'),
    'hearth_cupboard': roomShipped('hearth_cupboard'),
    'hearth_chair': roomShipped('hearth_chair'),
    'hearth_cutting_board': roomShipped('hearth_cutting_board'),
    'hearth_crock_set': roomShipped('hearth_crock_set'),
    'hearth_chimney_hood': roomShipped('hearth_chimney_hood'),
    'hearth_wall_cabinet': roomShipped('hearth_wall_cabinet'),
    'hearth_spice_shelf': roomShipped('hearth_spice_shelf'),
    'hearth_pot_rack': roomShipped('hearth_pot_rack'),
    'hearth_hanging_lamp': roomShipped('hearth_hanging_lamp'),
    // Brookstone Washroom (2026-11-24, docs/art/furniture-sets-2026-11/art-order/brook.json): its
    // standing and surface pieces (in `ROOM_MODEL_FURNITURE`), then its two wall pieces with a model
    // of their own (`FLAT_FURNITURE_3D`'s `ownModel`), all eight published as tiers.
    'brook_tub_screen': roomShipped('brook_tub_screen'),
    'brook_water_heater': roomShipped('brook_water_heater'),
    'brook_stone_stool': roomShipped('brook_stone_stool'),
    'brook_linen_cupboard': roomShipped('brook_linen_cupboard'),
    'brook_bench': roomShipped('brook_bench'),
    'brook_soap_dish': roomShipped('brook_soap_dish'),
    'brook_wall_shelf': roomShipped('brook_wall_shelf'),
    'brook_sconce': roomShipped('brook_sconce'),
    // Chartroom Study (2026-11-24, docs/art/furniture-sets-2026-11/art-order/chart.json): its
    // standing and surface pieces (in `ROOM_MODEL_FURNITURE`), then its wall piece with a model
    // of its own (`FLAT_FURNITURE_3D`'s `ownModel`), all seven published as tiers.
    'chart_captain_chair': roomShipped('chart_captain_chair'),
    'chart_map_table': roomShipped('chart_map_table'),
    'chart_map_chest': roomShipped('chart_map_chest'),
    'chart_bookcase_corner': roomShipped('chart_bookcase_corner'),
    'chart_spyglass': roomShipped('chart_spyglass'),
    'chart_inkstand': roomShipped('chart_inkstand'),
    'chart_ship_lantern': roomShipped('chart_ship_lantern'),
    // Snug Burrow (2026-11-24, docs/art/furniture-sets-2026-11/art-order/burrow.json): its
    // standing and surface pieces (in `ROOM_MODEL_FURNITURE`), then its rug cushion and wall
    // pieces with a model of their own (`FLAT_FURNITURE_3D`'s `ownModel`), all nine published
    // as tiers. Its curtains are a thin wall panel and have no model.
    'burrow_nightstand': roomShipped('burrow_nightstand'),
    'burrow_bed_bench': roomShipped('burrow_bed_bench'),
    'burrow_chair': roomShipped('burrow_chair'),
    'burrow_bedside_clock': roomShipped('burrow_bedside_clock'),
    'burrow_book_stack': roomShipped('burrow_book_stack'),
    'burrow_floor_cushion': roomShipped('burrow_floor_cushion'),
    'burrow_headboard_shelf': roomShipped('burrow_headboard_shelf'),
    'burrow_peg_rail': roomShipped('burrow_peg_rail'),
    'burrow_wall_sconce': roomShipped('burrow_wall_sconce'),
    // Emberglow Parlor (2026-11-24, docs/art/furniture-sets-2026-11/art-order/ember.json): its
    // standing and surface pieces (in `ROOM_MODEL_FURNITURE`), then its floor cushion and its
    // two wall pieces with a model of their own (`FLAT_FURNITURE_3D`'s `ownModel`), all eight
    // published as tiers.
    'ember_log_hoop': roomShipped('ember_log_hoop'),
    'ember_side_table': roomShipped('ember_side_table'),
    'ember_piano_bench': roomShipped('ember_piano_bench'),
    'ember_floor_lamp': roomShipped('ember_floor_lamp'),
    'ember_photo_frames': roomShipped('ember_photo_frames'),
    'ember_floor_cushion': roomShipped('ember_floor_cushion'),
    'ember_chimney_breast': roomShipped('ember_chimney_breast'),
    'ember_sconce': roomShipped('ember_sconce'),
    // The landscape (#3519), one a kind (`SCENERY_KINDS`): the pilot's Tripo
    // models, sized by their longest side in world units (a yard cell is 0.5).
    'scenery_conifer_a': scenery('conifer_a', 3.6, 0.5),
    'scenery_conifer_c': scenery('conifer_c', 3.0, 0.486),
    'scenery_pine_small': scenery('pine_small', 2.0, 0.5),
    'scenery_bush_round': scenery('bush_round', 1.1, 0.436),
    'scenery_bush_leafy': scenery('bush_leafy', 1.2, 0.425),
    'scenery_flower_bush': scenery('flower_bush', 1.0, 0.351),
    'scenery_fern': scenery('fern', 0.8, 0.365),
    'scenery_grass_clump': scenery('grass_clump', 0.55, 0.5),
    'scenery_mushroom_cluster': scenery('mushroom_cluster', 0.5, 0.5),
    'scenery_rock_mossy_a': scenery('rock_mossy_a', 0.9, 0.416),
    'scenery_rock_mossy_b': scenery('rock_mossy_b', 1.3, 0.083),
    'scenery_boulder': scenery('boulder', 1.7, 0.334),
    'scenery_log_fallen': scenery('log_fallen', 2.2, 0.302),
    'scenery_stump_small': scenery('stump_small', 0.75, 0.27),
    'scenery_torch_post': scenery('torch_post', 1.5, 0.5),
    // Every other camp's own (doc 67 §14.3, Tripo 2026-11-05, staged in
    // `~/pokemon-assets/pipeline/staging-camps-2026-11/models/`): the sizes
    // are §14.3's, the bases read off the desktop tiers.
    'scenery_spring_ledge': scenery('spring_ledge', 6, 0.274),
    'scenery_spring_boulder': scenery('spring_boulder', 2, 0.394),
    'scenery_spring_crystal': scenery('spring_crystal', 1.5, 0.439),
    'scenery_ice_pillar': scenery('ice_pillar', 2.5, 0.5),
    'scenery_ice_arch': scenery('ice_arch', 4, 0.41),
    'scenery_snowflake_dais': scenery('snowflake_dais', 3, 0.027),
    'scenery_snow_rock': scenery('snow_rock', 1.2, 0.337),
    'scenery_gracidea_stump': scenery('gracidea_stump', 3, 0.311),
    'scenery_garden_boulder': scenery('garden_boulder', 1.5, 0.499),
    'scenery_rail_fence': scenery('rail_fence', 2, 0.281),
    'scenery_cliff_rocks': scenery('cliff_rocks', 1.5, 0.281),
    'scenery_plank_bridge': scenery('plank_bridge', 3.5, 0.147),
    'scenery_dead_tree': scenery('dead_tree', 2, 0.499),
    'scenery_red_rocks': scenery('red_rocks', 1.2, 0.349),
    'scenery_mesa_wall': scenery('mesa_wall', 4, 0.249),
    'scenery_canyon_shrub': scenery('canyon_shrub', 1, 0.356),
    'scenery_cave_boulder': scenery('cave_boulder', 1.5, 0.318),
    'scenery_cave_mouth': scenery('cave_mouth', 6, 0.228),
    // Whiscash Pond's lake (doc 44 §13): sized in lake units, the Tripo set shipped 2026-11-20.
    'lake_jetty': shipped('lake_jetty', LAKE_MODEL_SIZES.lake_jetty, 0.157),
    'lake_mooring_post': shipped('lake_mooring_post', LAKE_MODEL_SIZES.lake_mooring_post, 0.500),
    'lake_reeds_a': shipped('lake_reeds_a', LAKE_MODEL_SIZES.lake_reeds_a, 0.500),
    'lake_reeds_b': shipped('lake_reeds_b', LAKE_MODEL_SIZES.lake_reeds_b, 0.464),
    'lake_lily_pads': shipped('lake_lily_pads', LAKE_MODEL_SIZES.lake_lily_pads, 0.078),
    'lake_pebbles': shipped('lake_pebbles', LAKE_MODEL_SIZES.lake_pebbles, 0.200),
    'lake_driftwood': shipped('lake_driftwood', LAKE_MODEL_SIZES.lake_driftwood, 0.221),
    'lake_tackle_box': shipped('lake_tackle_box', LAKE_MODEL_SIZES.lake_tackle_box, 0.485),
    'lake_bait_bucket': shipped('lake_bait_bucket', LAKE_MODEL_SIZES.lake_bait_bucket, 0.500),
    'lake_signboard': shipped('lake_signboard', LAKE_MODEL_SIZES.lake_signboard, 0.500),
} as const satisfies Readonly<Record<string, ModelRow>>;

// The art reset's preview candidates, on a developer's page only (`art-preview.ts`): drawn as their files have them.
for (const id of artPreview().ids) {
    const row = (MODEL_REGISTRY as Readonly<Record<string, ModelRow>>)[id];
    if (row) Object.assign(row, { scale: 1, yOffset: 0, frontYaw: 0, authored: true });
}

// The pack flowers' rows, where they stand (`pack-flowers.config.ts`).
if (packFlowers()) {
    for (const species of FLOWER_SPECIES) {
        for (const stage of [...FLOWER_STAGE_LADDER, 'wilted'] as const) {
            const id = packFlowerModelId(species, stage);
            if (id) Object.assign(MODEL_REGISTRY, { [id]: packFlowerRow(id) satisfies ModelRow });
        }
    }
}

export type ModelId = keyof typeof MODEL_REGISTRY;

export const MODEL_IDS = Object.keys(MODEL_REGISTRY) as readonly ModelId[];

/**
 * The indoor-only furniture rows with a slot of their own (owner 2026-11-04:
 * the room in 3D, its pieces as models). A room piece stands as a model when
 * `roomModelId` finds it a row: one of these, or an outdoor row's yard slot.
 */
export const ROOM_MODEL_FURNITURE: readonly string[] = [
    'bed', 'table', 'chair_wood', 'lamp', 'bookshelf', 'stump_chair_indoors', 'stump_table_indoors', 'storage_box',
    'punching_bag', 'fireplace', 'beach_shell_lamp', 'cottage_acorn_lamp', 'crystal_stool', 'explorer_compass',
    'explorer_globe', 'explorer_scrolls', 'extra_bookcase_tall', 'extra_fireplace_tools', 'extra_globe_blue',
    'extra_grandfather_clock', 'extra_grandfather_clock_2', 'extra_rug_rolled', 'extra_side_table_lamp',
    'extra_wardrobe_small', 'festival_daruma', 'music_drum', 'music_gramophone', 'music_guitar', 'music_harp',
    'music_stand', 'music_violin', 'pokeball_bin', 'pokeball_lamp', 'pokeball_stool', 'spooky_candelabra',
    'spooky_crystal_ball', 'spooky_ghost_lamp', 'tech_lava_lamp', 'tech_pc', 'tech_speaker', 'tech_tv',
    'toys_ball_pit', 'toys_blocks', 'toys_plush', 'toys_train', 'winter_cocoa', 'winter_present', 'doll_bulbasaur',
    'doll_charmander', 'doll_squirtle', 'doll_eevee', 'doll_jigglypuff', 'doll_togepi', 'doll_psyduck', 'doll_mudkip',
    'bath_rubber_duck', 'kitchen_stove_small', 'kitchen_fridge', 'glass_lamp', 'trophy_gold', 'trophy_master',
    'treasure_chest_deluxe', 'gummi_jar_shelf', 'cafe_juice_press', 'chair_soft', 'bathtub',
    'bed_double', 'bunk_bed', 'kotatsu', 'sofa_cozy', 'extra_armchair_leather', 'toys_rocking_horse', 'bath_toilet',
    'snorlax_beanbag', 'bed_canopy', 'spinning_wheel', 'loom', 'sewing_machine', 'patchwork_quilt_bed',
    'trophy_bronze', 'trophy_silver', 'trophy_diamond', 'chest', 'stove', 'aquarium', 'arcade_cabinet',
    'piano_upright', 'chess_table', 'card_table', 'gummi_table', 'dining_table', 'desk_study', 'pool_table',
    'bath_sink', 'kitchen_microwave', 'kitchen_counter', 'trophy_shelf', 'bookcase_wide', 'dresser',
    'wardrobe_closet', 'extra_desk_writing', 'extra_dresser_small', 'extra_fireplace_small', 'pokeball_shelf',
    'plank_shelf',
    // The surface pieces: they stand on a host's top, not the floor. A surface piece's slot is its
    // own id wherever it may go, so the candle, which goes in the yard too, keeps this one there.
    'candle', 'vase', 'teaset', 'cafe_bread_basket', 'cafe_cake_stand', 'cafe_coffee_machine', 'cafe_cup_stack', 'crystal_geode',
    'crystal_lamp', 'crystal_vase', 'extra_teapot', 'tech_console', 'tech_radio', 'bouquet_vase', 'bouquet_wrapped',
    // Hearthside Kitchen's standing and surface pieces.
    'hearth_sink', 'hearth_counter_drawers', 'hearth_counter_corner', 'hearth_work_table', 'hearth_cupboard',
    'hearth_chair', 'hearth_cutting_board', 'hearth_crock_set',
    // Brookstone Washroom's standing and surface pieces.
    'brook_tub_screen', 'brook_water_heater', 'brook_stone_stool', 'brook_linen_cupboard', 'brook_bench',
    'brook_soap_dish',
    // Chartroom Study's standing and surface pieces.
    'chart_captain_chair', 'chart_map_table', 'chart_map_chest', 'chart_bookcase_corner', 'chart_spyglass', 'chart_inkstand',
    // Snug Burrow's standing and surface pieces.
    'burrow_nightstand', 'burrow_bed_bench', 'burrow_chair', 'burrow_bedside_clock', 'burrow_book_stack',
    // Emberglow Parlor's standing and surface pieces.
    'ember_log_hoop', 'ember_side_table', 'ember_piano_bench', 'ember_floor_lamp', 'ember_photo_frames',
];

/** A placed room piece's slot (its furniture id, as the yard's are), or null when it has none. */
export function roomModelId(furnitureId: string): ModelId | null {
    return Object.prototype.hasOwnProperty.call(MODEL_REGISTRY, furnitureId) ? furnitureId as ModelId : null;
}

/** A structure's slot, by house id (`HouseDef.id`): `house_<structure>`. */
export function houseModelId(structure: string): string {
    return `house_${structure}`;
}

/**
 * A standing yard piece's slot: its furniture id itself, as the pilot's
 * files are named (`models/bench.glb`, `models/campfire.glb`).
 */
export function yardModelId(furnitureId: string): string {
    return furnitureId;
}

/**
 * A flower bed's slot at one stage of its look (`flowerLook().stage`, art
 * order §3): the shared `flower_seed` or `flower_sprout`, and the species'
 * `flower_<species>_bloom` for a bud, a bloom or a wilt. The camp renderer
 * poses the bloom model for the other two (its `head` node scaled down for a
 * bud, tipped forward for a wilt) and tints its `petals` mesh. Where the
 * pack flowers stand it is their slot (`packFlowerModelId`).
 */
export function flowerModelId(species: FlowerSpecies, stage: FlowerStage): string {
    const pack = packFlowers() ? packFlowerModelId(species, stage) : null;
    if (pack) return pack;
    if (stage === 'seed' || stage === 'sprout') return `flower_${stage}`;
    return `flower_${species}_bloom`;
}

/** A crop bed's slot at one stage (`asCrop().state.stage`): `crop_<crop>_<stage>`. */
export function cropModelId(crop: CropId, stage: FlowerStage): string {
    return `crop_${crop}_${stage}`;
}

/**
 * Each camp's landscape models, by camp (#3519, doc 67 §5.1 and §14): a
 * camp's authored scenery (`CAMP_SCENERY`) may stand only its own kinds, so
 * the Snow never borrows the Forest's mossy log and each camp reads as
 * itself. The Forest's 15 are the pilot's; the rest are §14.3's.
 */
export const CAMP_SCENERY_KINDS = {
    forest: [
        'conifer_a', 'conifer_c', 'pine_small', 'bush_round', 'bush_leafy', 'flower_bush', 'fern', 'grass_clump',
        'mushroom_cluster', 'rock_mossy_a', 'rock_mossy_b', 'boulder', 'log_fallen', 'stump_small', 'torch_post',
    ],
    cavestop: ['cave_boulder', 'cave_mouth'],
    spring: ['spring_ledge', 'spring_boulder', 'spring_crystal'],
    snow: ['ice_pillar', 'ice_arch', 'snowflake_dais', 'snow_rock'],
    garden: ['gracidea_stump', 'garden_boulder'],
    cliff: ['rail_fence', 'cliff_rocks'],
    canyon: ['plank_bridge', 'dead_tree', 'red_rocks', 'mesa_wall', 'canyon_shrub'],
} as const satisfies Readonly<Record<CampId, readonly string[]>>;

/** A camp's own landscape kinds. */
export type CampSceneryKind<C extends CampId> = (typeof CAMP_SCENERY_KINDS)[C][number];

/** Every landscape model, each a `scenery_<kind>` slot. */
export const SCENERY_KINDS: readonly SceneryKind[] = Object.values(CAMP_SCENERY_KINDS).flat();

export type SceneryKind = CampSceneryKind<CampId>;

/** A landscape model's slot: `scenery_<kind>`. */
export function sceneryModelId(kind: SceneryKind): `scenery_${SceneryKind}` {
    return `scenery_${kind}`;
}

/** A ground pickup's slot, by its material's item id: `pickup_<itemId>`. */
export function pickupModelId(itemId: string): string {
    return `pickup_${itemId}`;
}

/**
 * Does this furniture row stand in a yard as a model of its own? An
 * outdoor row on the object layer: a floor or rug row is a decal flat on
 * the ground, and a flower or crop bed has its stage's slot instead.
 */
export function hasYardModel(def: Pick<FurnitureDef, 'id' | 'layer' | 'outdoors' | 'yardOnly'>): boolean {
    return (def.outdoors === true || def.yardOnly === true) && def.layer === 'object' && !isFlowerRow(def.id) && !cropOf(def.id);
}

/** Every flower stage a slot exists for: the ladder and the wilt. */
export const FLOWER_MODEL_STAGES: readonly FlowerStage[] = [...FLOWER_STAGE_LADDER, 'wilted'];

/** The flower and crop families' ids, each once, for the spec's completeness check. */
export function gardenModelIds(): string[] {
    return [...new Set([
        ...FLOWER_SPECIES.flatMap(species => FLOWER_MODEL_STAGES.map(stage => flowerModelId(species, stage))),
        ...(Object.keys(CROPS) as CropId[]).flatMap(crop => FLOWER_STAGE_LADDER.map(stage => cropModelId(crop, stage))),
    ])];
}
