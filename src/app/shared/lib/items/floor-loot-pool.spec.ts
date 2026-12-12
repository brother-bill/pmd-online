import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { DEPOSIT_BOXES } from '../../config/deposit-box.config';
import { DUNGEON_REGISTRY, dungeonLevel, getDungeonByIndex } from '../../config/dungeon-registry';
import type { DungeonDef } from '../../config/dungeon-registry';
import { EOS_SIGNATURE_LOOT } from '../../config/eos-signature-loot.generated';
import type { EosSignatureLootRow } from '../../config/eos-signature-loot.generated';
import { FLOOR_LOOT_POOL, ITEM_REGISTRY, SEALED_KEY_ITEM_ID } from '../../config/item-registry';
import { PIT_SEGMENT_FLOORS, pitDungeonLevel, pitSegmentDef } from '../../config/pit-config';
import {
    NEUTRAL_LOOT_KEY,
    TREASURE_SUBPOOL,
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
 * The theme × band floor-loot pools (docs/audit/loot-pool-sources.md §8,
 * step 1). Nothing draws from them yet; these hold the config's shape and
 * the owner's two gates (Golden Seed from DL 41, Joy Seed from DL 15) and
 * the food floor, before the switch moves a single seeded floor.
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
 * nobody, the rest is the pool's mean. §4's basis, on which today's one
 * pool is 6.0.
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
 * checked by the food-floor tests below too, with the namesakes it takes
 * under the floor named (`KNOWN_SHORT_OF_FOOD_FLOOR`).
 */
const SURROUNDED_SEA = defAt(10); // DL 12, water
const FOGGY_FOREST = defAt(23); // DL 24, forest
const WORLD_ABYSS = defAt(30); // DL 31, spooky
const CRYSTAL_CAVE = defAt(53); // DL 52, crystal

const FIXTURE: readonly EosSignatureLootRow[] = [
    { dungeonId: SURROUNDED_SEA.id, itemId: 'joy_seed', fromFloor: 1, toFloor: SURROUNDED_SEA.floors, ratio: 4 },
    { dungeonId: SURROUNDED_SEA.id, itemId: 'golden_seed', fromFloor: 1, toFloor: 5, ratio: 3 },
    { dungeonId: FOGGY_FOREST.id, itemId: 'golden_seed', fromFloor: 1, toFloor: FOGGY_FOREST.floors, ratio: 2.5 },
    { dungeonId: WORLD_ABYSS.id, itemId: 'escape_orb', fromFloor: 3, toFloor: 8, ratio: 2.2 },
    { dungeonId: CRYSTAL_CAVE.id, itemId: 'gravelerock', fromFloor: 1, toFloor: 12, ratio: 5 },
    { dungeonId: CRYSTAL_CAVE.id, itemId: 'wonder_orb', fromFloor: 1, toFloor: 12, ratio: 3 },
    { dungeonId: CRYSTAL_CAVE.id, itemId: 'big_apple', fromFloor: 1, toFloor: 12, ratio: 2.4 },
    { dungeonId: CRYSTAL_CAVE.id, itemId: 'escape_orb', fromFloor: 13, toFloor: CRYSTAL_CAVE.floors, ratio: 2.1 },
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

    it("reads the FIRST tag, and no tags as neutral (secondaryTerrainFor's rule)", () => {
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

    it('reads no signature row for a run with no dungeon', () => {
        const key: FloorLootKey = { ...keyFor(WORLD_ABYSS, 4), dungeonId: null };
        expect(signatureItemsFor(key, FIXTURE)).toEqual([]);
    });
});

describe('treasure', () => {
    const treasureIds = [SEALED_KEY_ITEM_ID, ...DEPOSIT_BOXES.filter(box => box.onFloors).map(box => box.id)];

    it('is the Key and the floor boxes, at their relative weights in today’s pool', () => {
        expect([...new Set(TREASURE_SUBPOOL)].sort()).toEqual([...treasureIds].sort());
        const subpoolTotal = TREASURE_SUBPOOL.length;
        const todayTotal = FLOOR_LOOT_POOL.filter(id => treasureIds.includes(id)).length;
        for (const id of treasureIds) {
            expect(count(TREASURE_SUBPOOL, id) / subpoolTotal, id).toBe(count(FLOOR_LOOT_POOL, id) / todayTotal);
        }
    });

    it("holds treasureShare at today's combined share of those rows", () => {
        const todayTreasure = FLOOR_LOOT_POOL.filter(id => treasureIds.includes(id)).length;
        expect(BALANCE.floorLoot.treasureShare).toBe(todayTreasure / FLOOR_LOOT_POOL.length);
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
 * The namesakes whose real signature rows (#6021) take a range below
 * `minBellyPerItemTile`, reported in the pull request that filled the table
 * rather than retuned (§8, "The food floor"): five non-food signatures at
 * x3 on a Highland, Cavern or Mystic pool. Measured 2026-12-12 (base pool →
 * with signatures): Aegis Cave Rock 4.95 → 4.24, Aegis Cave Steel 4.93 →
 * 4.23, Quicksand Cave 4.93 → 4.50 (a hair under), Crystal Crossing 4.73 →
 * 4.43, The Nightmare 5.26 → 4.39, Northern Desert 4.91 → 4.48, Crystal Cave
 * 4.71 → 4.27, Mt. Travail 4.88 → 3.88, Mt. Horn 4.88 → 3.92. Nothing draws
 * from these pools until the floor-loot switch, which settles them (with
 * #6022's food target) before a floor moves.
 */
const KNOWN_SHORT_OF_FOOD_FLOOR: readonly string[] = [
    'aegis-cave-rock',
    'aegis-cave-steel',
    'quicksand-cave',
    'crystal-crossing',
    'the-nightmare',
    'northern-desert',
    'crystal-cave',
    'mt-travail',
    'mt-horn',
];

/** Belly per item tile on every floor of every range of `table`, with that table's signatures. */
function signatureBellies(
    table: readonly EosSignatureLootRow[],
): { def: DungeonDef; at: string; belly: number }[] {
    const out: { def: DungeonDef; at: string; belly: number }[] = [];
    for (const row of table) {
        const def = DUNGEON_REGISTRY.find(d => d.id === row.dungeonId);
        if (!def) throw new Error(`table names no registry dungeon: ${row.dungeonId}`);
        for (let floor = row.fromFloor; floor <= row.toFloor; floor++) {
            out.push({ def, at: `${def.id} ${floor}F`, belly: bellyPerItemTile(buildFloorLootPool(keyFor(def, floor), table)) });
        }
    }
    return out;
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

    it('is met on every EOS_SIGNATURE_LOOT range but the namesakes known to fall short', () => {
        const short = new Set<string>();
        for (const { def, at, belly } of signatureBellies(EOS_SIGNATURE_LOOT)) {
            if (belly >= BALANCE.floorLoot.minBellyPerItemTile) continue;
            short.add(def.id);
            expect(KNOWN_SHORT_OF_FOOD_FLOOR, `${at}: ${belly.toFixed(2)} a tile`).toContain(def.id);
        }
        // A namesake that clears the floor again comes off the list.
        expect([...short].sort()).toEqual([...KNOWN_SHORT_OF_FOOD_FLOOR].sort());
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
        expect(pool.length).toBe(981);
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
            ['stun_seed', 20], ['warp_seed', 16], ['heal_seed', 20], ['doom_seed', 4],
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
