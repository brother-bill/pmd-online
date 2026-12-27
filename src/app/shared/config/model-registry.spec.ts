import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { CAMP_PICKUP_ITEMS } from './camp/camp-pickups.config';
import { FLAT_FURNITURE_3D } from './flat-furniture-3d.config';
import { FLOWER_SPECIES } from './flower-genetics';
import { FURNITURE_REGISTRY } from './furniture-registry';
import { heroHouseFor, HOUSES } from './home/house-registry';
import { STARTER_HOME_THEMES, type StarterHomeTheme } from './home/starter-home.config';
import { CAMPS } from './terrain-registry';
import {
    CAMP_SCENERY_KINDS,
    flowerModelId,
    gardenModelIds,
    hasYardModel,
    houseModelId,
    LAKE_MODEL_IDS,
    LAKE_MODEL_SIZES,
    MODEL_IDS,
    MODEL_REGISTRY,
    modelFilePath,
    pickupModelId,
    ROOM_MODEL_FURNITURE,
    roomModelId,
    SCENERY_KINDS,
    sceneryModelId,
    yardModelId,
    type ModelRow,
} from './model-registry';

/**
 * A model reaches players only with its credit row: a shipped row must have
 * a `kind: "model"` row at the same path in `manual.json`, which the Credits
 * screen and the wiki's download both read (`docs/asset-attribution.md`).
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'public/asset-attribution/manual.json')))!;

interface ManualRecord {
    readonly assets: readonly { readonly path: string; readonly kind: string }[];
}

const manual = JSON.parse(readFileSync(join(APP_ROOT, 'public/asset-attribution/manual.json'), 'utf8')) as ManualRecord;

/** Every shipped row without a `kind: "model"` credit row at its path. */
function uncredited(registry: Readonly<Record<string, ModelRow>>, record: ManualRecord): string[] {
    const credited = new Set(record.assets.filter(asset => asset.kind === 'model').map(asset => asset.path));
    return Object.entries(registry)
        .filter(([, row]) => row.status === 'shipped' && !credited.has(row.path))
        .map(([id]) => id);
}

describe('MODEL_REGISTRY', () => {
    it('every shipped model has a kind: "model" row in manual.json', () => {
        expect(uncredited(MODEL_REGISTRY, manual)).toEqual([]);
    });

    it('the credit check catches a shipped row with no credit, or one credited under another kind', () => {
        const shipped: ModelRow = { path: 'models/tree.glb', scale: 1, yOffset: 0, status: 'shipped' };
        const registry = { tree: shipped, rock: { ...shipped, path: 'models/rock.glb', status: 'placeholder' as const } };
        expect(uncredited(registry, { assets: [] })).toEqual(['tree']);
        expect(uncredited(registry, { assets: [{ path: 'models/tree.glb', kind: 'art' }] })).toEqual(['tree']);
        expect(uncredited(registry, { assets: [{ path: 'models/tree.glb', kind: 'model' }] })).toEqual([]);
    });

    it('turns a file only by whole quarter turns, a quarter at most either way, and names the turn only where one is needed', () => {
        const turned = Object.entries(MODEL_REGISTRY as Readonly<Record<string, ModelRow>>).filter(([, row]) => row.frontYaw !== undefined);
        for (const [id, row] of turned) {
            const quarters = row.frontYaw! / (Math.PI / 2);
            expect(Math.abs(quarters - Math.round(quarters)), id).toBeLessThan(1e-9);
            expect(Math.abs(quarters), id).toBeLessThanOrEqual(1);
            expect(row.frontYaw, id).not.toBe(0);
        }
        // Rendered from each side on 2026-11-24 (every structure's desktop tier): the plain
        // house's file has its door on +X; the dome, the hut, every starter tent and every hero
        // house already face +Z. A re-export facing +Z drops its row's turn.
        expect(turned.map(([id]) => id)).toEqual(['house_house']);
        expect(MODEL_REGISTRY.house_house.frontYaw).toBe(-Math.PI / 2);
    });

    it('a model row in manual.json names a registry row', () => {
        const paths = new Set(MODEL_IDS.map(id => MODEL_REGISTRY[id].path));
        const strays = manual.assets.filter(asset => asset.kind === 'model' && !paths.has(asset.path));
        expect(strays).toEqual([]);
    });

    it.each(MODEL_IDS)('%s lives at models/<id>.glb with a usable scale and lift', id => {
        const row: ModelRow = MODEL_REGISTRY[id];
        expect(row.path).toBe(`models/${id}.glb`);
        expect(id).toMatch(/^[a-z0-9]+([-_][a-z0-9]+)*$/);
        expect(Number.isFinite(row.scale) && row.scale > 0).toBe(true);
        expect(Number.isFinite(row.yOffset)).toBe(true);
        expect(['placeholder', 'shipped']).toContain(row.status);
    });
});

describe('modelFilePath', () => {
    const row: ModelRow = { path: 'models/house_house.glb', scale: 1, yOffset: 0, status: 'shipped' };

    it('is the one file at the row\'s path for an untiered row, whatever the tier', () => {
        expect(modelFilePath(row, 'phone')).toBe('models/house_house.glb');
        expect(modelFilePath(row, 'high')).toBe('models/house_house.glb');
    });

    it('is the tier\'s file beside the path for a tiered row (the pilot\'s `<id>.<tier>.glb`)', () => {
        const tiered = { ...row, tiered: true };
        expect(modelFilePath(tiered, 'phone')).toBe('models/house_house.phone.glb');
        expect(modelFilePath(tiered, 'desktop')).toBe('models/house_house.desktop.glb');
        expect(modelFilePath(tiered, 'high')).toBe('models/house_house.high.glb');
    });
});

/**
 * The camp's prop slots (#3303, steps 5 and 6), one family a registry: a
 * structure, a standing yard row, a flower or crop bed at each stage, a
 * pickup's material. A new row in one of those registries fails here until
 * its slot is written — one `placeholder('<id>')` line, which draws today's
 * picture until a model ships.
 */
describe('MODEL_REGISTRY — the camp\'s prop slots', () => {
    const ids = new Set<string>(MODEL_IDS);
    const families: Record<string, readonly string[]> = {
        house: HOUSES.map(house => houseModelId(house.id)),
        yard: Object.values(FURNITURE_REGISTRY).filter(hasYardModel).map(def => yardModelId(def.id)),
        garden: gardenModelIds(),
        pickup: CAMP_PICKUP_ITEMS.map(pickupModelId),
        room: ROOM_MODEL_FURNITURE,
        scenery: SCENERY_KINDS.map(sceneryModelId),
        // Whiscash Pond's own (doc 44 §13): no registry of its own, the lake's list is the family.
        lake: LAKE_MODEL_IDS,
        // Sudowoodo's stand on the base (owner playtest 2026-11-21, `WARES_STALL_MODEL`): one camp station, its own family.
        stall: ['sudowoodo_stand'],
        // The flat pieces with something standing in their art (#4720): each slot named by its own
        // furniture id. A row borrowing another family's slot (the weeds' grass clump) is that family's.
        flat: Object.entries(FLAT_FURNITURE_3D).flatMap(([id, entry]) => entry.kind === 'model' && entry.modelId === id ? [id] : []),
    };

    it.each(Object.keys(families))('every %s slot has its row', family => {
        expect(families[family].length).toBeGreaterThan(0);
        expect(families[family].filter(id => !ids.has(id))).toEqual([]);
    });

    it('names nothing a registry does not: every row is the forest\'s set dressing or one of those families', () => {
        const known = new Set([...Object.values(families).flat(), 'forest-tree', 'forest-stump', 'forest-rock', 'camp-fire']);
        expect(MODEL_IDS.filter(id => !known.has(id))).toEqual([]);
    });

    it('no two families share an id: a yard row named like a structure\'s slot would draw one for the other', () => {
        const all = Object.values(families).flat();
        expect(all.length).toBe(new Set(all).size);
    });

    it('ships every hero house\'s model at the plain house\'s size on its measured base (#2474)', () => {
        // The operator's measurements (2026-11-10): the plain house's size, each base `-min.y` off the desktop tier.
        const bases: Record<StarterHomeTheme, number> = {
            bulbasaur: 0.5, charmander: 0.5, squirtle: 0.371, pikachu: 0.473, chikorita: 0.5, cyndaquil: 0.499,
            totodile: 0.447, treecko: 0.498, torchic: 0.5, mudkip: 0.434, turtwig: 0.497, chimchar: 0.352,
            piplup: 0.457, shinx: 0.496, riolu: 0.447, phanpy: 0.377,
        };
        expect(Object.keys(bases)).toEqual(STARTER_HOME_THEMES);
        expect(MODEL_IDS.filter(id => /^house_h1s\d+$/.test(id))).toEqual(STARTER_HOME_THEMES.map(theme => houseModelId(heroHouseFor(theme).id)));
        for (const theme of STARTER_HOME_THEMES) {
            const id = houseModelId(heroHouseFor(theme).id);
            const row: ModelRow = MODEL_REGISTRY[id as keyof typeof MODEL_REGISTRY];
            expect(row).toEqual({
                path: `models/${id}.glb`,
                scale: MODEL_REGISTRY.house_house.scale,
                yOffset: Math.round(bases[theme] * 3 * 1000) / 1000,
                status: 'shipped',
                tiered: true,
            });
        }
        expect(MODEL_REGISTRY.house_h1s02.path).toBe('models/house_h1s02.glb');
    });

    it('names a standing yard row\'s slot by its furniture id, as the pilot\'s files are (`models/bench.glb`)', () => {
        expect(MODEL_REGISTRY.bench.path).toBe('models/bench.glb');
        expect(MODEL_REGISTRY.house_house.path).toBe('models/house_house.glb');
        expect(MODEL_REGISTRY.pickup_wood.path).toBe('models/pickup_wood.glb');
    });

    it('a room slot is an indoor-only object or surface row, and an outdoor row in a room uses its yard slot', () => {
        for (const id of ROOM_MODEL_FURNITURE) {
            const def = FURNITURE_REGISTRY[id];
            expect(['object', 'surface']).toContain(def?.layer);
            expect(hasYardModel(def)).toBe(false);
            expect(roomModelId(id)).toBe(id);
        }
        expect(roomModelId('barrel')).toBe('barrel');
        expect(roomModelId('rug_round')).toBeNull();
    });

    it('a flower stands as a shared seed or sprout, or its species\' bloom posed, and a crop has a slot per rung', () => {
        // Art order §3: 2 shared models and one bloom a species, never a slot a stage.
        expect(flowerModelId('daisy', 'seed')).toBe('flower_seed');
        expect(flowerModelId('lotus', 'sprout')).toBe('flower_sprout');
        for (const stage of ['bud', 'bloom', 'wilted'] as const) expect(flowerModelId('lily', stage)).toBe('flower_lily_bloom');
        const flowers = MODEL_IDS.filter(id => id.startsWith('flower_'));
        expect(flowers).toHaveLength(2 + FLOWER_SPECIES.length);
        expect(ids.has('flower_daisy_seed')).toBe(false);
        expect(ids.has('flower_lily_wilted')).toBe(false);
        expect(ids.has('crop_reviver_bloom')).toBe(true);
        expect(ids.has('crop_reviver_wilted')).toBe(false);
    });

    it('ships every flower model at half a unit a plant, standing on its own base (art order §3)', () => {
        for (const id of MODEL_IDS.filter(id => id.startsWith('flower_'))) {
            expect(MODEL_REGISTRY[id], id).toEqual({ path: `models/${id}.glb`, scale: 0.5, yOffset: 0, status: 'shipped', tiered: true });
        }
    });

    it('stands only outdoor object rows as models: a floor decal, a bed and an indoor row are not', () => {
        const def = (id: string) => FURNITURE_REGISTRY[id];
        expect(hasYardModel(def('campfire'))).toBe(true);
        expect(hasYardModel(def('flowerbed'))).toBe(false);
        expect(hasYardModel(def('flowers_town_1'))).toBe(false);
        expect(hasYardModel(def('crop_bed_reviver'))).toBe(false);
        expect(hasYardModel({ id: 'indoor', layer: 'object' })).toBe(false);
    });

    it('has a tiered landscape slot per camp model (#3519, doc 67 §14), sized, based and shipped', () => {
        for (const kind of SCENERY_KINDS) {
            const row: ModelRow = MODEL_REGISTRY[sceneryModelId(kind)];
            expect(row.path).toBe(`models/scenery_${kind}.glb`);
            expect(row.tiered).toBe(true);
            expect(row.scale).toBeGreaterThan(0);
            // A unit-cube master's base is at most half its side.
            expect(row.yOffset).toBeGreaterThan(0);
            expect(row.yOffset).toBeLessThanOrEqual(row.scale / 2);
        }
        expect(SCENERY_KINDS).toHaveLength(15 + 7);
        // One kind, one camp: no camp shares another's model.
        expect(new Set(SCENERY_KINDS).size).toBe(SCENERY_KINDS.length);
        expect(Object.keys(CAMP_SCENERY_KINDS).sort()).toEqual(CAMPS.map(camp => camp.id).sort());
        // All uploaded with their credit rows (2026-11-05).
        expect(SCENERY_KINDS.filter(kind => MODEL_REGISTRY[sceneryModelId(kind)].status !== 'shipped')).toEqual([]);
    });
});

describe('MODEL_REGISTRY — the lake\'s slots (doc 44 §13)', () => {
    it('has a tiered row per lake piece, at its size in lake units, measured once it ships', () => {
        // The operator's list: a model's longest side in lake units (1/24 a texel).
        expect(LAKE_MODEL_SIZES).toEqual({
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
        });
        expect(LAKE_MODEL_IDS).toEqual(Object.keys(LAKE_MODEL_SIZES));
        for (const id of LAKE_MODEL_IDS) {
            const row: ModelRow = MODEL_REGISTRY[id];
            expect(row, id).toMatchObject({ path: `models/${id}.glb`, scale: LAKE_MODEL_SIZES[id], tiered: true });
            // A placeholder's base is not measured yet; a shipped unit-cube master's is at most half its side.
            if (row.status === 'placeholder') expect(row.yOffset, id).toBe(0);
            else expect(row.yOffset > 0 && row.yOffset <= row.scale / 2, id).toBe(true);
        }
        expect(MODEL_IDS.filter(id => id.startsWith('lake_'))).toEqual([...LAKE_MODEL_IDS]);
    });
});

/**
 * A shipped row is a promise that its files are on the CDN. Before the
 * upload they are staged (`~/pokemon-assets/pipeline/staging-story-2026-11/models`);
 * where that folder is on this machine, every shipped tier must be in it
 * and in its `manifest.json`, so a row never ships ahead of its file.
 * Skipped where the folder is absent (CI, after the upload).
 */
const STAGED_MODELS = join(process.env['HOME'] ?? '', 'pokemon-assets/pipeline/staging-story-2026-11/models');
const STAGED_CAMP_MODELS = join(process.env['HOME'] ?? '', 'pokemon-assets/pipeline/staging-camps-2026-11/models');

// Vitest still runs a skipped suite's body to collect it, so the read waits on the same check.
/** Files of the camps removed on 2026-12-25: they stay staged, and nothing loads them. */
const RETIRED_CAMP_MODELS: ReadonlySet<string> = new Set([
    'scenery_ice_pillar', 'scenery_ice_arch', 'scenery_snowflake_dais', 'scenery_snow_rock',
    'scenery_gracidea_stump', 'scenery_garden_boulder', 'scenery_plank_bridge', 'scenery_dead_tree',
    'scenery_red_rocks', 'scenery_mesa_wall', 'scenery_canyon_shrub',
]);

describe.each([
    { folder: STAGED_MODELS, expected: ['house_tent_mudkip', 'house_house', 'campfire', 'well', 'stump_table', 'barrel', 'scenery_boulder', 'bed', 'plant_leafy'] },
    { folder: STAGED_CAMP_MODELS, expected: ['scenery_spring_ledge', 'scenery_cave_mouth'] },
])('MODEL_REGISTRY — shipped rows are staged in $folder', ({ folder, expected }) => {
    const present = existsSync(join(folder, 'manifest.json'));
    const staged = (present ? JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8')) : { models: {} }) as {
        readonly models: Readonly<Record<string, Readonly<Record<string, number>>>>;
    };
    // Rows another batch staged elsewhere are theirs to check; these are this folder's.
    const ids = MODEL_IDS.filter(id => MODEL_REGISTRY[id].status === 'shipped' && staged.models[id]);

    it.skipIf(!present)('stages its models, every one shipped but the removed camps\'', () => {
        expect(ids).toEqual(expect.arrayContaining(expected));
        expect(Object.keys(staged.models).filter(id => !ids.includes(id as (typeof ids)[number]) && !RETIRED_CAMP_MODELS.has(id))).toEqual([]);
    });

    it.skipIf(!present).each(ids)('%s has every tier on disk, at the size the manifest says', id => {
        const row: ModelRow = MODEL_REGISTRY[id];
        expect(row.tiered).toBe(true);
        for (const tier of ['phone', 'desktop', 'high'] as const) {
            const file = join(folder, modelFilePath(row, tier).replace(/^models\//, ''));
            expect(existsSync(file)).toBe(true);
            expect(readFileSync(file).byteLength).toBe(staged.models[id][tier]);
        }
    });
});
