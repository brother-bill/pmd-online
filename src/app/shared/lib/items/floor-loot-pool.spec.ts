import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { DEPOSIT_BOXES } from '../../config/deposit-box.config';
import { DUNGEON_REGISTRY, dungeonLevel, getDungeonByIndex } from '../../config/dungeon-registry';
import type { DungeonDef } from '../../config/dungeon-registry';
import { FLOOR_LOOT_POOL, ITEM_REGISTRY, SEALED_KEY_ITEM_ID } from '../../config/item-registry';
import { LATE_SIGNATURE_LOOT, SIGNATURE_LOOT } from '../../config/late-signature-loot.config';
import type { SignatureLootRow } from '../../config/late-signature-loot.config';
import { PIT_SEGMENT_FLOORS, pitDungeonLevel, pitSegmentDef } from '../../config/pit-config';
import {
    FOOD_TOP_UP_ITEM_ID,
    NEUTRAL_LOOT_KEY,
    TREASURE_SUBPOOL,
    bellyPerItemTile as shippedBellyPerItemTile,
    buildFloorLootPool,
    floorLootKey,
    floorLootPool,
    isFloorTreasure,
    lootBandFor,
    lootThemeFor,
    signatureItemsFor,
} from './floor-loot-pool';
import type { FloorLootKey, LootBand, LootTheme } from './floor-loot-pool';

/**
 * The theme × band floor-loot pools (docs/audit/loot-pool-sources.md §8),
 * which every floor item draws from since generator v16. These hold the
 * config's shape, the owner's two gates (Golden Seed from DL 41, Joy Seed
 * from DL 15), the treasure sub-pool and the food floor.
 */

const THEMES: readonly LootTheme[] = ['neutral', 'orchard', 'highland', 'cavern', 'shore', 'heat', 'mystic'];
const BANDS: readonly LootBand[] = ['beginner', 'middle', 'late', 'deep'];

function count(pool: readonly string[], itemId: string): number {
    return pool.filter(id => id === itemId).length;
}

function defAt(index: number): DungeonDef {
    const def = getDungeonByIndex(index);
    if (!def) throw new Error(`no registry dungeon ${index}`);
    return def;
}

function keyFor(def: DungeonDef, floor: number): FloorLootKey {
    return floorLootKey({
        themeTags: def.themeTags,
        dungeonId: def.id,
        dungeonLevel: dungeonLevel(def.index),
        floor,
    });
}

/** Belly per eaten item, as §8 counts it: the apples, Grimy Food, Gummis and Nectar. */
const BELLY: Readonly<Record<string, number>> = {
    apple_red: 50,
    big_apple: 100,
    huge_apple: BALANCE.maxBellyCeiling,
    grimy_food: 30,
};
function bellyOf(itemId: string): number {
    return BELLY[itemId] ?? (ITEM_REGISTRY[itemId]?.effect.kind === 'iq-gain' ? BALANCE.gummiDungeonBelly : 0);
}

/**
 * Expected belly per floor item tile: a Poké pile and a treasure draw feed
 * nobody, the rest is the pool's mean. §4's basis, on which the one pool
 * before v16 was 6.0. Counted here from this file's own table, so the
 * shipped `bellyPerItemTile` (which the food top-up runs on) is checked
 * against it below rather than trusted.
 */
function bellyPerItemTile(pool: readonly string[]): number {
    const mean = pool.reduce((sum, id) => sum + bellyOf(id), 0) / pool.length;
    return (1 - BALANCE.moneyPileChance) * (1 - BALANCE.floorLoot.treasureShare) * mean;
}

/**
 * A fixture signature table, on real registry rows: the two gated seeds on
 * dungeons below their gates (Surrounded Sea is the §8 case: DL 12, a
 * namesake), a Cavern namesake with a throwable, an orb and a food row on
 * one range and an orb on the next, and one ordinary row to watch the
 * boost. Not the worst case on purpose: five NON-food signatures at x3 on
 * one Cavern range would sink it to 3.84 a tile, so step 2's real table is
 * checked by the food-floor tests below too.
 */
const SURROUNDED_SEA = defAt(10); // DL 12, water
const FOGGY_FOREST = defAt(23); // DL 24, forest
const WORLD_ABYSS = defAt(30); // DL 31, spooky
const CRYSTAL_CAVE = defAt(53); // DL 52, crystal

const FIXTURE: readonly SignatureLootRow[] = [
    { dungeonId: SURROUNDED_SEA.id, itemId: 'joy_seed', fromFloor: 1, toFloor: SURROUNDED_SEA.floors },
    { dungeonId: SURROUNDED_SEA.id, itemId: 'golden_seed', fromFloor: 1, toFloor: 5 },
    { dungeonId: FOGGY_FOREST.id, itemId: 'golden_seed', fromFloor: 1, toFloor: FOGGY_FOREST.floors },
    { dungeonId: WORLD_ABYSS.id, itemId: 'escape_orb', fromFloor: 3, toFloor: 8 },
    { dungeonId: CRYSTAL_CAVE.id, itemId: 'gravelerock', fromFloor: 1, toFloor: 12 },
    { dungeonId: CRYSTAL_CAVE.id, itemId: 'wonder_orb', fromFloor: 1, toFloor: 12 },
    { dungeonId: CRYSTAL_CAVE.id, itemId: 'big_apple', fromFloor: 1, toFloor: 12 },
    { dungeonId: CRYSTAL_CAVE.id, itemId: 'escape_orb', fromFloor: 13, toFloor: CRYSTAL_CAVE.floors },
];

describe('loot theme and band', () => {
    it('gives every registry dungeon one of the six themes and a band', () => {
        for (const def of DUNGEON_REGISTRY) {
            const key = keyFor(def, 1);
            expect(['orchard', 'highland', 'cavern', 'shore', 'heat', 'mystic'], def.id).toContain(key.theme);
            expect(BANDS, def.id).toContain(key.band);
            expect(key.dungeonId).toBe(def.id);
        }
    });

    it("gives every Pit floor its segment dungeon's theme and a band that only climbs", () => {
        let previous = -1;
        for (let floor = 1; floor <= PIT_SEGMENT_FLOORS * DUNGEON_REGISTRY.length; floor++) {
            const key = floorLootKey({
                themeTags: pitSegmentDef(floor).themeTags,
                dungeonId: null,
                dungeonLevel: pitDungeonLevel(floor),
                floor,
            });
            expect(key.theme).not.toBe('neutral');
            const rank = BANDS.indexOf(key.band);
            expect(rank, `pit floor ${floor}`).toBeGreaterThanOrEqual(previous);
            previous = rank;
        }
        expect(previous).toBe(BANDS.indexOf('deep'));
    });

    it('reads the FIRST tag, and no tags as neutral', () => {
        expect(lootThemeFor(['fire', 'mountain'])).toBe('heat');
        expect(lootThemeFor(['mountain', 'fire'])).toBe('highland');
        expect(lootThemeFor(['spooky', 'cave'])).toBe('mystic');
        expect(lootThemeFor([])).toBe('neutral');
        expect(lootThemeFor(undefined)).toBe('neutral');
    });

    it('puts the band breaks at DL 14 / 40 / 69, and past 100 in the last band', () => {
        expect(lootBandFor(1)).toBe('beginner');
        expect(lootBandFor(14)).toBe('beginner');
        expect(lootBandFor(15)).toBe('middle');
        expect(lootBandFor(40)).toBe('middle');
        expect(lootBandFor(41)).toBe('late');
        expect(lootBandFor(69)).toBe('late');
        expect(lootBandFor(70)).toBe('deep');
        expect(lootBandFor(100)).toBe('deep');
        expect(lootBandFor(150)).toBe('deep');
    });

    it('names only non-treasure floor-loot rows in its multipliers', () => {
        const tables = [
            ...Object.values(BALANCE.floorLoot.themeMultipliers),
            ...Object.values(BALANCE.floorLoot.bandMultipliers),
        ];
        for (const table of tables) {
            for (const [itemId, multiplier] of Object.entries(table)) {
                expect(ITEM_REGISTRY[itemId]?.floorLoot, itemId).toBe(true);
                expect(isFloorTreasure(itemId), itemId).toBe(false);
                expect(multiplier).toBeGreaterThanOrEqual(0);
            }
        }
    });
});

describe('the gated seeds', () => {
    it('has no Golden Seed below DL 41 and no Joy Seed below DL 15, and both from there on', () => {
        for (let dl = 1; dl <= 100; dl++) {
            for (const theme of THEMES) {
                const pool = floorLootPool({ theme, band: lootBandFor(dl), dungeonId: null, floor: 1 });
                const where = `${theme} DL ${dl}`;
                if (dl < 41) expect(count(pool, 'golden_seed'), where).toBe(0);
                else expect(count(pool, 'golden_seed'), where).toBeGreaterThan(0);
                if (dl < 15) expect(count(pool, 'joy_seed'), where).toBe(0);
                else expect(count(pool, 'joy_seed'), where).toBeGreaterThan(0);
            }
        }
    });

    it('keeps them out under a signature row too', () => {
        for (let floor = 1; floor <= SURROUNDED_SEA.floors; floor++) {
            const key = keyFor(SURROUNDED_SEA, floor);
            expect(key.band).toBe('beginner');
            expect(signatureItemsFor(key, FIXTURE)).toContain('joy_seed');
            const pool = buildFloorLootPool(key, FIXTURE);
            expect(count(pool, 'joy_seed')).toBe(0);
            expect(count(pool, 'golden_seed')).toBe(0);
        }
        for (let floor = 1; floor <= FOGGY_FOREST.floors; floor++) {
            const key = keyFor(FOGGY_FOREST, floor);
            expect(key.band).toBe('middle');
            expect(count(buildFloorLootPool(key, FIXTURE), 'golden_seed')).toBe(0);
        }
    });
});

describe('the signature boost', () => {
    it('multiplies a signature row by signatureBoost on its range only', () => {
        const plain = buildFloorLootPool(keyFor(WORLD_ABYSS, 2), FIXTURE);
        const boosted = buildFloorLootPool(keyFor(WORLD_ABYSS, 3), FIXTURE);
        expect(count(boosted, 'escape_orb')).toBe(count(plain, 'escape_orb') * BALANCE.floorLoot.signatureBoost);
        expect(buildFloorLootPool(keyFor(WORLD_ABYSS, 9), FIXTURE)).toEqual(plain);
        expect(count(boosted, 'apple_red')).toBe(count(plain, 'apple_red'));
    });

    it('triples our own three items on every floor of a late dungeon with no EoS list', () => {
        for (const row of LATE_SIGNATURE_LOOT) {
            const def = DUNGEON_REGISTRY.find(d => d.id === row.dungeonId)!;
            const plain = floorLootPool({ ...keyFor(def, 1), dungeonId: null });
            for (const floor of [1, def.floors]) {
                const pool = floorLootPool(keyFor(def, floor));
                const boost = count(pool, row.itemId) / count(plain, row.itemId);
                // Entries are whole, so a row at a broken weight rounds a little off 3.
                expect(Math.abs(boost - BALANCE.floorLoot.signatureBoost), `${def.id} ${row.itemId}`).toBeLessThan(0.35);
            }
        }
    });

    it('reads no signature row for a run with no dungeon', () => {
        const key: FloorLootKey = { ...keyFor(WORLD_ABYSS, 4), dungeonId: null };
        expect(signatureItemsFor(key, FIXTURE)).toEqual([]);
    });
});

describe('the late and deep bands (docs/audit/spawn-variety.md §3.1)', () => {
    const share = (theme: LootTheme, band: LootBand, ids: readonly string[]): number => {
        const pool = floorLootPool({ theme, band, dungeonId: null, floor: 1 });
        return ids.reduce((sum, id) => sum + count(pool, id), 0) / pool.length;
    };

    it('lay more of the best items and fewer basics the deeper the band, in every theme', () => {
        for (const theme of THEMES) {
            const best = BANDS.map(band => share(theme, band, ['max_elixir', 'sitrus_berry', 'protein', 'iron', 'calcium', 'zinc']));
            const basics = BANDS.map(band => share(theme, band, ['oran_berry', 'gravelerock', 'geo_pebble', 'elixir']));
            const [, middle, late, deep] = BANDS.keys();
            expect(best[late], theme).toBeGreaterThan(best[middle]);
            expect(best[deep], theme).toBeGreaterThan(best[late]);
            expect(basics[late], theme).toBeLessThan(basics[middle]);
            expect(basics[deep], theme).toBeLessThan(basics[late]);
        }
    });

    it('raises all 18 type Gummis in the deep band, and only there', () => {
        const gummis = Object.values(ITEM_REGISTRY).filter(item => item.effect.kind === 'iq-gain' && item.effect.gummiType);
        expect(gummis).toHaveLength(18);
        for (const { id } of gummis) {
            expect(BALANCE.floorLoot.bandMultipliers.deep[id], id).toBe(1.5);
            for (const band of ['beginner', 'middle', 'late'] as const) {
                expect(BALANCE.floorLoot.bandMultipliers[band][id], `${id} ${band}`).toBeUndefined();
            }
        }
    });
});

describe('treasure', () => {
    const treasureIds = [SEALED_KEY_ITEM_ID, ...DEPOSIT_BOXES.filter(box => box.onFloors).map(box => box.id)];

    it('is the Key and the floor boxes, each at its base weight', () => {
        expect([...new Set(TREASURE_SUBPOOL)].sort()).toEqual([...treasureIds].sort());
        const weight = (id: string) => Math.max(1, ITEM_REGISTRY[id].lootWeight ?? ITEM_REGISTRY[id].shopWeight);
        const totalWeight = treasureIds.reduce((sum, id) => sum + weight(id), 0);
        for (const id of treasureIds) {
            expect(count(TREASURE_SUBPOOL, id), id).toBe(weight(id) * BALANCE.floorLoot.poolResolution);
            expect(count(TREASURE_SUBPOOL, id) / TREASURE_SUBPOOL.length, id).toBe(weight(id) / totalWeight);
        }
    });

    it("holds treasureShare at the treasure rows' share of the one pool before v16 (10 of 491)", () => {
        // The pre-v16 pool: every floorLoot row at its base weight x 2, the
        // treasure rows included. Recounted so a new treasure row or a
        // reweighted one shows up here rather than quietly moving the odds.
        // The Heal Seed's weight went 5 → 3 (owner 2026-12-23, #7680), 2 × 2
        // entries fewer, and the share stayed the constant it was.
        const rows = Object.values(ITEM_REGISTRY).filter(item => item.floorLoot);
        const entries = (id: string) => 2 * Math.max(1, ITEM_REGISTRY[id].lootWeight ?? ITEM_REGISTRY[id].shopWeight);
        const treasure = treasureIds.reduce((sum, id) => sum + entries(id), 0);
        const total = rows.reduce((sum, item) => sum + Math.round(entries(item.id)), 0);
        const healSeedCut = 2 * 2;
        expect([treasure, total]).toEqual([10, 491 - healSeedCut]);
        expect(BALANCE.floorLoot.treasureShare).toBe(treasure / (total + healSeedCut));
    });

    it('is in no pool', () => {
        const keys: FloorLootKey[] = [];
        for (const theme of THEMES) for (const band of BANDS) keys.push({ theme, band, dungeonId: null, floor: 1 });
        for (const row of FIXTURE) {
            const def = DUNGEON_REGISTRY.find(d => d.id === row.dungeonId);
            if (def) keys.push(keyFor(def, row.fromFloor));
        }
        for (const key of keys) {
            const pool = buildFloorLootPool(key, FIXTURE);
            for (const id of treasureIds) expect(pool, `${key.theme} ${key.band}`).not.toContain(id);
        }
    });
});

/**
 * The namesakes whose real signature rows (#6021) took a range below
 * `minBellyPerItemTile` before the food top-up: five non-food signatures at
 * x3 on a Highland, Cavern or Mystic pool. Measured 2026-12-12 (base pool →
 * with signatures, then the Apples the top-up adds): Aegis Cave Rock 4.95 →
 * 4.24 (+9), Aegis Cave Steel 4.93 → 4.23 (+10), Quicksand Cave 4.93 → 4.50,
 * a hair under (+1), Crystal Crossing 4.73 → 4.43 (+3), The Nightmare 5.26 →
 * 4.39 (+5), Northern Desert 4.91 → 4.48 (+1), Crystal Cave 4.71 → 4.27
 * (+9), Mt. Travail 4.88 → 3.88 (+23), Mt. Horn 4.88 → 3.92 (+22 on its
 * second range, +17 on its first). The floor-loot switch (v16) settled them
 * with `foodTopUp` rather than an exception list. Since #7680 (rarer Heal
 * Seeds, and the late and deep bands' multipliers) Quicksand Cave, Northern
 * Desert, Mt. Travail and Mt. Horn clear the floor without it, and none of
 * our own signature dungeons (`LATE_SIGNATURE_LOOT`) needs it.
 */
const TOPPED_UP: readonly string[] = [
    'aegis-cave-rock',
    'aegis-cave-steel',
    'crystal-crossing',
    'the-nightmare',
    'crystal-cave',
];

/** The Apple entries `key`'s rows give it, before any top-up: base x theme x band x signature x resolution. */
function applesBeforeTopUp(key: FloorLootKey, table: readonly SignatureLootRow[] = SIGNATURE_LOOT): number {
    const config = BALANCE.floorLoot;
    const multiplier =
        (key.theme === 'neutral' ? 1 : (config.themeMultipliers[key.theme][FOOD_TOP_UP_ITEM_ID] ?? 1)) *
        (config.bandMultipliers[key.band][FOOD_TOP_UP_ITEM_ID] ?? 1) *
        (signatureItemsFor(key, table).includes(FOOD_TOP_UP_ITEM_ID) ? config.signatureBoost : 1);
    return Math.max(1, Math.round(ITEM_REGISTRY[FOOD_TOP_UP_ITEM_ID].shopWeight * multiplier * config.poolResolution));
}

interface SignatureFloor { def: DungeonDef; at: string; key: FloorLootKey; pool: readonly string[] }
const SIGNATURE_FLOORS = new Map<readonly SignatureLootRow[], SignatureFloor[]>();

/**
 * One floor for each different pool `table`'s dungeons draw from, once, with
 * the pool that table gives it: past the dungeon, a floor matters only through
 * which signature items apply.
 */
function signatureFloors(table: readonly SignatureLootRow[]): readonly SignatureFloor[] {
    const known = SIGNATURE_FLOORS.get(table);
    if (known) return known;
    const seen = new Set<string>();
    const out: SignatureFloor[] = [];
    for (const dungeonId of new Set(table.map(row => row.dungeonId))) {
        const def = DUNGEON_REGISTRY.find(d => d.id === dungeonId);
        if (!def) throw new Error(`table names no registry dungeon: ${dungeonId}`);
        for (let floor = 1; floor <= def.floors; floor++) {
            const key = keyFor(def, floor);
            const id = `${dungeonId} ${signatureItemsFor(key, table).join(',')}`;
            if (seen.has(id)) continue;
            seen.add(id);
            out.push({ def, at: `${dungeonId} ${floor}F`, key, pool: buildFloorLootPool(key, table) });
        }
    }
    SIGNATURE_FLOORS.set(table, out);
    return out;
}

/** Belly per item tile on each of those floors, with that table's signatures. */
function signatureBellies(table: readonly SignatureLootRow[]): { def: DungeonDef; at: string; belly: number }[] {
    return signatureFloors(table).map(({ def, at, pool }) => ({ def, at, belly: bellyPerItemTile(pool) }));
}

describe('the food floor', () => {
    it('is met by every theme × band pool', () => {
        for (const theme of THEMES) {
            for (const band of BANDS) {
                const belly = bellyPerItemTile(floorLootPool({ theme, band, dungeonId: null, floor: 1 }));
                expect(belly, `${theme} ${band}`).toBeGreaterThanOrEqual(BALANCE.floorLoot.minBellyPerItemTile);
            }
        }
    });

    it('is met on every fixture signature range', () => {
        for (const { at, belly } of signatureBellies(FIXTURE)) {
            expect(belly, at).toBeGreaterThanOrEqual(BALANCE.floorLoot.minBellyPerItemTile);
        }
    });

    it('is met on every SIGNATURE_LOOT range', () => {
        for (const { at, belly } of signatureBellies(SIGNATURE_LOOT)) {
            expect(belly, at).toBeGreaterThanOrEqual(BALANCE.floorLoot.minBellyPerItemTile);
        }
    });

    it('is counted the same way by the shipped bellyPerItemTile', () => {
        for (const theme of THEMES) {
            for (const band of BANDS) {
                const pool = floorLootPool({ theme, band, dungeonId: null, floor: 1 });
                expect(shippedBellyPerItemTile(pool), `${theme} ${band}`).toBeCloseTo(bellyPerItemTile(pool), 12);
            }
        }
    });

    it('tops up exactly the short namesake ranges, with the fewest Apples, and nothing else', () => {
        const toppedUp = new Set<string>();
        const floor = BALANCE.floorLoot.minBellyPerItemTile;
        for (const { def, at, key, pool } of signatureFloors(SIGNATURE_LOOT)) {
            const extra = count(pool, FOOD_TOP_UP_ITEM_ID) - applesBeforeTopUp(key);
            expect(extra, at).toBeGreaterThanOrEqual(0);
            if (extra === 0) {
                expect(bellyPerItemTile(pool), at).toBeGreaterThanOrEqual(floor);
                continue;
            }
            toppedUp.add(def.id);
            const oneFewer = [...pool];
            oneFewer.splice(oneFewer.indexOf(FOOD_TOP_UP_ITEM_ID), 1);
            expect(bellyPerItemTile(pool), at).toBeGreaterThanOrEqual(floor);
            expect(bellyPerItemTile(oneFewer), `${at}: one Apple fewer`).toBeLessThan(floor);
        }
        expect([...toppedUp].sort()).toEqual([...TOPPED_UP].sort());
    });

    it('leaves every theme × band pool and every fixture range as its rows make it', () => {
        for (const theme of THEMES) {
            for (const band of BANDS) {
                const key: FloorLootKey = { theme, band, dungeonId: null, floor: 1 };
                expect(count(floorLootPool(key), FOOD_TOP_UP_ITEM_ID), `${theme} ${band}`).toBe(applesBeforeTopUp(key));
            }
        }
        for (const row of FIXTURE) {
            const def = DUNGEON_REGISTRY.find(d => d.id === row.dungeonId)!;
            const key = keyFor(def, row.fromFloor);
            expect(count(buildFloorLootPool(key, FIXTURE), FOOD_TOP_UP_ITEM_ID), def.id).toBe(
                applesBeforeTopUp(key, FIXTURE),
            );
        }
    });
});

describe('the neutral beginner pool', () => {
    it('is FLOOR_LOOT_POOL, the pool readers that want "the" pool read', () => {
        expect(FLOOR_LOOT_POOL).toEqual(floorLootPool(NEUTRAL_LOOT_KEY));
        expect(FLOOR_LOOT_POOL).not.toContain('golden_seed');
        expect(FLOOR_LOOT_POOL).not.toContain('joy_seed');
        for (const id of TREASURE_SUBPOOL) expect(FLOOR_LOOT_POOL).not.toContain(id);
    });
});

describe('a pinned pool', () => {
    it('builds Highland beginner in ITEM_REGISTRY order, row by row', () => {
        const pool = floorLootPool({ theme: 'highland', band: 'beginner', dungeonId: null, floor: 1 });
        const runs: [string, number][] = [];
        for (const id of pool) {
            const last = runs[runs.length - 1];
            if (last?.[0] === id) last[1]++;
            else runs.push([id, 1]);
        }
        expect(pool.length).toBe(973);
        expect(runs).toEqual([
            ['normal_gummi', 8], ['fire_gummi', 8], ['water_gummi', 8], ['electric_gummi', 8],
            ['grass_gummi', 8], ['ice_gummi', 8], ['fighting_gummi', 8], ['poison_gummi', 8],
            ['ground_gummi', 8], ['flying_gummi', 8], ['psychic_gummi', 8], ['bug_gummi', 8],
            ['rock_gummi', 8], ['ghost_gummi', 8], ['dragon_gummi', 8], ['dark_gummi', 8],
            ['steel_gummi', 8], ['fairy_gummi', 8], ['wonder_gummi', 4], ['nectar', 4],
            ['crate', 4], ['barrel', 4], ['cushion', 4], ['candle', 4],
            ['apple_red', 16], ['big_apple', 16], ['huge_apple', 4], ['grimy_food', 4],
            ['oran_berry', 30], ['sitrus_berry', 15], ['lum_berry', 9], ['pecha_berry', 18],
            ['cheri_berry', 18], ['chesto_berry', 18], ['rawst_berry', 18], ['aspear_berry', 18],
            ['leppa_berry', 15], ['reviver_seed', 6], ['blast_seed', 24], ['sleep_seed', 24],
            ['stun_seed', 20], ['warp_seed', 16], ['heal_seed', 12], ['doom_seed', 4],
            ['blinker_seed', 20], ['eyedrop_seed', 16], ['totter_seed', 20], ['violent_seed', 8],
            ['vile_seed', 8], ['quick_seed', 12], ['life_seed', 4], ['elixir', 24],
            ['max_elixir', 8], ['protein', 4], ['iron', 4], ['calcium', 4],
            ['zinc', 4], ['wonder_orb', 12], ['escape_orb', 20], ['petrify_orb', 16],
            ['luminous_orb', 16], ['all_mach_orb', 8], ['totter_orb', 12], ['foe_hold_orb', 8],
            ['warp_orb', 12], ['cleanse_orb', 12], ['slumber_orb', 12], ['invisify_orb', 8],
            ['all_protect_orb', 8], ['stamina_band', 4], ['link_box', 8], ['gravelerock', 64],
            ['iron_thorn', 40], ['silver_spike', 24], ['geo_pebble', 64], ['golden_thorn', 16],
        ]);
    });
});

describe('the cache', () => {
    it('returns the same array for the same key', () => {
        const key = keyFor(CRYSTAL_CAVE, 4);
        expect(floorLootPool(key)).toBe(floorLootPool({ ...key }));
        expect(floorLootPool(NEUTRAL_LOOT_KEY)).toBe(floorLootPool({ ...NEUTRAL_LOOT_KEY }));
    });

    it('shares one pool across the floors of a dungeon with no signature row', () => {
        expect(floorLootPool(keyFor(CRYSTAL_CAVE, 4))).toBe(floorLootPool(keyFor(CRYSTAL_CAVE, 9)));
    });

    it('hands out frozen arrays', () => {
        expect(Object.isFrozen(floorLootPool(NEUTRAL_LOOT_KEY))).toBe(true);
        expect(Object.isFrozen(TREASURE_SUBPOOL)).toBe(true);
    });
});
