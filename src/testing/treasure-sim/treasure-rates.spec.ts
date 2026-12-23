import { beforeAll, describe, expect, it } from 'vitest';
import {
    MARKET_CONFIG,
    VAULT_ELIGIBLE_ITEM_IDS,
    importStockForDayKey,
    isVaultEligible,
} from '@singularity/pmd-contracts';
import { BALANCE } from '../../app/shared/config/balance.config';
import { DEPOSIT_BOXES, depositBox, isDepositBox } from '../../app/shared/config/deposit-box.config';
import {
    ITEM_REGISTRY,
    POKE_MONEY_ITEM_ID,
    SEALED_KEY_ITEM_ID,
} from '../../app/shared/config/item-registry';
import { dungeonShopStock } from '../../app/shared/config/shops/kecleon-shop.config';
import {
    EVOLUTION_STALL_DUNGEONS,
    evolutionStallBand,
    floorStallStock,
} from '../../app/shared/config/shops/evolution-stall.config';
import type { StallBand } from '../../app/shared/config/shops/evolution-stall.config';
import { dailyShopCandidates, dailyShopStock } from '../../app/shared/config/shops/shop.config';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../app/shared/config/dungeon-registry';
import { floorHasSealedStairs } from '../../app/shared/lib/dungeon-detour/dungeon-detour';
import {
    CHAMBER_TIER_WEIGHTS,
    chamberTreasure,
    depositBoxPrizes,
    depositBoxPrizesFor,
    openDepositBox,
    tier2BoxWeightsAt,
} from '../../app/shared/lib/items/deposit-box';
import { evolutionItemsInBand } from '../../app/shared/lib/items/evolution-bands';
import {
    TREASURE_RATES,
    chamberBoxOdds,
    chamberPrizeOdds,
    chamberTierOdds,
    evolutionStallDungeons,
    evolutionStallOdds,
    evolutionStallShelfOdds,
    floorBoxPrizeOdds,
    floorItemTileOdds,
    floorTreasureTileOdds,
    greenCounterOdds,
    importStallOdds,
    tier2BoxOdds,
    tier2BoxPrizeOdds,
    weightedDrawInclusion,
} from '../../app/shared/lib/items/treasure-rates';
import { Tile, TerrainType } from '../../app/shared/lib/floor-generator';
import { floorSeedFrom, hash32, seedGameplayRng } from '../../app/shared/lib/util/rng';
import { DungeonStateManager } from '../../app/features/dungeon/lib/dungeon-state';
import {
    NEUTRAL_LOOT_KEY,
    TREASURE_SUBPOOL,
    floorLootKey,
    floorLootPool,
    isFloorTreasure,
    lootBandFor,
} from '../../app/shared/lib/items/floor-loot-pool';
import type { FloorLootKey, LootBand, LootTheme } from '../../app/shared/lib/items/floor-loot-pool';
import { layShopWares } from '../../app/features/dungeon/lib/floor-dressing';
import { simulateChamber, simulateFloor } from './treasure-floor-sim';

/**
 * The treasure odds players are told (the wiki renders `TREASURE_RATES`),
 * MEASURED against the code that rolls them, so a published number is one
 * the game actually produces.
 *
 * `TREASURE_RATES` derives each rate from the config. This file runs the
 * real draw and compares. Where the draw is a pure function of a weight
 * table or a seed it is checked EXACTLY or over a fixed, deterministic set
 * of inputs (day keys, floor seeds), with no Monte Carlo: the box prize
 * draw, each box's pool, the tier-2 depth ramp, the floor loot bag, the
 * chamber's box (sampled over seeds at three depths), the evolution stall's
 * roll and shelf, both counters. Real floor
 * generation is sampled only for what only it can show: that the sealed
 * staircase always finds a tile, what a built floor and chamber hold, and
 * that no box a floor cannot hold (`onFloors`) lies on one.
 *
 * Tolerances: a rate observed over n independent seeded trials must sit
 * within Z standard errors of the configured rate, Z = 4.5. Seeded, so a
 * run passes or fails the same way every time; 4.5 SE is far enough out
 * that any other seed set would pass too, and tight enough that a doubled
 * or halved rate fails at every n used here.
 *
 * Runtime budget (owner 2026-12-03): the whole file under ~1.5 s with
 * `pnpm run test:dir src/testing/treasure-sim`. The N below are the
 * smallest that keep each tolerance meaningful; raising one is a budget
 * question, not a tolerance one.
 */

const Z = 4.5;

/** `observed` successes in `n` trials at configured rate `p`, within Z standard errors. */
function expectRate(observed: number, n: number, p: number, label: string): void {
    const rate = observed / n;
    if (p === 0 || p === 1) {
        expect(rate, label).toBe(p);
        return;
    }
    const bound = Z * Math.sqrt((p * (1 - p)) / n);
    expect(
        Math.abs(rate - p),
        `${label}: observed ${rate.toFixed(5)} over n=${n}, configured ${p.toFixed(5)} ± ${bound.toFixed(5)}`,
    ).toBeLessThanOrEqual(bound);
}

/**
 * A multinomial goodness-of-fit over every category at once: Pearson's
 * statistic against the chi-square's mean (the degrees of freedom) plus Z of
 * its standard deviations. One wrong weight among hundreds fails this where
 * no per-item check at this n could.
 */
function expectFit(observed: Map<string, number>, expected: Map<string, number>, label: string): void {
    let chi2 = 0;
    for (const [key, e] of expected) {
        const o = observed.get(key) ?? 0;
        chi2 += ((o - e) * (o - e)) / e;
    }
    for (const key of observed.keys()) expect(expected.has(key), `${label}: unexpected ${key}`).toBe(true);
    const dof = expected.size - 1;
    expect(chi2, `${label}: chi-square ${chi2.toFixed(1)} on ${dof} dof`).toBeLessThan(
        dof + Z * Math.sqrt(2 * dof),
    );
}

function tally<T>(values: Iterable<T>): Map<T, number> {
    const out = new Map<T, number>();
    for (const v of values) out.set(v, (out.get(v) ?? 0) + 1);
    return out;
}

/** A box that is never floor loot: tiers 2 and 3, less the Pretty Box (`onFloors`). */
const chamberOnly = (id: string): boolean => depositBox(id)?.onFloors === false;

/** Every id a floor keyed `key` can roll: its pool and the treasure sub-pool. */
const floorTable = (key: FloorLootKey): Set<string> => new Set([...floorLootPool(key), ...TREASURE_SUBPOOL]);

/**
 * The expected count of every id over `rolls` item tiles of a floor keyed
 * `key`, added into `into`: the Poké piles, then each id at its published
 * `floorItemTileOdds`.
 */
function addExpected(into: Map<string, number>, key: FloorLootKey, rolls: number): void {
    const add = (id: string, n: number) => into.set(id, (into.get(id) ?? 0) + n);
    add(POKE_MONEY_ITEM_ID, rolls * BALANCE.moneyPileChance);
    for (const id of floorTable(key)) add(id, rolls * floorItemTileOdds(id, key));
}

const THEMES: readonly LootTheme[] = ['neutral', 'orchard', 'highland', 'cavern', 'shore', 'heat', 'mystic'];
const BANDS: readonly LootBand[] = ['beginner', 'middle', 'late', 'deep'];

/**
 * Run `i` of a sample's runs: a random-looking 32-bit run seed, as
 * `freshSeed` gives a real run. Never `base + i`: `floorSeedFrom` XORs the
 * floor number into the run seed before it mixes, so consecutive run seeds
 * and small floor numbers collide (`(b + 1) ^ 1 === b ^ 0` for an even b)
 * and a sample built that way counts the same floor many times over.
 */
const runSeed = (salt: number, i: number): number => hash32(salt + i);

/** Real game day keys from 2026-01-01 on, the `YYYY-MM-DD` labels the counters seed from. */
function dayKeys(count: number): string[] {
    const start = Date.UTC(2026, 0, 1);
    return Array.from({ length: count }, (_, i) =>
        new Date(start + i * 86_400_000).toISOString().slice(0, 10),
    );
}

const EVOLUTION_ITEMS = Object.values(ITEM_REGISTRY).filter(item => item.evolutionItem).map(item => item.id);
const TIER2_BOXES = DEPOSIT_BOXES.filter(box => box.tier === 2).map(box => box.id);
const RAMP = BALANCE.evolutionItems.tier2BoxByDepth;
const byId = (a: string, b: string) => a.localeCompare(b);
const MEGA_STONES = Object.values(ITEM_REGISTRY).filter(item => item.megaStone).map(item => item.id);

describe('sealed staircases and chambers (doc 30 §1.3.3)', () => {
    // Five registry dungeons over the three layout tiers, their first ten
    // regular floors (all of them in the shorter ones: 38 floors today),
    // one run each, ~6 ms a floor.
    const DUNGEONS = ['tiny-woods', 'mt-blaze', 'sky-tower', 'water-maze', 'silent-chasm'];
    const FLOORS_EACH = 10;
    // The sample is a fixture two tests read, built once in this hook. It
    // was built on first use, which charged all ~250 ms of it to whichever
    // test came first (the seal's), inside that test's 5 s: on a loaded CI
    // worker that test timed out (2026-12-06) on work that was not its own.
    let built: ReturnType<typeof buildFloors> | undefined;
    beforeAll(() => { built = buildFloors(); });
    const floors = () => built!;
    function buildFloors() {
        return DUNGEONS.flatMap(id => {
            const def = DUNGEON_REGISTRY.find(d => d.id === id)!;
            const dl = dungeonLevel(def.index);
            const run = runSeed(0x7e5ea1, def.index);
            const count = Math.min(FLOORS_EACH, def.floors);
            return Array.from({ length: count }, (_, i) => ({
                id,
                floor: i + 1,
                ...simulateFloor(floorSeedFrom(run, i + 1), dl, i + 1 >= def.floors, id),
            }));
        });
    }

    it('rolls a sealed staircase on BALANCE.sealedChamberChance of floor seeds', () => {
        // The roll is a hash of the floor seed (`floorHasSealedStairs`), so
        // the rate is measured over many run-shaped seeds rather than over
        // the few floors a layout budget allows: 200,000 seeds, ±0.0033.
        const RUNS = 20_000;
        const FLOORS = 10;
        let sealed = 0;
        for (let run = 0; run < RUNS; run++) {
            for (let floor = 1; floor <= FLOORS; floor++) {
                if (floorHasSealedStairs(floorSeedFrom(runSeed(0x5ea1ed, run), floor))) sealed++;
            }
        }
        expectRate(sealed, RUNS * FLOORS, TREASURE_RATES.sealedChamber.perFloor, 'sealed stairs per floor');
    });

    it('always finds a tile for the seal on a built floor, so the rolled rate IS the placed rate', () => {
        // `sealedStairsSite` is asked on every built floor, rolled or not:
        // a floor where it found nothing would place no seal and pull the
        // real rate under the configured one.
        for (const f of floors()) {
            expect(f.sealSite, `${f.id} floor ${f.floor}: no tile for a seal`).not.toBeNull();
            expect(f.sealed).toBe(f.sealRolled);
        }
        expect(floors().some(f => f.sealed), 'the sample placed no seal at all').toBe(true);
    });

    it("lays only its own pool's items, and never a chamber-only box, on a built floor or its stall", () => {
        const wrong: string[] = [];
        let stalls = 0;
        for (const f of floors()) {
            const where = `${f.id} floor ${f.floor}`;
            const def = DUNGEON_REGISTRY.find(d => d.id === f.id)!;
            // The sim keys every floor as its dungeon's first (`simulateFloor`).
            const pool = floorTable(
                floorLootKey({ themeTags: def.themeTags, dungeonId: def.id, dungeonLevel: dungeonLevel(def.index), floor: 1 }),
            );
            for (const item of f.rolled) {
                if (item.itemKey !== POKE_MONEY_ITEM_ID && !pool.has(item.itemKey)) {
                    wrong.push(`${where}: ${item.itemKey} is not floor loot`);
                }
            }
            for (const item of f.ground) {
                if (chamberOnly(item.itemKey)) wrong.push(`${where}: ${item.itemKey} on the ground`);
            }
            if (f.wares.length > 0) stalls++;
            // None of these five sells evolution items, so every stall is
            // the ordinary one even with the dungeon passed.
            if (f.stallBand !== null) wrong.push(`${where}: a ${f.stallBand} evolution stall`);
            for (const ware of f.wares) {
                if (isDepositBox(ware.itemKey)) wrong.push(`${where}: ${ware.itemKey} on the stall`);
            }
        }
        expect(wrong).toEqual([]);
        expect(stalls, 'the sample built no Kecleon stall').toBeGreaterThan(0);
    });

    it('holds one box on its treasure tile, plus BALANCE.sealedChamberItems floor-table items', () => {
        const CHAMBERS = 2000;
        const rolled: string[] = [];
        // A chamber names no dungeon, so its key is the neutral theme at its
        // band: the strewn items are counted by band, and each band's
        // published odds read once.
        const rollsByBand = new Map<LootBand, number>();
        // Offenders are collected and asserted once: an `expect` per item
        // would cost more than the chambers do.
        const wrong: string[] = [];
        for (let i = 0; i < CHAMBERS; i++) {
            const seed = floorSeedFrom(runSeed(0xc4a3b3, i), 1 + (i % 30));
            const dl = 1 + (i % 60);
            const chamber = simulateChamber(seed, dl);
            const key: FloorLootKey = { ...NEUTRAL_LOOT_KEY, band: lootBandFor(dl) };
            const pool = floorTable(key);
            rollsByBand.set(key.band, (rollsByBand.get(key.band) ?? 0) + BALANCE.sealedChamberItems);
            const at = chamber.treasure;
            if (!at) {
                wrong.push(`seed ${seed}: no treasure tile`);
                continue;
            }
            if (chamber.items.length !== 1 + BALANCE.sealedChamberItems) {
                wrong.push(`seed ${seed}: ${chamber.items.length} items`);
            }
            const onTreasure = chamber.items.filter(item => item.x === at.x && item.y === at.y);
            if (onTreasure.length !== 1 || onTreasure[0].itemKey !== chamber.box || !isDepositBox(chamber.box)) {
                wrong.push(`seed ${seed}: treasure tile holds ${onTreasure.map(item => item.itemKey).join()}`);
            }
            for (const item of chamber.items) {
                if (item === onTreasure[0]) continue;
                if (item.itemKey !== POKE_MONEY_ITEM_ID && !pool.has(item.itemKey)) {
                    wrong.push(`seed ${seed}: ${item.itemKey} is not floor loot`);
                }
                rolled.push(item.itemKey);
            }
        }
        expect(wrong).toEqual([]);
        // The strewn items are ordinary floor rolls, every row at its weight…
        expect(rolled).toHaveLength(CHAMBERS * BALANCE.sealedChamberItems);
        const expected = new Map<string, number>();
        for (const [band, rolls] of rollsByBand) addExpected(expected, { ...NEUTRAL_LOOT_KEY, band }, rolls);
        expectFit(tally(rolled), expected, 'items strewn in a chamber');
        // …so a chamber can hold a SECOND box, always one a floor holds
        // (tier 1 or the Pretty Box), at the floor-loot rate.
        const extraBoxes = rolled.filter(id => isDepositBox(id));
        expect(extraBoxes.filter(chamberOnly)).toEqual([]);
        expectRate(
            extraBoxes.length,
            rolled.length,
            TREASURE_RATES.floorLoot.anyBoxPerItemTile,
            'a floor box among the strewn items of a chamber',
        );
    });
});

describe('floor loot: the Key and the floor boxes', () => {
    it('puts each treasure row in TREASURE_SUBPOOL at its weight, and in no pool; no chamber-only box anywhere', () => {
        const counts = tally(TREASURE_SUBPOOL);
        for (const [id, n] of counts) {
            expect(isFloorTreasure(id), id).toBe(true);
            const odds = (1 - BALANCE.moneyPileChance) * BALANCE.floorLoot.treasureShare * (n / TREASURE_SUBPOOL.length);
            expect(floorTreasureTileOdds(id), id).toBeCloseTo(odds, 15);
            for (const theme of THEMES) {
                for (const band of BANDS) {
                    const key: FloorLootKey = { theme, band, dungeonId: null, floor: 1 };
                    // One number in every dungeon, and in no theme pool.
                    expect(floorItemTileOdds(id, key), `${id} ${theme} ${band}`).toBe(floorTreasureTileOdds(id));
                    expect(floorLootPool(key), `${id} ${theme} ${band}`).not.toContain(id);
                }
            }
        }
        for (const box of DEPOSIT_BOXES) {
            if (box.onFloors) continue;
            expect(counts.has(box.id), box.id).toBe(false);
            expect(floorTreasureTileOdds(box.id), box.id).toBe(0);
        }
        for (const id of [...EVOLUTION_ITEMS, ...MEGA_STONES]) expect(counts.has(id), id).toBe(false);
    });

    it('publishes every pool row at its share of the pool, after the pile and treasure draws', () => {
        const share = (1 - BALANCE.moneyPileChance) * (1 - BALANCE.floorLoot.treasureShare);
        for (const theme of THEMES) {
            for (const band of BANDS) {
                const key: FloorLootKey = { theme, band, dungeonId: null, floor: 1 };
                const pool = floorLootPool(key);
                for (const [id, n] of tally(pool)) {
                    expect(floorItemTileOdds(id, key), `${id} ${theme} ${band}`).toBeCloseTo((share * n) / pool.length, 15);
                }
                for (const id of [...EVOLUTION_ITEMS, ...MEGA_STONES]) {
                    expect(floorItemTileOdds(id, key), id).toBe(0);
                }
            }
        }
    });

    it('finds a vitamin as often as a Golden Seed, and a common evolution item in a Pretty Box as often again (#5821)', () => {
        // Discord pass 2026-12-06: "far rarer than Golden Seeds", "100+
        // boxes for a few stones". Each vitamin is its own floor row at a
        // Golden Seed's weight, and the Pretty Box lies on a floor at the
        // same weight, so some common evolution item turns up per item tile
        // as often as a Golden Seed does. Since v16 a Golden Seed lies on
        // floors only from DL 41 (the late band), so the comparison is on a
        // late floor with no theme, where the seed is at its base weight;
        // the box's odds are the same everywhere. Generator 22 took four
        // furniture rows out of the pools and left the boxes' share alone, so
        // a Golden Seed is likelier than a stone by just what its pool lost.
        const late: FloorLootKey = { ...NEUTRAL_LOOT_KEY, band: 'late' };
        const golden = floorItemTileOdds('golden_seed', late);
        expect(golden).toBeGreaterThan(0);
        expect(floorItemTileOdds('golden_seed', NEUTRAL_LOOT_KEY)).toBe(0);
        for (const id of ['protein', 'iron', 'calcium', 'zinc']) {
            expect(floorItemTileOdds(id, late), id).toBe(golden);
        }
        const common = evolutionItemsInBand('common');
        const anyCommon = common.reduce((sum, id) => sum + floorBoxPrizeOdds(id), 0);
        const pool = floorLootPool(late).length;
        const poolUntilV22 = pool + 4 * BALANCE.floorLoot.poolResolution;
        const goldenUntilV22 = (golden * pool) / poolUntilV22;
        expect(anyCommon).toBeCloseTo(goldenUntilV22, 12);
        expect(TREASURE_RATES.waterStone.perFloorItemTile).toBeCloseTo(goldenUntilV22 / common.length, 12);
        // The special and treasure bands stay behind a Key (#5498).
        for (const id of [...evolutionItemsInBand('special'), ...evolutionItemsInBand('treasure')]) {
            expect(floorBoxPrizeOdds(id), id).toBe(0);
        }
    });

    it('rolls each item tile by the published odds: 40,000 tiles a band through the real loot roll', () => {
        // `processGenerationResult` is the roll every built floor, treasure
        // room and chamber goes through; a dense grid of item tiles feeds it
        // what thousands of floors would, without building them. One grid a
        // band, each on a different theme, so every band's gate and a theme's
        // multipliers are both under the draw.
        const SIDE = 200;
        const tiles: Tile[][] = [];
        for (let x = 0; x < SIDE; x++) {
            tiles[x] = [];
            for (let y = 0; y < SIDE; y++) {
                const tile = new Tile();
                tile.terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
                tile.spawn_or_visibility_flags.f_item = true;
                tiles[x][y] = tile;
            }
        }
        const RUNS: readonly { key: FloorLootKey; seed: number }[] = [
            { key: NEUTRAL_LOOT_KEY, seed: 0x1001 },
            { key: { theme: 'orchard', band: 'middle', dungeonId: null, floor: 1 }, seed: 0x2002 },
            { key: { theme: 'highland', band: 'late', dungeonId: null, floor: 1 }, seed: 0x3003 },
            { key: { theme: 'mystic', band: 'deep', dungeonId: null, floor: 1 }, seed: 0x4004 },
        ];
        const all = new Map<string, number>();
        let n = 0;
        for (const { key, seed } of RUNS) {
            seedGameplayRng(seed);
            const state = new DungeonStateManager();
            state.processGenerationResult(tiles, key);
            const observed = tally(state.getItemLocations().map(item => item.itemKey));
            const rolls = SIDE * SIDE;
            const expected = new Map<string, number>();
            addExpected(expected, key, rolls);
            // Every row of this band's pool at its weight, all at once.
            expectFit(observed, expected, `floor loot, ${key.theme} ${key.band}`);
            for (const [id, count] of observed) all.set(id, (all.get(id) ?? 0) + count);
            n += rolls;
        }

        // The treasure rows are one number in every band, so they pool.
        const at = (id: string) => all.get(id) ?? 0;
        expectRate(at(POKE_MONEY_ITEM_ID), n, TREASURE_RATES.floorLoot.moneyPileShare, 'Poké piles');
        expectRate(at(SEALED_KEY_ITEM_ID), n, TREASURE_RATES.floorLoot.keyPerItemTile, 'Key');
        for (const [id, p] of Object.entries(TREASURE_RATES.floorLoot.boxPerItemTile)) {
            expectRate(at(id), n, p, id);
        }
        const boxes = DEPOSIT_BOXES.reduce((sum, box) => sum + at(box.id), 0);
        expectRate(boxes, n, TREASURE_RATES.floorLoot.anyBoxPerItemTile, 'any box');
    });
});

describe('the box in a sealed chamber: chamberTreasure', () => {
    it('weighs each box by its tier, per box: 6 : 9 : 4 by tier today', () => {
        // The weights are per box (see `CHAMBER_TIER_WEIGHTS`), so the tier
        // odds are boxes-in-tier × weight. The comment above
        // `CHAMBER_TIER_WEIGHTS` quotes today's 6 : 9 : 4 out of 19; this
        // fails when a weight or a box changes without that comment.
        const parts = ([1, 2, 3] as const).map(
            tier => DEPOSIT_BOXES.filter(box => box.tier === tier).length * CHAMBER_TIER_WEIGHTS[tier],
        );
        expect(parts, 'update the comment on CHAMBER_TIER_WEIGHTS').toEqual([6, 9, 4]);
        const total = parts.reduce((a, b) => a + b, 0);
        for (const tier of [1, 2, 3] as const) {
            expect(chamberTierOdds(tier)).toBeCloseTo(parts[tier - 1] / total, 12);
            expect(TREASURE_RATES.chamberBox.byTier[tier]).toBe(chamberTierOdds(tier));
        }
    });

    it('draws each box at its configured odds over 20,000 floor seeds at each of three depths', () => {
        // Shallow end, mid-ramp and deep end. The seeds are the same at every
        // depth, so the tier counts must come out identical across them too
        // (depth only moves which tier-2 box a tier-2 draw holds).
        const RUNS = 1000;
        const FLOORS = 20;
        const n = RUNS * FLOORS;
        let tiersAtFirstDepth: number[] | undefined;
        for (const dl of [1, 45, 100]) {
            const boxes = new Map<string, number>();
            for (let run = 0; run < RUNS; run++) {
                for (let floor = 1; floor <= FLOORS; floor++) {
                    const box = chamberTreasure(floorSeedFrom(runSeed(0xb0bed, run), floor), dl);
                    boxes.set(box, (boxes.get(box) ?? 0) + 1);
                }
            }
            const tiers = ([1, 2, 3] as const).map(tier =>
                DEPOSIT_BOXES.filter(box => box.tier === tier).reduce((sum, box) => sum + (boxes.get(box.id) ?? 0), 0),
            );
            for (const tier of [1, 2, 3] as const) {
                expectRate(tiers[tier - 1], n, chamberTierOdds(tier), `DL ${dl}: tier ${tier}`);
            }
            tiersAtFirstDepth ??= tiers;
            expect(tiers, `DL ${dl}: tier counts moved with depth`).toEqual(tiersAtFirstDepth);
            expectFit(
                boxes,
                new Map(DEPOSIT_BOXES.map(box => [box.id, n * chamberBoxOdds(box.id, dl)])),
                `DL ${dl}: chamber boxes`,
            );
        }
    });

    it('ramps the tier-2 box from the shallow weights to the deep ones: DL 1, 10, 45, 80 and 100', () => {
        // Exact. The shares are the config's weights normalized, held flat
        // outside [shallowLevel, deepLevel] and linear inside it.
        const share = (weights: Readonly<Record<string, number>>) => {
            const total = TIER2_BOXES.reduce((sum, id) => sum + weights[id], 0);
            return Object.fromEntries(TIER2_BOXES.map(id => [id, weights[id] / total]));
        };
        const shallow = share(RAMP.shallow);
        const deep = share(RAMP.deep);
        const mid = (RAMP.shallowLevel + RAMP.deepLevel) / 2;
        const expected: [number, Record<string, number>][] = [
            [1, shallow],
            [RAMP.shallowLevel, shallow],
            [mid, Object.fromEntries(TIER2_BOXES.map(id => [id, (shallow[id] + deep[id]) / 2]))],
            [RAMP.deepLevel, deep],
            [100, deep],
        ];
        // Today's ramp: the five levels the owner's ruling names.
        expect(expected.map(([dl]) => dl), 'the ramp moved: update this list').toEqual([1, 10, 45, 80, 100]);
        for (const [dl, want] of expected) {
            const got = tier2BoxWeightsAt(dl);
            expect(Object.keys(got).sort(byId), `DL ${dl}`).toEqual([...TIER2_BOXES].sort(byId));
            for (const id of TIER2_BOXES) {
                expect(got[id as keyof typeof got], `DL ${dl}: ${id}`).toBeCloseTo(want[id], 12);
                expect(tier2BoxOdds(id, dl), `DL ${dl}: ${id}`).toBe(got[id as keyof typeof got]);
                expect(chamberBoxOdds(id, dl), `DL ${dl}: ${id}`).toBeCloseTo(chamberTierOdds(2) * want[id], 12);
            }
        }
        expect(TREASURE_RATES.chamberBox.tier2Box.shallowLevel).toBe(RAMP.shallowLevel);
        expect(TREASURE_RATES.chamberBox.tier2Box.deepLevel).toBe(RAMP.deepLevel);
        expect(TREASURE_RATES.chamberBox.tier2Box.shallow).toEqual(tier2BoxWeightsAt(RAMP.shallowLevel));
        expect(TREASURE_RATES.chamberBox.tier2Box.deep).toEqual(tier2BoxWeightsAt(RAMP.deepLevel));
        // Tiers 1 and 3 do not move with depth.
        for (const box of DEPOSIT_BOXES) {
            if (box.tier === 2) continue;
            expect(TREASURE_RATES.chamberBox.byBox.deep[box.id], box.id).toBe(
                TREASURE_RATES.chamberBox.byBox.shallow[box.id],
            );
        }
    });
});

describe('what a box holds: openDepositBox', () => {
    it('gives each prize of its box on 1/pool of [0,1), and never undefined', () => {
        // Exact, not sampled: prize k owns the rolls [k/P, (k+1)/P), up to
        // the rounding of roll × P at the two ends (a few ulps). Both ends
        // of every interval are checked, so each prize's share of the roll
        // range is 1/P to within 1e-12 and every prize can come out.
        const EDGE = 1e-12;
        for (const box of DEPOSIT_BOXES) {
            const prizes = depositBoxPrizesFor(box.id);
            const size = prizes.length;
            expect(TREASURE_RATES.boxPrizes.poolSize[box.id]).toBe(size);
            expect(TREASURE_RATES.boxPrizes.perPrize[box.id]).toBe(1 / size);
            for (let k = 0; k < size; k++) {
                const first = k === 0 ? 0 : k / size + EDGE;
                const last = (k + 1) / size - EDGE;
                expect(openDepositBox(box.id, first), `${box.id} roll ${first}`).toBe(prizes[k]);
                expect(openDepositBox(box.id, last), `${box.id} roll ${last}`).toBe(prizes[k]);
            }
            expect(openDepositBox(box.id, 1 - Number.EPSILON / 2)).toBe(prizes[size - 1]);
        }
    });

    it('fills each tier-2 box from its own bands, and the three together from every evolution item', () => {
        // The old single 1/28 draw is gone on purpose (#5498 option 2).
        const bands = BALANCE.evolutionItems.tier2BoxBands;
        for (const id of TIER2_BOXES) {
            const want = bands[id as keyof typeof bands].flatMap(band => evolutionItemsInBand(band)).sort(byId);
            expect(depositBoxPrizesFor(id), id).toEqual(want);
        }
        // Today's pools by size: 9 common, 16 special, 16 special + 3 treasure.
        expect(TIER2_BOXES.map(id => depositBoxPrizesFor(id).length)).toEqual([9, 16, 19]);
        const union = new Set(TIER2_BOXES.flatMap(id => depositBoxPrizesFor(id)));
        expect([...union].sort(byId)).toEqual([...EVOLUTION_ITEMS].sort(byId));
        expect([...union].sort(byId)).toEqual(depositBoxPrizes(2));
    });

    it('puts a Water Stone in the Pretty Box only, 1/9 of one, and derives its odds by depth', () => {
        const holders = TIER2_BOXES.filter(id => depositBoxPrizesFor(id).includes('water_stone'));
        expect(holders).toEqual(['box_pretty']);
        const pretty = depositBoxPrizesFor('box_pretty').length;
        expect(TREASURE_RATES.waterStone.perPrettyBox).toBe(1 / pretty);
        expect(pretty).toBe(9);
        for (const [end, dl] of [['shallow', RAMP.shallowLevel], ['deep', RAMP.deepLevel]] as const) {
            const perBox = tier2BoxWeightsAt(dl).box_pretty / pretty;
            expect(TREASURE_RATES.waterStone.perTier2Box[end], end).toBeCloseTo(perBox, 12);
            expect(TREASURE_RATES.waterStone.perChamber[end], end).toBeCloseTo(chamberTierOdds(2) * perBox, 12);
            expect(chamberPrizeOdds('water_stone', dl), end).toBe(TREASURE_RATES.waterStone.perChamber[end]);
        }
        // Evolution items are on no counter and no floor: tier-2 boxes are
        // where a Water Stone is found.
        expect(TREASURE_RATES.waterStone.greenCounter).toBe(0);
        expect(TREASURE_RATES.waterStone.importStall).toBe(0);
        expect(floorItemTileOdds('water_stone', NEUTRAL_LOOT_KEY)).toBe(0);
    });

    it('puts a ribbon-type item in the Deluxe Box only, 3/19 of one: ~0.8% of a tier-2 box shallow, ~4.7% deep', () => {
        const ribbons = evolutionItemsInBand('treasure');
        expect(TREASURE_RATES.ribbonType.items).toEqual(ribbons);
        for (const id of TIER2_BOXES) {
            const held = depositBoxPrizesFor(id).filter(item => ribbons.includes(item)).sort(byId);
            expect(held, id).toEqual(id === 'box_deluxe' ? ribbons : []);
        }
        const deluxe = depositBoxPrizesFor('box_deluxe').length;
        expect(TREASURE_RATES.ribbonType.perDeluxeBox).toBeCloseTo(ribbons.length / deluxe, 12);
        expect([ribbons.length, deluxe]).toEqual([3, 19]);
        for (const [end, dl] of [['shallow', RAMP.shallowLevel], ['deep', RAMP.deepLevel]] as const) {
            const perBox = (tier2BoxWeightsAt(dl).box_deluxe * ribbons.length) / deluxe;
            expect(TREASURE_RATES.ribbonType.perTier2Box[end], end).toBeCloseTo(perBox, 12);
            expect(tier2BoxPrizeOdds(ribbons, dl), end).toBe(TREASURE_RATES.ribbonType.perTier2Box[end]);
            expect(TREASURE_RATES.ribbonType.perChamber[end], end).toBeCloseTo(chamberTierOdds(2) * perBox, 12);
        }
        // The two ends #2236 pins in its comment on `tier2BoxByDepth`.
        expect(TREASURE_RATES.ribbonType.perTier2Box.shallow).toBeCloseTo(0.008, 3);
        expect(TREASURE_RATES.ribbonType.perTier2Box.deep).toBeCloseTo(0.047, 3);
        // And flat outside the ramp: DL 1 is the shallow end, DL 100 the deep one.
        expect(tier2BoxPrizeOdds(ribbons, 1)).toBe(TREASURE_RATES.ribbonType.perTier2Box.shallow);
        expect(tier2BoxPrizeOdds(ribbons, 100)).toBe(TREASURE_RATES.ribbonType.perTier2Box.deep);
    });

    it('draws tier 1 from the earn-only list, the Luminous Ribbon among it', () => {
        const pool = depositBoxPrizes(1);
        expect(pool).toContain('luminous_ribbon');
        expect(TREASURE_RATES.luminousRibbon.perTier1Box).toBe(1 / pool.length);
        expect(TREASURE_RATES.luminousRibbon.perChamber).toBeCloseTo(chamberTierOdds(1) / pool.length, 12);
        // Only the tier-1 boxes among the floor boxes hold one.
        const tier1PerItemTile = DEPOSIT_BOXES.filter(box => box.tier === 1)
            .reduce((sum, box) => sum + floorTreasureTileOdds(box.id), 0);
        expect(TREASURE_RATES.luminousRibbon.perFloorItemTile).toBeCloseTo(tier1PerItemTile / pool.length, 12);
    });
});

describe('evolution stalls: floorStallStock and layShopWares (#5498)', () => {
    // One dungeon of each band, at its own dungeon level.
    const SAMPLE: readonly { id: string; band: StallBand }[] = [
        { id: 'crystal-crossing', band: 'common' },
        { id: 'hidden-highland', band: 'special' },
    ];
    const dlOf = (id: string) => dungeonLevel(DUNGEON_REGISTRY.find(d => d.id === id)!.index);
    const { min: MIN_STOCK, max: MAX_STOCK } = BALANCE.evolutionItems.stallStockSize;

    /**
     * A built floor's stall, without building the floor: one room of plain
     * ground whose 3×3 interior is carpet, enough for the biggest shelf. The
     * stall itself is the real `layShopWares` over it.
     */
    function carpetState(): DungeonStateManager {
        const SIDE = 5;
        const tiles: Tile[][] = [];
        for (let x = 0; x < SIDE; x++) {
            tiles[x] = [];
            for (let y = 0; y < SIDE; y++) {
                const tile = new Tile();
                tile.terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
                tile.terrain_flags.f_in_kecleon_shop = x > 0 && y > 0 && x < SIDE - 1 && y < SIDE - 1;
                tiles[x][y] = tile;
            }
        }
        const state = new DungeonStateManager();
        state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
        expect(state.getShopTiles().length).toBeGreaterThanOrEqual(MAX_STOCK);
        return state;
    }

    it('publishes which dungeons have stalls, the band each sells, and the shelf odds, from the config', () => {
        const rates = TREASURE_RATES.evolutionStall;
        expect(rates.dungeons).toEqual(EVOLUTION_STALL_DUNGEONS);
        for (const band of ['common', 'special'] as const) {
            const want = Object.keys(EVOLUTION_STALL_DUNGEONS).filter(id => EVOLUTION_STALL_DUNGEONS[id] === band);
            expect(rates.dungeonsByBand[band], band).toEqual(want);
            expect(evolutionStallDungeons(band), band).toEqual(want);
            const pool = evolutionItemsInBand(band);
            expect(rates.poolSize[band], band).toBe(pool.length);
            const shelf = (MIN_STOCK + MAX_STOCK) / 2 / pool.length;
            expect(rates.perItemPerEvolutionStall[band], band).toBeCloseTo(shelf, 12);
            expect(rates.perItemPerStall[band], band).toBeCloseTo(BALANCE.evolutionItems.stallShare * shelf, 12);
            for (const id of pool) {
                expect(evolutionStallShelfOdds(id, band), id).toBe(rates.perItemPerEvolutionStall[band]);
                expect(evolutionStallOdds(id, band), id).toBe(rates.perItemPerStall[band]);
            }
        }
        expect(rates.stallShare).toBe(BALANCE.evolutionItems.stallShare);
        expect(rates.stockSize).toEqual({ min: MIN_STOCK, max: MAX_STOCK, mean: (MIN_STOCK + MAX_STOCK) / 2 });
        // Today: 3 to 5 items, so 4/9 of a common shelf and 4/16 of a special one.
        expect([rates.poolSize.common, rates.poolSize.special]).toEqual([9, 16]);
        // The treasure band is on no shelf.
        for (const id of evolutionItemsInBand('treasure')) {
            expect(evolutionStallShelfOdds(id, 'common') + evolutionStallShelfOdds(id, 'special'), id).toBe(0);
        }
    });

    it('sells a Water Stone in the common-band dungeons only, on 4/9 of their evolution stalls', () => {
        const rates = TREASURE_RATES.waterStone;
        expect(rates.stallDungeons).toEqual(evolutionStallDungeons('common'));
        expect(rates.perEvolutionStall).toBe(TREASURE_RATES.evolutionStall.perItemPerEvolutionStall.common);
        expect(rates.perEvolutionStall).toBeCloseTo(4 / 9, 12);
        expect(rates.perStall).toBe(TREASURE_RATES.evolutionStall.perItemPerStall.common);
        expect(evolutionStallShelfOdds('water_stone', 'special')).toBe(0);
    });

    it('rolls an evolution stall on stallShare of floor seeds, of its band only, every item at its shelf odds', () => {
        // `floorStallStock` is the call `layShopWares` makes. 4,000 floor
        // seeds a dungeon: the share to ±0.035, each common item's shelf
        // odds over ~1,600 evolution stalls (±0.056) and the whole band at
        // once by a chi-square.
        const RUNS = 200;
        const FLOORS = 20;
        const n = RUNS * FLOORS;
        for (const { id, band } of SAMPLE) {
            const dl = dlOf(id);
            const pool = evolutionItemsInBand(band);
            const inPool = new Set(pool);
            const wrong: string[] = [];
            const shelved: string[] = [];
            let evolution = 0;
            for (let run = 0; run < RUNS; run++) {
                for (let floor = 1; floor <= FLOORS; floor++) {
                    const seed = floorSeedFrom(runSeed(0xe5a11, run), floor);
                    // The ordinary shelf is `dungeonShopStock`, sampled on its
                    // own above; only its band is read here.
                    if (evolutionStallBand(id, seed) === null) {
                        if (floor === 1 && floorStallStock(seed, dl, id).band !== null) wrong.push(`${seed}: band`);
                        continue;
                    }
                    const { band: got, stock } = floorStallStock(seed, dl, id);
                    evolution++;
                    if (got !== band) wrong.push(`${seed}: ${got} stall`);
                    if (stock.length < MIN_STOCK || stock.length > MAX_STOCK) wrong.push(`${seed}: ${stock.length} items`);
                    if (new Set(stock.map(row => row.itemKey)).size !== stock.length) wrong.push(`${seed}: a repeat`);
                    for (const row of stock) {
                        if (!inPool.has(row.itemKey)) wrong.push(`${seed}: ${row.itemKey} on a ${band} stall`);
                        shelved.push(row.itemKey);
                    }
                }
            }
            expect(wrong, id).toEqual([]);
            expectRate(evolution, n, TREASURE_RATES.evolutionStall.stallShare, `${id}: evolution stalls`);
            const perStall = TREASURE_RATES.evolutionStall.perItemPerEvolutionStall[band];
            const seen = tally(shelved);
            for (const item of pool) expect(seen.get(item) ?? 0, `${id}: ${item} never stocked`).toBeGreaterThan(0);
            expectFit(seen, new Map(pool.map(item => [item, evolution * perStall])), `${id}: shelf`);
            if (band === 'common') {
                expectRate(seen.get('water_stone') ?? 0, evolution, TREASURE_RATES.waterStone.perEvolutionStall, 'Water Stone');
            }
        }
        // No other dungeon, and no run without one, ever rolls one.
        for (const id of ['tiny-woods', null]) {
            for (let i = 0; i < 2000; i++) expect(evolutionStallBand(id, hash32(0x5e11 + i)), String(id)).toBeNull();
        }
    });

    it('lays the whole evolution shelf on the carpet through layShopWares, and reaches every item of the band', () => {
        const state = carpetState();
        for (const { id, band } of SAMPLE) {
            const dl = dlOf(id);
            const pool = evolutionItemsInBand(band);
            const laidItems = new Set<string>();
            const wrong: string[] = [];
            let stalls = 0;
            for (let i = 0; stalls < 120 && i < 2000; i++) {
                const seed = floorSeedFrom(runSeed(0x1a1d, i), 1 + (i % 20));
                if (evolutionStallBand(id, seed) === null) continue;
                stalls++;
                const laid = layShopWares(state, seed, dl, id);
                const { stock } = floorStallStock(seed, dl, id);
                if (laid.band !== band) wrong.push(`${seed}: laid a ${laid.band} stall`);
                if (laid.map(row => row.itemKey).join() !== stock.map(row => row.itemKey).join()) {
                    wrong.push(`${seed}: laid ${laid.length} of ${stock.length}`);
                }
                const onCarpet = state
                    .getShopTiles()
                    .map(({ x, y }) => state.getTileStateAt(x, y)?.hasItem?.itemKey)
                    .filter((key): key is string => key !== undefined);
                if (onCarpet.length !== laid.length) wrong.push(`${seed}: ${onCarpet.length} items on the carpet`);
                for (const key of onCarpet) {
                    if (ITEM_REGISTRY[key].evolutionBand !== band) wrong.push(`${seed}: ${key} on the carpet`);
                    laidItems.add(key);
                }
            }
            expect(stalls, id).toBe(120);
            expect(wrong, id).toEqual([]);
            expect([...laidItems].sort(byId), id).toEqual(pool);
        }
    });

    it('builds an evolution stall on a real floor of each sample dungeon (the sim passes the dungeon)', () => {
        // Seeds whose stall would be an evolution one, built until one of
        // them has a stall at all (a floor builds one a tenth of the time).
        for (const { id, band } of SAMPLE) {
            const dl = dlOf(id);
            let found: ReturnType<typeof simulateFloor> | undefined;
            for (let i = 0; !found && i < 400; i++) {
                const seed = floorSeedFrom(runSeed(0xb111d, i), 1 + (i % 10));
                if (evolutionStallBand(id, seed) === null) continue;
                const floor = simulateFloor(seed, dl, false, id);
                if (floor.wares.length > 0) found = floor;
            }
            expect(found, `${id}: no stall built`).toBeDefined();
            expect(found!.stallBand).toBe(band);
            for (const ware of found!.wares) expect(ITEM_REGISTRY[ware.itemKey].evolutionBand, ware.itemKey).toBe(band);
        }
    });
});

describe('the green Kecleon counter: dailyShopStock', () => {
    it('never stocks an evolution item or a Mega stone at the items counter', () => {
        // Its candidate table is the proof; the days below are the evidence.
        // Evolution items are kept off by their `shopWeight: 0` alone (the
        // in-dungeon stall filters them by name as well).
        const candidates = new Set(dailyShopCandidates('items').map(([key]) => key));
        for (const id of [...EVOLUTION_ITEMS, ...MEGA_STONES]) expect(candidates.has(id), id).toBe(false);
        for (const id of EVOLUTION_ITEMS) expect(ITEM_REGISTRY[id].shopWeight, id).toBe(0);
        expect(candidates.has('luminous_ribbon')).toBe(true);
    });

    it('computes the inclusion odds of a weighted draw exactly (checked against brute force)', () => {
        // The counter's odds come from `weightedDrawInclusion`; brute-force
        // every pick order on a small table with fractional weights.
        const weights = [1, 0.35, 2, 3, 8, 0.5, 1.5];
        const brute = (left: number[], picks: number, target: number): number => {
            if (picks === 0 || !left.includes(target)) return 0;
            const total = left.reduce((sum, j) => sum + weights[j], 0);
            return left.reduce((sum, j) => {
                const p = weights[j] / total;
                return sum + p * (j === target ? 1 : brute(left.filter(k => k !== j), picks - 1, target));
            }, 0);
        };
        const all = weights.map((_, j) => j);
        for (let target = 0; target < weights.length; target++) {
            const odds = weightedDrawInclusion(weights, target, 5);
            for (let n = 1; n <= 5; n++) {
                expect(odds[n - 1], `row ${target}, ${n} picks`).toBeCloseTo(brute(all, n, target), 7);
            }
        }
    });

    it('lists a Luminous Ribbon at its configured odds over 1,000 game days', () => {
        const days = dayKeys(1000);
        let seen = 0;
        const forbidden: string[] = [];
        for (const day of days) {
            const stock = dailyShopStock(day, 1, 'items');
            for (const row of stock) {
                const item = ITEM_REGISTRY[row.itemKey];
                if (item.evolutionItem || item.megaStone) forbidden.push(`${day}: ${row.itemKey}`);
                if (row.itemKey === 'luminous_ribbon') seen++;
            }
        }
        expect(forbidden).toEqual([]);
        const p = TREASURE_RATES.luminousRibbon.greenCounterByRankTier[1];
        expect(p).toBe(greenCounterOdds('luminous_ribbon', [1])[0]);
        expectRate(seen, days.length, p, 'Luminous Ribbon at the green counter (rank tier 1)');
        // A bigger rank stocks more rows, so the odds only grow with rank.
        const byRank = Object.values(TREASURE_RATES.luminousRibbon.greenCounterByRankTier);
        for (let i = 1; i < byRank.length; i++) expect(byRank[i]).toBeGreaterThanOrEqual(byRank[i - 1]);
    });
});

describe('the Kecleon stall in a dungeon: dungeonShopStock', () => {
    it('never stocks a deposit box, an evolution item or a Mega stone', () => {
        const forbidden = new Set([...DEPOSIT_BOXES.map(box => box.id), ...EVOLUTION_ITEMS, ...MEGA_STONES]);
        for (const box of DEPOSIT_BOXES) expect(ITEM_REGISTRY[box.id].shopWeight, box.id).toBe(0);
        const found: string[] = [];
        for (let seed = 0; seed < 400; seed++) {
            const dl = 1 + (seed % 100);
            for (const ware of dungeonShopStock(floorSeedFrom(runSeed(0x5bf0, seed), 1 + (seed % 20)), dl)) {
                if (forbidden.has(ware.itemKey)) found.push(`seed ${seed}: ${ware.itemKey}`);
            }
        }
        expect(found).toEqual([]);
    });
});

describe('the Pelipper Import stall: importStockForDayKey (the server vault list)', () => {
    it('can never stock an evolution item or a Mega stone', () => {
        // The stall draws only from VAULT_ELIGIBLE_ITEM_IDS, and the
        // server's rule leaves both out.
        for (const id of [...EVOLUTION_ITEMS, ...MEGA_STONES]) {
            expect(isVaultEligible(id), id).toBe(false);
            expect(VAULT_ELIGIBLE_ITEM_IDS.includes(id), id).toBe(false);
            expect(importStallOdds(id), id).toBe(0);
        }
        expect(isVaultEligible('luminous_ribbon')).toBe(true);
    });

    it('lists each vault item, the Luminous Ribbon included, at its configured odds over 20,000 days', () => {
        const days = dayKeys(20_000);
        const listed = new Map<string, number>();
        const wrong: string[] = [];
        let ribbon = 0;
        let rows = 0;
        for (const day of days) {
            const stock = importStockForDayKey(day);
            if (stock.length < MARKET_CONFIG.importStallMin || stock.length > MARKET_CONFIG.importStallMax) {
                wrong.push(`${day}: ${stock.length} rows`);
            }
            for (const row of stock) {
                if (!isVaultEligible(row.itemId)) wrong.push(`${day}: ${row.itemId}`);
                listed.set(row.itemId, (listed.get(row.itemId) ?? 0) + 1);
                if (row.itemId === 'luminous_ribbon') ribbon++;
            }
            rows += stock.length;
        }
        expect(wrong).toEqual([]);
        const p = TREASURE_RATES.luminousRibbon.importStallPerDay;
        expect(p).toBe(importStallOdds('luminous_ribbon'));
        expectRate(ribbon, days.length, p, 'Luminous Ribbon at the Import stall');
        // Every id equally likely: the whole list at once.
        expectFit(
            listed,
            new Map(VAULT_ELIGIBLE_ITEM_IDS.map(id => [id, rows / VAULT_ELIGIBLE_ITEM_IDS.length])),
            'import stall rows',
        );
    });
});
