/**
 * The treasure odds a player can be told (Keys, sealed chambers, deposit
 * boxes, evolution items, the Luminous Ribbon), DERIVED from the config and
 * never written down by hand.
 *
 * Every number here is computed from the table the game itself draws from:
 * `BALANCE` for the per-floor chances, `TREASURE_SUBPOOL` and the theme ×
 * band pools (`floor-loot-pool.ts`) for floor loot, `CHAMBER_TIER_WEIGHTS` for the chamber's tier, `tier2BoxWeightsAt`
 * for which tier-2 box it holds at a dungeon level, `depositBoxPrizesFor`
 * for what each box holds, `EVOLUTION_STALL_DUNGEONS` and
 * `BALANCE.evolutionItems` for the evolution stalls, `dailyShopCandidates` /
 * `dailyShopStockSizes` for the green Kecleon counter and the contracts'
 * vault list for Pelipper's Import stall. So a retune moves these numbers
 * with it, and `src/testing/treasure-sim/treasure-rates.spec.ts` runs the
 * real draws (floor generation, the loot roll, `chamberTreasure`,
 * `openDepositBox`, `floorStallStock` / `layShopWares`, `dailyShopStock`,
 * `importStockForDayKey`) and fails when what they do stops matching what
 * this file says. The wiki renders from here.
 *
 * Every odds value is a probability in [0, 1]. Where the odds depend on
 * depth (a tier-2 box's choice, and everything inside one), the functions
 * take the dungeon level and the table reports both ends of the ramp:
 * `shallow` at `tier2BoxByDepth.shallowLevel` (and every shallower level),
 * `deep` at `deepLevel` (and every deeper one).
 */
import {
    MARKET_CONFIG,
    VAULT_ELIGIBLE_ITEM_IDS,
} from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { DEPOSIT_BOXES, depositBox } from '../../config/deposit-box.config';
import type { DepositBoxTier } from '../../config/deposit-box.config';
import { ITEM_REGISTRY, SEALED_KEY_ITEM_ID, isHeldBackItem } from '../../config/item-registry';
import { RANK_TIERS } from '../../config/rank.config';
import { EVOLUTION_STALL_DUNGEONS } from '../../config/shops/evolution-stall.config';
import { dungeonStallCandidates } from '../../config/shops/kecleon-shop.config';
import type { StallBand } from '../../config/shops/evolution-stall.config';
import {
    dailyShopCandidates,
    dailyShopStockSizes,
    rolledShopCandidates,
    shopStaples,
} from '../../config/shops/shop.config';
import { CHAMBER_TIER_WEIGHTS, depositBoxPrizesFor, tier2BoxWeightsAt } from './deposit-box';
import { evolutionItemsInBand, itemsInBand } from './evolution-bands';
import { DUNGEON_REGISTRY } from '../../config/dungeon-registry';
import { LOOKALIKE_LOOT } from '../../config/lookalike-loot';
import { TREASURE_SUBPOOL, floorLootPool, isFloorTreasure, lookalikeShare, lookalikesFor } from './floor-loot-pool';
import type { FloorLootKey, LootBand, LootTheme } from './floor-loot-pool';

// ─── floor loot ───

/** How many times `itemId` is in `pool`. */
function entriesIn(pool: readonly string[], itemId: string): number {
    let n = 0;
    for (const id of pool) if (id === itemId) n++;
    return n;
}

/**
 * The share of a floor's item tiles that hold a treasure row (the Key or an
 * `onFloors` box): the tiles that are not Poké piles
 * (`BALANCE.moneyPileChance`), times `treasureShare`, times the row's share
 * of `TREASURE_SUBPOOL`. ONE number in every dungeon, at every depth (§8: a
 * Key is not likelier in a cave than in a meadow). Zero for anything else.
 */
export function floorTreasureTileOdds(itemId: string): number {
    if (!isFloorTreasure(itemId) || TREASURE_SUBPOOL.length === 0) return 0;
    return (
        ((1 - BALANCE.moneyPileChance) * BALANCE.floorLoot.treasureShare * entriesIn(TREASURE_SUBPOOL, itemId)) /
        TREASURE_SUBPOOL.length
    );
}

/**
 * The share of the item tiles of a floor keyed `key` that hold `itemId`,
 * following `DungeonStateManager.rollFloorItem`'s steps. A treasure row is
 * `floorTreasureTileOdds`, whatever the key. A lookalike is its EoS figure
 * on a floor `LOOKALIKE_LOOT` covers (`lookalikesFor`) and zero elsewhere.
 * Any other row is the tiles that are neither a pile, a treasure draw nor a
 * lookalike, times its share of `floorLootPool(key)`. Zero for anything that
 * is not floor loot. Shop wares are not item tiles (Kecleon's stall clears
 * the carpet before it lays them).
 */
export function floorItemTileOdds(itemId: string, key: FloorLootKey): number {
    if (isFloorTreasure(itemId)) return floorTreasureTileOdds(itemId);
    const lookalike = lookalikesFor(key).find(row => row.itemId === itemId);
    if (lookalike) return lookalike.tileOdds;
    if (!ITEM_REGISTRY[itemId]?.floorLoot) return 0;
    const pool = floorLootPool(key);
    if (pool.length === 0) return 0;
    return (
        ((1 - BALANCE.moneyPileChance) *
            (1 - BALANCE.floorLoot.treasureShare) *
            (1 - lookalikeShare(key)) *
            entriesIn(pool, itemId)) /
        pool.length
    );
}

/**
 * The dungeons whose floors can hold `itemId` when no theme × band pool
 * does: a lookalike's (`LOOKALIKE_LOOT`), in registry order. Empty for
 * everything else.
 */
export function lookalikeDungeons(itemId: string): readonly string[] {
    const ids = new Set(LOOKALIKE_LOOT.filter(row => row.itemId === itemId).map(row => row.dungeonId));
    return DUNGEON_REGISTRY.filter(dungeon => ids.has(dungeon.id)).map(dungeon => dungeon.id);
}

/** Every theme a floor can have, the untagged `neutral` included. */
const LOOT_THEMES: readonly LootTheme[] = [
    'neutral',
    ...(Object.keys(BALANCE.floorLoot.themeMultipliers) as LootTheme[]),
];

/** Every level band, shallow to deep. */
const LOOT_BANDS: readonly LootBand[] = BALANCE.floorLoot.bands.map(entry => entry.band);

/**
 * Whether `itemId` can lie loose on some floor: a treasure row, a row in at
 * least one theme × band pool, or a lookalike on its own dungeons' floors
 * (the one kind of floor item that is dungeon-only). A signature range only
 * multiplies a row a pool already holds (a 0, a gated seed, stays 0), so the
 * theme × band pools are every pool there is, as far as membership goes.
 */
function inAnyFloorPool(itemId: string): boolean {
    if (isFloorTreasure(itemId)) return floorTreasureTileOdds(itemId) > 0;
    if (lookalikeDungeons(itemId).length > 0) return true;
    if (!ITEM_REGISTRY[itemId]?.floorLoot) return false;
    return LOOT_THEMES.some(theme =>
        LOOT_BANDS.some(band => floorLootPool({ theme, band, dungeonId: null, floor: 1 }).includes(itemId)),
    );
}

// ─── the sealed chamber's box ───

/** The chamber's tier-draw weight for one box (`CHAMBER_TIER_WEIGHTS`, per box). */
function chamberWeight(boxId: string): number {
    const box = depositBox(boxId);
    return box ? CHAMBER_TIER_WEIGHTS[box.tier] : 0;
}

/** The odds a sealed chamber's box is of `tier`, the same at every depth. */
export function chamberTierOdds(tier: DepositBoxTier): number {
    const total = DEPOSIT_BOXES.reduce((sum, box) => sum + chamberWeight(box.id), 0);
    return DEPOSIT_BOXES.filter(box => box.tier === tier).reduce(
        (sum, box) => sum + chamberWeight(box.id) / total,
        0,
    );
}

/**
 * The odds a tier-2 box is `boxId` at `dungeonLevel` (`tier2BoxWeightsAt`).
 * Zero for anything that is not a tier-2 box.
 */
export function tier2BoxOdds(boxId: string, dungeonLevel: number): number {
    const shares: Readonly<Record<string, number>> = tier2BoxWeightsAt(dungeonLevel);
    return shares[boxId] ?? 0;
}

/**
 * The odds a sealed chamber at `dungeonLevel` holds `boxId`. A tier-1 or
 * tier-3 box is its tier-draw weight's share, at every depth; a tier-2 box
 * is the tier's odds times the depth ramp's share for it.
 */
export function chamberBoxOdds(boxId: string, dungeonLevel: number): number {
    const box = depositBox(boxId);
    if (!box) return 0;
    if (box.tier === 2) return chamberTierOdds(2) * tier2BoxOdds(boxId, dungeonLevel);
    const total = DEPOSIT_BOXES.reduce((sum, row) => sum + chamberWeight(row.id), 0);
    return chamberWeight(boxId) / total;
}

// ─── what a box holds ───

/** The odds that opening one `boxId` gives `itemId` (a uniform draw over that box's own pool). */
export function boxPrizeOdds(boxId: string, itemId: string): number {
    const pool = depositBoxPrizesFor(boxId);
    return pool.includes(itemId) ? 1 / pool.length : 0;
}

/**
 * The odds that one tier-2 box from a chamber at `dungeonLevel`, once Xatu
 * opens it, gives any of `itemIds`: each tier-2 box's share of the ramp
 * times that box's odds of holding one of them.
 */
export function tier2BoxPrizeOdds(itemIds: readonly string[], dungeonLevel: number): number {
    return DEPOSIT_BOXES.filter(box => box.tier === 2).reduce(
        (sum, box) =>
            sum + tier2BoxOdds(box.id, dungeonLevel) * itemIds.reduce((n, id) => n + boxPrizeOdds(box.id, id), 0),
        0,
    );
}

/** The odds one sealed chamber's box at `dungeonLevel`, once Xatu opens it, gives `itemId`. */
export function chamberPrizeOdds(itemId: string, dungeonLevel: number): number {
    return DEPOSIT_BOXES.reduce(
        (sum, box) => sum + chamberBoxOdds(box.id, dungeonLevel) * boxPrizeOdds(box.id, itemId),
        0,
    );
}

/**
 * The odds one floor item tile is a box that, opened, gives `itemId`. Only
 * the floor-loot boxes count (`onFloors`: the tier-1 three and the Pretty
 * Box); the others are never on a floor.
 */
export function floorBoxPrizeOdds(itemId: string): number {
    return DEPOSIT_BOXES.reduce(
        (sum, box) => sum + floorTreasureTileOdds(box.id) * boxPrizeOdds(box.id, itemId),
        0,
    );
}

// ─── evolution stalls ───

/** The bands a stall sells, in `EVOLUTION_BANDS` order (treasure is never sold). */
const STALL_BANDS: readonly StallBand[] = ['common', 'special'];

/** The dungeons whose Kecleon stall can be an evolution stall of `band`, in registry-table order. */
export function evolutionStallDungeons(band: StallBand): string[] {
    return Object.entries(EVOLUTION_STALL_DUNGEONS)
        .filter(([, sells]) => sells === band)
        .map(([id]) => id);
}

/** The mean number of items on an evolution stall's shelf (`stallStockSize`, a uniform count). */
export function evolutionStallMeanStock(): number {
    const { min, max } = BALANCE.evolutionItems.stallStockSize;
    return (min + max) / 2;
}

/**
 * The odds one evolution stall of `band` stocks `itemId`. The shelf is a
 * uniform count of distinct items drawn uniformly without replacement from
 * the band's list, so each item's odds are the mean count over the list's
 * length. Zero for an item of another band (or none).
 */
export function evolutionStallShelfOdds(itemId: string, band: StallBand): number {
    const pool = itemsInBand(band);
    if (!pool.includes(itemId)) return 0;
    return Math.min(1, evolutionStallMeanStock() / pool.length);
}

/**
 * The odds one Kecleon stall in a dungeon that sells `band` stocks
 * `itemId`: that it is an evolution stall (`stallShare`) times the shelf
 * odds. An ordinary stall never stocks an evolution item.
 */
export function evolutionStallOdds(itemId: string, band: StallBand): number {
    return BALANCE.evolutionItems.stallShare * evolutionStallShelfOdds(itemId, band);
}

/** The band of stall that can sell `itemId`, or null (treasure band, or no band's item). */
function stallBandOf(itemId: string): StallBand | null {
    const item = ITEM_REGISTRY[itemId];
    const band = item && !isHeldBackItem(item) ? item.evolutionBand : undefined;
    return band && (STALL_BANDS as readonly string[]).includes(band) ? (band as StallBand) : null;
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
 * rank tier only moves the stock size. A staple (an Apple) is listed every
 * day; every other row is drawn into what the staples leave of the size.
 */
export function greenCounterOdds(itemId: string, rankTiers: readonly number[]): number[] {
    const staples = shopStaples('items');
    if (staples.includes(itemId)) return rankTiers.map(() => 1);
    const candidates = rolledShopCandidates('items');
    const index = candidates.findIndex(([key]) => key === itemId);
    if (index < 0) return rankTiers.map(() => 0);
    const picksByTier = rankTiers.map(tier =>
        dailyShopStockSizes('items', tier).map(size => size - staples.length),
    );
    const inclusion = weightedDrawInclusion(
        candidates.map(([, pricing]) => pricing.shopWeight),
        index,
        Math.max(...picksByTier.flat()),
    );
    return picksByTier.map(
        picks => picks.reduce((sum, n) => sum + (n > 0 ? inclusion[n - 1] : 0), 0) / picks.length,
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

// ─── where one item comes from ───

/** One deposit box that can hold an item, and where that box turns up. */
export interface ItemSourceBox {
    boxId: string;
    tier: DepositBoxTier;
    /** The box is floor loot (an item tile can be one). */
    onFloors: boolean;
    /** A sealed chamber can hold the box, at some depth. */
    inChambers: boolean;
}

/**
 * Every place `itemId` can come from, read off the same odds as the table
 * below: a place is listed exactly when its odds for the item are above
 * zero, so the Luminous Spring's "where to find it" (player reports
 * 2026-12-04) and the published odds cannot disagree after a retune.
 */
export interface ItemSources {
    /** Loose on a dungeon floor: in at least one floor's pool (some theme, some band), a treasure row, or a lookalike. */
    floor: boolean;
    /** The only dungeons whose floors hold it, for a lookalike (`lookalikeDungeons`); empty when `floor` means any. */
    floorDungeons: readonly string[];
    /**
     * The shallowest dungeon level whose Kecleon stalls can stock it, for a
     * row a stall carries only from some depth (`BALANCE.stallMinDungeonLevel`:
     * the Y-Ray Specs); null for every other row.
     */
    stallFromLevel: number | null;
    /** The dungeons whose evolution stalls can stock it, in table order. */
    stallDungeons: readonly string[];
    /** The boxes that can hold it once Xatu opens them, in `DEPOSIT_BOXES` order. */
    boxes: readonly ItemSourceBox[];
    /** The green Kecleon counter in town can list it (some days). */
    greenCounter: boolean;
    /** Pelipper's Import stall can list it (some days). */
    importStall: boolean;
}

const sourcesCache = new Map<string, ItemSources>();

export function itemSources(itemId: string): ItemSources {
    const cached = sourcesCache.get(itemId);
    if (cached) return cached;
    const { shallowLevel, deepLevel } = BALANCE.evolutionItems.tier2BoxByDepth;
    const band = stallBandOf(itemId);
    const stallMinLevel = BALANCE.stallMinDungeonLevel[itemId];
    const sources: ItemSources = {
        floor: inAnyFloorPool(itemId),
        floorDungeons: lookalikeDungeons(itemId),
        stallFromLevel:
            stallMinLevel !== undefined && dungeonStallCandidates(stallMinLevel).some(row => row.key === itemId)
                ? stallMinLevel
                : null,
        stallDungeons: band && evolutionStallOdds(itemId, band) > 0 ? evolutionStallDungeons(band) : [],
        boxes: DEPOSIT_BOXES.filter(box => boxPrizeOdds(box.id, itemId) > 0).map(box => ({
            boxId: box.id,
            tier: box.tier,
            onFloors: floorTreasureTileOdds(box.id) > 0,
            inChambers:
                BALANCE.sealedChamberChance > 0 &&
                (chamberBoxOdds(box.id, shallowLevel) > 0 || chamberBoxOdds(box.id, deepLevel) > 0),
        })),
        // Membership, not `greenCounterOdds`: the odds are a quadrature, and
        // a row with a positive weight among the candidates has odds above zero.
        greenCounter: dailyShopCandidates('items').some(([key, pricing]) => key === itemId && pricing.shopWeight > 0),
        importStall: importStallOdds(itemId) > 0,
    };
    sourcesCache.set(itemId, sources);
    return sources;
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

function byBox(odds: (boxId: string) => number): Readonly<Record<string, number>> {
    return Object.fromEntries(DEPOSIT_BOXES.map(box => [box.id, odds(box.id)]));
}

function byStallBand<T>(value: (band: StallBand) => T): Readonly<Record<StallBand, T>> {
    return { common: value('common'), special: value('special') };
}

/** A depth-dependent rate at the two ends of the tier-2 ramp. */
function atEnds<T>(odds: (dungeonLevel: number) => T): { readonly shallow: T; readonly deep: T } {
    const { shallowLevel, deepLevel } = BALANCE.evolutionItems.tier2BoxByDepth;
    return { shallow: odds(shallowLevel), deep: odds(deepLevel) };
}

/** The ids the table spells out. */
const LUMINOUS_RIBBON_ID = 'luminous_ribbon';
const WATER_STONE_ID = 'water_stone';
const PRETTY_BOX_ID = 'box_pretty';
const DELUXE_BOX_ID = 'box_deluxe';

function computeTreasureRates() {
    const tier1Boxes = DEPOSIT_BOXES.filter(box => box.tier === 1).map(box => box.id);
    const floorBoxes = DEPOSIT_BOXES.filter(box => floorTreasureTileOdds(box.id) > 0).map(box => box.id);
    const tier2Boxes = DEPOSIT_BOXES.filter(box => box.tier === 2).map(box => box.id);
    const ribbonTypes = evolutionItemsInBand('treasure');
    const { shallowLevel, deepLevel } = BALANCE.evolutionItems.tier2BoxByDepth;
    const waterStoneBand = stallBandOf(WATER_STONE_ID);
    const anyOf = (boxId: string, ids: readonly string[]) =>
        ids.reduce((sum, id) => sum + boxPrizeOdds(boxId, id), 0);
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
            keyPerItemTile: floorTreasureTileOdds(SEALED_KEY_ITEM_ID),
            /** An item tile holds this box, for each box a floor can hold (`onFloors`). */
            boxPerItemTile: Object.fromEntries(
                floorBoxes.map(id => [id, floorTreasureTileOdds(id)]),
            ) as Readonly<Record<string, number>>,
            /** An item tile holds any box (the floor-loot boxes; the rest are never on a floor). */
            anyBoxPerItemTile: floorBoxes.reduce((sum, id) => sum + floorTreasureTileOdds(id), 0),
        },
        chamberBox: {
            /** The tier, the same at every depth. */
            byTier: byTier(chamberTierOdds),
            /** Each box, at the two ends of the depth ramp (tiers 1 and 3 equal at both). */
            byBox: atEnds(dl => byBox(id => chamberBoxOdds(id, dl))),
            /**
             * Which tier-2 box a tier-2 draw holds (`tier2BoxWeightsAt`), at
             * the levels where the ramp starts and stops moving.
             */
            tier2Box: {
                shallowLevel,
                deepLevel,
                ...atEnds(
                    dl =>
                        Object.fromEntries(tier2Boxes.map(id => [id, tier2BoxOdds(id, dl)])) as Readonly<
                            Record<string, number>
                        >,
                ),
            },
        },
        /**
         * Evolution stalls (`evolution-stall.config.ts`): on the dungeons
         * listed, a share of the floor's Kecleon stalls sell one band of
         * evolution items instead of the ordinary shelf.
         */
        evolutionStall: {
            /** Each stall dungeon and the band its stalls sell. */
            dungeons: EVOLUTION_STALL_DUNGEONS,
            /** The same, by band: which dungeons to hunt a band in. */
            dungeonsByBand: byStallBand(evolutionStallDungeons),
            /** A Kecleon stall in a stall dungeon is an evolution stall. */
            stallShare: BALANCE.evolutionItems.stallShare,
            /** Distinct items on one evolution stall's shelf (a uniform count), and its mean. */
            stockSize: { ...BALANCE.evolutionItems.stallStockSize, mean: evolutionStallMeanStock() },
            /** How many items each band's shelf draws from. */
            poolSize: byStallBand(band => itemsInBand(band).length),
            /** One item of the band is on one evolution stall's shelf. */
            perItemPerEvolutionStall: byStallBand(band => evolutionStallShelfOdds(itemsInBand(band)[0], band)),
            /** One item of the band is on one Kecleon stall in a dungeon that sells the band. */
            perItemPerStall: byStallBand(band => evolutionStallOdds(itemsInBand(band)[0], band)),
        },
        boxPrizes: {
            /** How many prizes each box draws from (uniformly): a tier-2 box its own bands. */
            poolSize: byBox(id => depositBoxPrizesFor(id).length),
            /** One prize's odds when that box is opened. */
            perPrize: byBox(id => 1 / depositBoxPrizesFor(id).length),
        },
        waterStone: {
            /** A common-band item, so the Pretty Box is the one box that holds it. */
            perPrettyBox: boxPrizeOdds(PRETTY_BOX_ID, WATER_STONE_ID),
            /** One tier-2 box from a chamber, by depth. */
            perTier2Box: atEnds(dl => tier2BoxPrizeOdds([WATER_STONE_ID], dl)),
            perChamber: atEnds(dl => chamberPrizeOdds(WATER_STONE_ID, dl)),
            /** A floor item tile is a Pretty Box that holds one, the same at every depth. */
            perFloorItemTile: floorBoxPrizeOdds(WATER_STONE_ID),
            /** The dungeons whose evolution stalls can sell one (the common band's). */
            stallDungeons: waterStoneBand ? evolutionStallDungeons(waterStoneBand) : [],
            /** One evolution stall in one of those dungeons stocks one. */
            perEvolutionStall: waterStoneBand ? evolutionStallShelfOdds(WATER_STONE_ID, waterStoneBand) : 0,
            /** One Kecleon stall in one of those dungeons stocks one. */
            perStall: waterStoneBand ? evolutionStallOdds(WATER_STONE_ID, waterStoneBand) : 0,
            /** Evolution items are on no counter and never loose on a floor: tier-2 boxes are the only box find. */
            greenCounter: greenCounterOdds(WATER_STONE_ID, RANK_TIER_NUMBERS)[0],
            importStall: importStallOdds(WATER_STONE_ID),
        },
        /**
         * Any ribbon-type item: the treasure band (Sun Ribbon, Lunar Ribbon,
         * Beauty Scarf), which only the Deluxe Box holds.
         */
        ribbonType: {
            items: ribbonTypes,
            perDeluxeBox: anyOf(DELUXE_BOX_ID, ribbonTypes),
            /** One tier-2 box from a chamber, by depth. */
            perTier2Box: atEnds(dl => tier2BoxPrizeOdds(ribbonTypes, dl)),
            perChamber: atEnds(dl => ribbonTypes.reduce((sum, id) => sum + chamberPrizeOdds(id, dl), 0)),
        },
        luminousRibbon: {
            perTier1Box: boxPrizeOdds(tier1Boxes[0], LUMINOUS_RIBBON_ID),
            /** A tier-1 prize, so the same at every depth. */
            perChamber: chamberPrizeOdds(LUMINOUS_RIBBON_ID, shallowLevel),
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
