/**
 * The treasure odds a player can be told (Keys, sealed chambers, deposit
 * boxes, evolution items, the Luminous Ribbon), DERIVED from the config and
 * never written down by hand.
 *
 * Every number here is computed from the table the game itself draws from:
 * `BALANCE` for the per-floor chances, `FLOOR_LOOT_POOL`'s weights for floor
 * loot, `CHAMBER_TIER_WEIGHTS` for the chamber's box, `depositBoxPrizes` for
 * what a box holds, `dailyShopCandidates` / `dailyShopStockSizes` for the
 * green Kecleon counter and the contracts' vault list for Pelipper's Import
 * stall. So a retune moves these numbers with it, and
 * `src/testing/treasure-sim/treasure-rates.spec.ts` runs the real draws
 * (floor generation, the loot roll, `chamberTreasure`, `openDepositBox`,
 * `dailyShopStock`, `importStockForDayKey`) and fails when what they do
 * stops matching what this file says. The wiki renders from here.
 *
 * Every odds value is a probability in [0, 1].
 */
import {
    MARKET_CONFIG,
    VAULT_ELIGIBLE_ITEM_IDS,
} from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { DEPOSIT_BOXES, depositBox } from '../../config/deposit-box.config';
import type { DepositBoxTier } from '../../config/deposit-box.config';
import { ITEM_REGISTRY, SEALED_KEY_ITEM_ID, floorLootEntries } from '../../config/item-registry';
import { RANK_TIERS } from '../../config/rank.config';
import { dailyShopCandidates, dailyShopStockSizes } from '../../config/shops/shop.config';
import { CHAMBER_TIER_WEIGHTS, depositBoxPrizes } from './deposit-box';

const TIERS: readonly DepositBoxTier[] = [1, 2, 3];

// ─── floor loot ───

/** Total entries in the floor loot bag, from each floor-loot row's weight. */
function floorLootTotal(): number {
    return Object.values(ITEM_REGISTRY)
        .filter(item => item.floorLoot)
        .reduce((sum, item) => sum + floorLootEntries(item), 0);
}

/**
 * The share of a floor's item tiles that hold `itemId`: the tiles that are
 * not Poké piles (`BALANCE.moneyPileChance`), times the item's share of the
 * loot bag. Zero for anything that is not floor loot. Shop wares are not
 * item tiles (Kecleon's stall clears the carpet before it lays them).
 */
export function floorItemTileOdds(itemId: string): number {
    const item = ITEM_REGISTRY[itemId];
    if (!item?.floorLoot) return 0;
    return ((1 - BALANCE.moneyPileChance) * floorLootEntries(item)) / floorLootTotal();
}

// ─── the sealed chamber's box ───

/** The chamber's draw weight for one box (`CHAMBER_TIER_WEIGHTS`, per box). */
function chamberWeight(boxId: string): number {
    const box = depositBox(boxId);
    return box ? CHAMBER_TIER_WEIGHTS[box.tier] : 0;
}

/** The odds a sealed chamber holds `boxId`. */
export function chamberBoxOdds(boxId: string): number {
    const total = DEPOSIT_BOXES.reduce((sum, box) => sum + chamberWeight(box.id), 0);
    return chamberWeight(boxId) / total;
}

/** The odds a sealed chamber's box is of `tier`. */
export function chamberTierOdds(tier: DepositBoxTier): number {
    return DEPOSIT_BOXES.filter(box => box.tier === tier).reduce(
        (sum, box) => sum + chamberBoxOdds(box.id),
        0,
    );
}

// ─── what a box holds ───

/** The odds that opening one box of `tier` gives `itemId` (a uniform draw over the tier's pool). */
export function boxPrizeOdds(tier: DepositBoxTier, itemId: string): number {
    const pool = depositBoxPrizes(tier);
    return pool.includes(itemId) ? 1 / pool.length : 0;
}

/** The odds one sealed chamber's box, once Xatu opens it, gives `itemId`. */
export function chamberPrizeOdds(itemId: string): number {
    return TIERS.reduce((sum, tier) => sum + chamberTierOdds(tier) * boxPrizeOdds(tier, itemId), 0);
}

/**
 * The odds one floor item tile is a box that, opened, gives `itemId`. Only
 * the floor-loot boxes (tier 1) count: a tier-2 or tier-3 box is never on a
 * floor.
 */
export function floorBoxPrizeOdds(itemId: string): number {
    return DEPOSIT_BOXES.reduce(
        (sum, box) => sum + floorItemTileOdds(box.id) * boxPrizeOdds(box.tier, itemId),
        0,
    );
}

// ─── the green Kecleon counter ───

/**
 * The odds that `index` is among the first `n` picks of a weighted draw
 * without replacement (each pick proportional to weight among the rows still
 * left), for every n from 1 to `maxPicks`: entry n-1 of the result.
 *
 * Exact up to the quadrature, through the exponential race: give row j a
 * finishing time T_j ~ Exp(w_j); the order the rows finish in IS the
 * successive weighted draw, so row i is in the first n exactly when fewer
 * than n other rows finish before it. Over T_i that is
 *
 *     P(i in first n) = integral over t of w_i e^(-w_i t) P(N(t) < n) dt,
 *
 * N(t) the Poisson-binomial count of other rows finished by t (a small DP).
 * The substitution e^(-w_i t) = (1-u)^m maps t onto u in [0, 1] with each
 * other row's finishing odds 1 - (1-u)^(m w_j / w_i); m is picked so every
 * exponent is at least 2, which keeps the integrand smooth where a light
 * row would otherwise make it steep (near u = 1). Simpson's rule at `STEPS`
 * intervals is then good to about 5e-9 on the weight tables here
 * (the spec checks it against brute force to 5e-8).
 */
export function weightedDrawInclusion(
    weights: readonly number[],
    index: number,
    maxPicks: number,
): number[] {
    const STEPS = 2048;
    const wi = weights[index];
    const others = weights.filter((_, j) => j !== index && weights[j] > 0);
    const out = new Array<number>(maxPicks).fill(0);
    if (!(wi > 0)) return out;
    const lightest = Math.min(wi, ...others);
    const m = Math.max(1, Math.ceil((2 * wi) / lightest));
    const exponents = others.map(wj => (m * wj) / wi);
    const dist = new Float64Array(maxPicks + 1);
    for (let k = 0; k <= STEPS; k++) {
        const left = 1 - k / STEPS;
        // dt-measure in u: d(1 - (1-u)^m) = m (1-u)^(m-1) du.
        const density = m * Math.pow(left, m - 1);
        const simpson = k === 0 || k === STEPS ? 1 : k % 2 === 1 ? 4 : 2;
        if (density === 0) continue;
        dist.fill(0);
        dist[0] = 1;
        for (const e of exponents) {
            const p = 1 - Math.pow(left, e);
            // Counts above maxPicks are never asked about, so they are
            // dropped off the top rather than carried.
            for (let c = maxPicks; c >= 1; c--) dist[c] = dist[c] * (1 - p) + dist[c - 1] * p;
            dist[0] *= 1 - p;
        }
        let below = 0;
        for (let n = 0; n < maxPicks; n++) {
            below += dist[n];
            out[n] += simpson * density * below;
        }
    }
    return out.map(sum => Math.min(1, sum / (3 * STEPS)));
}

/**
 * The odds a day's green Kecleon counter (`dailyShopStock(day, rankTier,
 * 'items')`, and each paid refresh, which is a fresh roll) lists `itemId`,
 * for each rank tier in `rankTiers`. The quadrature runs once per item; the
 * rank tier only moves the stock size.
 */
export function greenCounterOdds(itemId: string, rankTiers: readonly number[]): number[] {
    const candidates = dailyShopCandidates('items');
    const index = candidates.findIndex(([key]) => key === itemId);
    if (index < 0) return rankTiers.map(() => 0);
    const sizesByTier = rankTiers.map(tier => dailyShopStockSizes('items', tier));
    const inclusion = weightedDrawInclusion(
        candidates.map(([, pricing]) => pricing.shopWeight),
        index,
        Math.max(...sizesByTier.flat()),
    );
    return sizesByTier.map(
        sizes => sizes.reduce((sum, size) => sum + inclusion[size - 1], 0) / sizes.length,
    );
}

// ─── Pelipper's Import stall ───

/**
 * The odds a day's Import stall (`importStockForDayKey`) lists `itemId`. It
 * draws a uniform count of rows and then that many distinct ids, uniformly,
 * from the server's vault list, so an eligible id's odds are the mean count
 * over the list's length, and an ineligible one's are zero.
 */
export function importStallOdds(itemId: string): number {
    const pool = VAULT_ELIGIBLE_ITEM_IDS.length;
    if (!VAULT_ELIGIBLE_ITEM_IDS.includes(itemId) || pool === 0) return 0;
    const { importStallMin: min, importStallMax: max } = MARKET_CONFIG;
    let rows = 0;
    for (let count = min; count <= max; count++) rows += Math.min(count, pool);
    return rows / (max - min + 1) / pool;
}

// ─── the table ───

/** The rank tiers a player can hold, for the counter odds that depend on one. */
const RANK_TIER_NUMBERS: readonly number[] = RANK_TIERS.map(row => row.tier);

function byRankTier(itemId: string): Readonly<Record<number, number>> {
    const odds = greenCounterOdds(itemId, RANK_TIER_NUMBERS);
    return Object.fromEntries(RANK_TIER_NUMBERS.map((tier, i) => [tier, odds[i]]));
}

function byTier(odds: (tier: DepositBoxTier) => number): Readonly<Record<DepositBoxTier, number>> {
    return { 1: odds(1), 2: odds(2), 3: odds(3) };
}

/** The ids the table spells out. */
const LUMINOUS_RIBBON_ID = 'luminous_ribbon';
const WATER_STONE_ID = 'water_stone';

function computeTreasureRates() {
    const tier1Boxes = DEPOSIT_BOXES.filter(box => box.tier === 1).map(box => box.id);
    return {
        sealedChamber: {
            /** A regular floor carries a sealed staircase. */
            perFloor: BALANCE.sealedChamberChance,
            /** Floor-table items strewn in a chamber beside its one box. */
            itemsBesideBox: BALANCE.sealedChamberItems,
        },
        floorLoot: {
            /** An item tile is a Poké pile instead of an item. */
            moneyPileShare: BALANCE.moneyPileChance,
            /** An item tile holds a Key. */
            keyPerItemTile: floorItemTileOdds(SEALED_KEY_ITEM_ID),
            /** An item tile holds this tier-1 box. */
            boxPerItemTile: Object.fromEntries(
                tier1Boxes.map(id => [id, floorItemTileOdds(id)]),
            ) as Readonly<Record<string, number>>,
            /** An item tile holds any box (tier 1 only; tiers 2 and 3 are never floor loot). */
            anyBoxPerItemTile: tier1Boxes.reduce((sum, id) => sum + floorItemTileOdds(id), 0),
        },
        chamberBox: {
            byBox: Object.fromEntries(
                DEPOSIT_BOXES.map(box => [box.id, chamberBoxOdds(box.id)]),
            ) as Readonly<Record<string, number>>,
            byTier: byTier(chamberTierOdds),
        },
        boxPrizes: {
            /** How many prizes each tier's box draws from (uniformly). */
            poolSize: byTier(tier => depositBoxPrizes(tier).length),
            /** One prize's odds when a box of that tier is opened. */
            perPrize: byTier(tier => 1 / depositBoxPrizes(tier).length),
        },
        waterStone: {
            perTier2Box: boxPrizeOdds(2, WATER_STONE_ID),
            perChamber: chamberPrizeOdds(WATER_STONE_ID),
            /** Evolution items are on no counter and no floor: tier-2 boxes are the only find. */
            greenCounter: greenCounterOdds(WATER_STONE_ID, RANK_TIER_NUMBERS)[0],
            importStall: importStallOdds(WATER_STONE_ID),
        },
        luminousRibbon: {
            perTier1Box: boxPrizeOdds(1, LUMINOUS_RIBBON_ID),
            perChamber: chamberPrizeOdds(LUMINOUS_RIBBON_ID),
            /** A floor item tile is a tier-1 box that holds one. */
            perFloorItemTile: floorBoxPrizeOdds(LUMINOUS_RIBBON_ID),
            /** One day's green Kecleon stock (or one refresh), by the player's rank tier. */
            greenCounterByRankTier: byRankTier(LUMINOUS_RIBBON_ID),
            /** One day's Import stall. */
            importStallPerDay: importStallOdds(LUMINOUS_RIBBON_ID),
        },
    } as const;
}

export type TreasureRates = ReturnType<typeof computeTreasureRates>;

/**
 * The table, computed from the config at module load (a few milliseconds:
 * the green-counter odds are a quadrature, see `weightedDrawInclusion`).
 */
export const TREASURE_RATES: TreasureRates = computeTreasureRates();
