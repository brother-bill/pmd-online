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
     * The tiers there are, for a tiered row whose files the CDN's manifest
     * does not speak for: they came in one upload with the art packs, so no
     * other is asked for, and none is checked for before it is fetched.
     */
    readonly tiers?: readonly ModelTier[];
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
    'sign_crossroads': shipped('sign_crossroads', 1.75, 0.5),
    'plant_leafy': shipped('plant_leafy', 0.62, 0.499),
    'crate': shipped('crate', 0.75, 0.433),
    'barrel': shipped('barrel', 0.55, 0.447),
    'bench': shipped('bench', 1.19, 0.289),
    'mailbox': shipped('mailbox', 0.86, 0.5),
    'lantern_paper': shipped('lantern_paper', 0.89, 0.5),
    'lantern_stone': shipped('lantern_stone', 0.86, 0.5),
    // Sudowoodo's stand on the base (owner playtest 2026-11-21, `wares-stall.ts`), generated by the
    // operator (Tripo, 2026-11-22): a low open counter (pots, seed sacks, saplings) and two tall poles
    // holding leaf pennants and a hanging sign, nothing behind it. Its longest side is the counter's
    // width; at 1.6 the counter top (about 27% of its height) stands at Sudowoodo's waist and the
    // counter is as wide as the stall's 48 px solid box. Base `-min.y` 0.483, off the desktop tier.
    'sudowoodo_stand': shipped('sudowoodo_stand', 1.6, 0.483),
    'crafting_table': shipped('crafting_table', 0.69, 0.373),
    'iron_lantern': shipped('iron_lantern', 0.69, 0.499),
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
    // The surface pieces (owner 2026-11-20: "the candle in my base is still 2D"): what stands on a table top.
    'candle': roomShipped('candle'),
    'vase': roomShipped('vase'),
    'teaset': roomShipped('teaset'),
    // The flat pieces with something standing in their art (#4720, `FLAT_FURNITURE_3D`), one a
    // floor, rug or wall furniture id; the art order is `docs/art/flat-pieces-3d/README.md`. Not in
    // `ROOM_MODEL_FURNITURE`: the room and the yard look a slot up for object and surface rows only,
    // so these stand nowhere until a view reads `flatModelSlot`.
    'flowerbed': placeholder('flowerbed'),
    'weeds_clover': placeholder('weeds_clover'),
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
    'scenery_rail_fence': scenery('rail_fence', 2, 0.281),
    'scenery_cliff_rocks': scenery('cliff_rocks', 1.5, 0.281),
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
    'bed', 'table', 'chair_wood', 'lamp', 'bookshelf',
    // The surface pieces: they stand on a host's top, not the floor. A surface piece's slot is its
    // own id wherever it may go, so the candle, which goes in the yard too, keeps this one there.
    'candle', 'vase', 'teaset',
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
 * the Cave Stop never borrows the Forest's mossy log and each camp reads as
 * itself. The Forest's 15 are the pilot's; the rest are §14.3's.
 */
export const CAMP_SCENERY_KINDS = {
    forest: [
        'conifer_a', 'conifer_c', 'pine_small', 'bush_round', 'bush_leafy', 'flower_bush', 'fern', 'grass_clump',
        'mushroom_cluster', 'rock_mossy_a', 'rock_mossy_b', 'boulder', 'log_fallen', 'stump_small', 'torch_post',
    ],
    cavestop: ['cave_boulder', 'cave_mouth'],
    spring: ['spring_ledge', 'spring_boulder', 'spring_crystal'],
    cliff: ['rail_fence', 'cliff_rocks'],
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
