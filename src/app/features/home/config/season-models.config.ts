import { MODEL_REGISTRY, type ModelRow } from '../../../shared/config/model-registry';
import { PACKS_URL } from '../../../shared/config/pack-assets';
import { DECOR_SIZE } from './camp-season-decor.config';
import { PACK_HOUSES } from './pack-houses.config';
import type { CampSeason } from '../../../shared/config/pack-seasons.config';

/** The model that carries a season's trees, bushes, ferns and rocks, one named slot each. */
export const SEASON_FOLIAGE_MODEL = 'season_foliage';

/** The landscaping that changes with the season: each file fits inside the slot's own model. */
const SEASONAL_SCENERY = [
    'conifer_a', 'conifer_c', 'pine_small', 'bush_round', 'bush_leafy', 'flower_bush', 'fern', 'grass_clump',
    'mushroom_cluster', 'rock_mossy_a', 'rock_mossy_b', 'boulder', 'log_fallen', 'stump_small',
].map(kind => `scenery_${kind}`);

/** The same all year round. */
const ALWAYS = ['scenery_torch_post', 'house_tent', 'house_house', 'house_hut', 'house_dome'];

/** Each camp's own landmarks, its road sign, Sudowoodo's stall and what lies on the ground: the same in every season and every camp. */
const CAMP = [
    'sign_crossroads', 'sudowoodo_stand', 'pickup_wood', 'pickup_twigs', 'pickup_plant_fiber',
    ...[
        'cave_mouth', 'cave_boulder', 'spring_ledge', 'spring_boulder', 'spring_crystal', 'ice_arch', 'ice_pillar', 'snow_rock', 'snowflake_dais',
        'gracidea_stump', 'garden_boulder', 'rail_fence', 'cliff_rocks', 'plank_bridge', 'dead_tree', 'red_rocks', 'mesa_wall', 'canyon_shrub',
    ].map(kind => `scenery_${kind}`),
];

function seasonRow(folder: string, id: string, row: ModelRow | undefined): ModelRow {
    return { ...(row ?? { scale: 1, yOffset: 0 }), path: `${PACKS_URL}nature/season/${folder}/${id}.glb`, status: 'shipped', tiered: true, frontYaw: 0 };
}

/** The scenes a season stands round a camp (`camp-season-decor.config.ts`): each file at its own size, its foot on the ground. */
export const decorModelId = (id: string): string => `decor_${id}`;
const DECOR = Object.fromEntries(Object.keys(DECOR_SIZE).map(id => [decorModelId(id), seasonRow('decor', id, undefined)]));

/** A laid-out camp's pieces, every model in the one file (`camp-layouts/`). */
export const campLayoutRow = (terrain: string): ModelRow => seasonRow('camp', `${terrain}_layout`, undefined);

/** The rows with the pack's own house, sign, stall and landmarks: all a camp with no season changes. */
export function campRegistry(base: Readonly<Record<string, ModelRow>> = MODEL_REGISTRY): Readonly<Record<string, ModelRow>> {
    return {
        ...base,
        ...Object.fromEntries(ALWAYS.map(id => [id, seasonRow('all', id, base[id])])),
        ...Object.fromEntries(Object.entries(PACK_HOUSES).map(([id, { size, middle }]) => [id, { ...seasonRow('all', id, undefined), scale: size, yOffset: middle }])),
        ...Object.fromEntries(CAMP.map(id => [id, seasonRow('camp', id, base[id])])),
        ...DECOR,
    };
}

/** The model rows with the season's files in the slots they take over; `base` for every other. */
export function seasonRegistry(season: CampSeason, base: Readonly<Record<string, ModelRow>> = MODEL_REGISTRY): Readonly<Record<string, ModelRow>> {
    return {
        ...campRegistry(base),
        ...Object.fromEntries(SEASONAL_SCENERY.map(id => [id, seasonRow(season, id, base[id])])),
        [SEASON_FOLIAGE_MODEL]: seasonRow(season, SEASON_FOLIAGE_MODEL, undefined),
    };
}

/** Whiscash Pond's jetty, its props and its water plants: each fits the size of the model it takes over, all year (`tools/lake-tiers.mjs`). */
const POND = [
    'lake_jetty', 'lake_mooring_post', 'lake_reeds_a', 'lake_reeds_b', 'lake_lily_pads', 'lake_pebbles', 'lake_driftwood',
    'lake_tackle_box', 'lake_bait_bucket', 'lake_signboard', 'bench', 'crate', 'barrel', 'iron_lantern',
];

/** The season's rows and the pond's own; only the pond reads them, so a crate anywhere else stays itself. */
export function pondRegistry(season: CampSeason, base: Readonly<Record<string, ModelRow>> = MODEL_REGISTRY): Readonly<Record<string, ModelRow>> {
    return { ...seasonRegistry(season, base), ...Object.fromEntries(POND.map(id => [id, seasonRow('pond', id, base[id])])) };
}
