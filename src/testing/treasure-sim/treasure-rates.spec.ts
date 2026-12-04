import { describe, expect, it } from 'vitest';
import {
    MARKET_CONFIG,
    VAULT_ELIGIBLE_ITEM_IDS,
    importStockForDayKey,
    isVaultEligible,
} from '@singularity/pmd-contracts';
import { BALANCE } from '../../app/shared/config/balance.config';
import { DEPOSIT_BOXES, depositBox, isDepositBox } from '../../app/shared/config/deposit-box.config';
import type { DepositBoxTier } from '../../app/shared/config/deposit-box.config';
import {
    FLOOR_LOOT_POOL,
    ITEM_REGISTRY,
    POKE_MONEY_ITEM_ID,
    SEALED_KEY_ITEM_ID,
} from '../../app/shared/config/item-registry';
import { dungeonShopStock } from '../../app/shared/config/shops/kecleon-shop.config';
import { dailyShopCandidates, dailyShopStock } from '../../app/shared/config/shops/shop.config';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../app/shared/config/dungeon-registry';
import { floorHasSealedStairs } from '../../app/shared/lib/dungeon-detour/dungeon-detour';
import {
    CHAMBER_TIER_WEIGHTS,
    chamberTreasure,
    depositBoxPrizes,
    openDepositBox,
} from '../../app/shared/lib/items/deposit-box';
import {
    TREASURE_RATES,
    chamberBoxOdds,
    chamberTierOdds,
    floorItemTileOdds,
    greenCounterOdds,
    importStallOdds,
    weightedDrawInclusion,
} from '../../app/shared/lib/items/treasure-rates';
import { Tile, TerrainType } from '../../app/shared/lib/floor-generator';
import { floorSeedFrom, hash32, seedGameplayRng } from '../../app/shared/lib/util/rng';
import { DungeonStateManager } from '../../app/features/dungeon/lib/dungeon-state';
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
 * draw, the floor loot bag, the chamber's box, both counters. Real floor
 * generation is sampled only for what only it can show: that the sealed
 * staircase always finds a tile, what a built floor and chamber hold, and
 * that no tier-2 or tier-3 box lies on one.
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

const tierOf = (id: string): DepositBoxTier | undefined => depositBox(id)?.tier;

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
const MEGA_STONES = Object.values(ITEM_REGISTRY).filter(item => item.megaStone).map(item => item.id);

describe('sealed staircases and chambers (doc 30 §1.3.3)', () => {
    // Five registry dungeons over the three layout tiers, their first ten
    // regular floors (all of them in the shorter ones: 38 floors today),
    // one run each, ~6 ms a floor.
    const DUNGEONS = ['tiny-woods', 'mt-blaze', 'sky-tower', 'water-maze', 'silent-chasm'];
    const FLOORS_EACH = 10;
    // Built on first use rather than at collection, so their cost shows in
    // the test that pays it.
    let built: ReturnType<typeof buildFloors> | undefined;
    const floors = () => (built ??= buildFloors());
    function buildFloors() {
        return DUNGEONS.flatMap(id => {
            const def = DUNGEON_REGISTRY.find(d => d.id === id)!;
            const dl = dungeonLevel(def.index);
            const run = runSeed(0x7e5ea1, def.index);
            const count = Math.min(FLOORS_EACH, def.floors);
            return Array.from({ length: count }, (_, i) => ({
                id,
                floor: i + 1,
                ...simulateFloor(floorSeedFrom(run, i + 1), dl, i + 1 >= def.floors),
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

    it('lays only floor-table items, and never a tier-2 or tier-3 box, on a built floor or its stall', () => {
        const pool = new Set(FLOOR_LOOT_POOL);
        const wrong: string[] = [];
        let stalls = 0;
        for (const f of floors()) {
            const where = `${f.id} floor ${f.floor}`;
            for (const item of f.rolled) {
                if (item.itemKey !== POKE_MONEY_ITEM_ID && !pool.has(item.itemKey)) {
                    wrong.push(`${where}: ${item.itemKey} is not floor loot`);
                }
            }
            for (const item of f.ground) {
                if ((tierOf(item.itemKey) ?? 1) > 1) wrong.push(`${where}: ${item.itemKey} on the ground`);
            }
            if (f.wares.length > 0) stalls++;
            for (const ware of f.wares) {
                if (isDepositBox(ware.itemKey)) wrong.push(`${where}: ${ware.itemKey} on the stall`);
            }
        }
        expect(wrong).toEqual([]);
        expect(stalls, 'the sample built no Kecleon stall').toBeGreaterThan(0);
    });

    it('holds one box on its treasure tile, plus BALANCE.sealedChamberItems floor-table items', () => {
        const CHAMBERS = 2000;
        const pool = new Set(FLOOR_LOOT_POOL);
        const rolled: string[] = [];
        // Offenders are collected and asserted once: an `expect` per item
        // would cost more than the chambers do.
        const wrong: string[] = [];
        for (let i = 0; i < CHAMBERS; i++) {
            const seed = floorSeedFrom(runSeed(0xc4a3b3, i), 1 + (i % 30));
            const chamber = simulateChamber(seed, 1 + (i % 60));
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
        const expected = new Map<string, number>([[POKE_MONEY_ITEM_ID, rolled.length * BALANCE.moneyPileChance]]);
        for (const id of pool) expected.set(id, rolled.length * floorItemTileOdds(id));
        expectFit(tally(rolled), expected, 'items strewn in a chamber');
        // …so a chamber can hold a SECOND box, always a tier-1 one, at the
        // floor-loot rate.
        const extraBoxes = rolled.filter(id => isDepositBox(id));
        expect(extraBoxes.filter(id => tierOf(id) !== 1)).toEqual([]);
        expectRate(
            extraBoxes.length,
            rolled.length,
            TREASURE_RATES.floorLoot.anyBoxPerItemTile,
            'a tier-1 box among the strewn items of a chamber',
        );
    });
});

describe('floor loot: the Key and the tier-1 boxes', () => {
    it('puts exactly each row weight in FLOOR_LOOT_POOL, and no tier-2 or tier-3 box', () => {
        const counts = tally(FLOOR_LOOT_POOL);
        const nonMoney = 1 - BALANCE.moneyPileChance;
        for (const [id, n] of counts) {
            expect(n / FLOOR_LOOT_POOL.length, id).toBeCloseTo(floorItemTileOdds(id) / nonMoney, 12);
        }
        for (const box of DEPOSIT_BOXES) {
            if (box.tier === 1) continue;
            expect(counts.has(box.id), box.id).toBe(false);
            expect(floorItemTileOdds(box.id), box.id).toBe(0);
        }
        for (const id of [...EVOLUTION_ITEMS, ...MEGA_STONES]) expect(counts.has(id), id).toBe(false);
    });

    it('rolls each item tile from that bag: 120,000 tiles through the real loot roll', () => {
        // `processGenerationResult` is the roll every built floor, treasure
        // room and chamber goes through; a dense grid of item tiles feeds it
        // what thousands of floors would, without building them.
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
        const observed = new Map<string, number>();
        let n = 0;
        for (const seed of [0x1001, 0x2002, 0x3003]) {
            seedGameplayRng(seed);
            const state = new DungeonStateManager();
            state.processGenerationResult(tiles);
            for (const item of state.getItemLocations()) {
                observed.set(item.itemKey, (observed.get(item.itemKey) ?? 0) + 1);
                n++;
            }
        }
        expect(n).toBe(3 * SIDE * SIDE);

        const at = (id: string) => observed.get(id) ?? 0;
        expectRate(at(POKE_MONEY_ITEM_ID), n, TREASURE_RATES.floorLoot.moneyPileShare, 'Poké piles');
        expectRate(at(SEALED_KEY_ITEM_ID), n, TREASURE_RATES.floorLoot.keyPerItemTile, 'Key');
        for (const [id, p] of Object.entries(TREASURE_RATES.floorLoot.boxPerItemTile)) {
            expectRate(at(id), n, p, id);
        }
        const boxes = DEPOSIT_BOXES.reduce((sum, box) => sum + at(box.id), 0);
        expectRate(boxes, n, TREASURE_RATES.floorLoot.anyBoxPerItemTile, 'any box');

        // And every other row at its weight, all at once.
        const expected = new Map<string, number>([[POKE_MONEY_ITEM_ID, n * BALANCE.moneyPileChance]]);
        for (const id of new Set(FLOOR_LOOT_POOL)) expected.set(id, n * floorItemTileOdds(id));
        expectFit(observed, expected, 'floor loot');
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

    it('draws each box at its configured odds over 40,000 floor seeds', () => {
        const RUNS = 2000;
        const FLOORS = 20;
        const n = RUNS * FLOORS;
        const boxes = new Map<string, number>();
        for (let run = 0; run < RUNS; run++) {
            for (let floor = 1; floor <= FLOORS; floor++) {
                const box = chamberTreasure(floorSeedFrom(runSeed(0xb0bed, run), floor));
                boxes.set(box, (boxes.get(box) ?? 0) + 1);
            }
        }
        for (const tier of [1, 2, 3] as const) {
            const inTier = DEPOSIT_BOXES.filter(box => box.tier === tier).reduce(
                (sum, box) => sum + (boxes.get(box.id) ?? 0),
                0,
            );
            expectRate(inTier, n, chamberTierOdds(tier), `tier ${tier}`);
        }
        expectFit(
            boxes,
            new Map(DEPOSIT_BOXES.map(box => [box.id, n * chamberBoxOdds(box.id)])),
            'chamber boxes',
        );
    });
});

describe('what a box holds: openDepositBox', () => {
    it('gives each prize of its tier on 1/pool of [0,1), and never undefined', () => {
        // Exact, not sampled: prize k owns the rolls [k/P, (k+1)/P), up to
        // the rounding of roll × P at the two ends (a few ulps). Both ends
        // of every interval are checked, so each prize's share of the roll
        // range is 1/P to within 1e-12 and every prize can come out.
        const EDGE = 1e-12;
        for (const box of DEPOSIT_BOXES) {
            const prizes = depositBoxPrizes(box.tier);
            const size = prizes.length;
            expect(TREASURE_RATES.boxPrizes.poolSize[box.tier]).toBe(size);
            expect(TREASURE_RATES.boxPrizes.perPrize[box.tier]).toBe(1 / size);
            for (let k = 0; k < size; k++) {
                const first = k === 0 ? 0 : k / size + EDGE;
                const last = (k + 1) / size - EDGE;
                expect(openDepositBox(box.id, first), `${box.id} roll ${first}`).toBe(prizes[k]);
                expect(openDepositBox(box.id, last), `${box.id} roll ${last}`).toBe(prizes[k]);
            }
            expect(openDepositBox(box.id, 1 - Number.EPSILON / 2)).toBe(prizes[size - 1]);
        }
    });

    it('draws tier 2 from every evolution item, so a Water Stone is 1/pool of a tier-2 box', () => {
        expect(depositBoxPrizes(2)).toEqual([...EVOLUTION_ITEMS].sort((a, b) => a.localeCompare(b)));
        expect(depositBoxPrizes(2)).toContain('water_stone');
        expect(TREASURE_RATES.waterStone.perTier2Box).toBe(1 / EVOLUTION_ITEMS.length);
        expect(TREASURE_RATES.waterStone.perChamber).toBeCloseTo(
            chamberTierOdds(2) / EVOLUTION_ITEMS.length,
            12,
        );
        // Evolution items are on no counter and no floor: tier-2 boxes are
        // where a Water Stone is found.
        expect(TREASURE_RATES.waterStone.greenCounter).toBe(0);
        expect(TREASURE_RATES.waterStone.importStall).toBe(0);
        expect(floorItemTileOdds('water_stone')).toBe(0);
    });

    it('draws tier 1 from the earn-only list, the Luminous Ribbon among it', () => {
        const pool = depositBoxPrizes(1);
        expect(pool).toContain('luminous_ribbon');
        expect(TREASURE_RATES.luminousRibbon.perTier1Box).toBe(1 / pool.length);
        expect(TREASURE_RATES.luminousRibbon.perChamber).toBeCloseTo(chamberTierOdds(1) / pool.length, 12);
        expect(TREASURE_RATES.luminousRibbon.perFloorItemTile).toBeCloseTo(
            TREASURE_RATES.floorLoot.anyBoxPerItemTile / pool.length,
            12,
        );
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
