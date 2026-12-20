/**
 * The theme × band floor-loot pools (docs/audit/loot-pool-sources.md §7 and
 * §8; owner 2026-12-09, option A).
 *
 * A floor's pool is chosen by its `FloorLootKey`: the loot theme of the
 * run's dungeon's FIRST `themeTag`, the level band of its dungeon level and,
 * for an EoS namesake, its id and the floor (which signature items apply).
 * Each row of `ITEM_REGISTRY` with `floorLoot` takes
 * `max(1, round(base × theme × band × signature × poolResolution))` entries,
 * or none when any multiplier is 0 (`BALANCE.floorLoot`), and a pool under
 * the food floor gets the fewest extra Apples that clear it. The treasure rows
 * (the Key and the `onFloors` deposit boxes) are never in a pool: they are
 * the separate `TREASURE_SUBPOOL`, drawn at `BALANCE.floorLoot.treasureShare`,
 * so a treasure's odds stay one number in every dungeon.
 *
 * Every pool is a pure function of the config, so every peer builds the
 * same one from the run's dungeon, level and floor, with no wire field.
 *
 * `DungeonStateManager.rollFloorItem` draws from these since generator v16
 * (§8 steps 3 and 4): a Poké pile at `BALANCE.moneyPileChance`, else one
 * `TREASURE_SUBPOOL` draw at `treasureShare`, else one draw of
 * `floorLootPool(key)`. Changing what a pool holds remaps seeded floors, so
 * it bumps `GENERATOR_VERSION`.
 *
 * Since v19 a floor one of `LOOKALIKE_LOOT`'s rows covers takes one more
 * step before the pool (§9): a lookalike at `lookalikeShare(key)`, picked by
 * `pickLookalike`. The lookalikes are never in a pool, so every pool here is
 * the same array with or without them.
 */
import { BALANCE } from '../../config/balance.config';
import type { ThemeTag } from '../../config/dungeon-registry';
import { EOS_SIGNATURE_LOOT } from '../../config/eos-signature-loot.generated';
import type { EosSignatureLootRow } from '../../config/eos-signature-loot.generated';
import { ITEM_REGISTRY, floorLootEntries, gummiDungeonBelly, isFloorTreasure } from '../../config/item-registry';
import type { ItemDef } from '../../config/item-registry';
import { LOOKALIKE_LOOT } from '../../config/lookalike-loot';
import type { LookalikeLootRow } from '../../config/lookalike-loot';

export { isFloorTreasure };

type FloorLootConfig = typeof BALANCE.floorLoot;

/** A themed pool's theme: the keys of `BALANCE.floorLoot.themeMultipliers`. */
export type ThemedLootTheme = keyof FloorLootConfig['themeMultipliers'];

/** The six loot themes, plus `neutral` (no tags: every multiplier 1). */
export type LootTheme = ThemedLootTheme | 'neutral';

/** A level band: `BALANCE.floorLoot.bands`. */
export type LootBand = FloorLootConfig['bands'][number]['band'];

/**
 * Which loot theme each dungeon tag reads as (§3's approved table). A
 * `Record` over every tag, so a new `ThemeTag` fails typecheck here until
 * somebody places it.
 */
export const LOOT_THEME_BY_TAG: Readonly<Record<ThemeTag, ThemedLootTheme>> = {
    forest: 'orchard',
    jungle: 'orchard',
    grass: 'orchard',
    meadow: 'orchard',
    mountain: 'highland',
    rock: 'highland',
    steel: 'highland',
    desert: 'highland',
    sky: 'highland',
    cave: 'cavern',
    crystal: 'cavern',
    poison: 'cavern',
    water: 'shore',
    ice: 'shore',
    fire: 'heat',
    electric: 'heat',
    ruin: 'mystic',
    spooky: 'mystic',
    space: 'mystic',
};

/**
 * The loot theme of a run's tags: its FIRST tag's. Read the way
 * `secondaryTerrainFor` reads them, so a run with no tags (a debug floor, a
 * def that carries none) is `neutral` rather than an error.
 */
export function lootThemeFor(themeTags: readonly ThemeTag[] | undefined): LootTheme {
    const first = themeTags?.[0];
    return first === undefined ? 'neutral' : LOOT_THEME_BY_TAG[first];
}

/** The level band of a dungeon level. Past the last band's `maxDL` it is the last band. */
export function lootBandFor(dungeonLevel: number): LootBand {
    const bands = BALANCE.floorLoot.bands;
    return (bands.find(entry => dungeonLevel <= entry.maxDL) ?? bands[bands.length - 1]).band;
}

/** What chooses a floor's loot pool. */
export interface FloorLootKey {
    readonly theme: LootTheme;
    readonly band: LootBand;
    /** The run's dungeon, for its signature rows; null for a run with none (debug, the dojo). */
    readonly dungeonId: string | null;
    /** The floor, on the dungeon's own floor count; matters only on a signature row. */
    readonly floor: number;
}

/** The key for a floor of a run, from what every peer already knows. */
export function floorLootKey(input: {
    readonly themeTags: readonly ThemeTag[] | undefined;
    readonly dungeonId: string | null;
    readonly dungeonLevel: number;
    readonly floor: number;
}): FloorLootKey {
    return {
        theme: lootThemeFor(input.themeTags),
        band: lootBandFor(input.dungeonLevel),
        dungeonId: input.dungeonId,
        floor: input.floor,
    };
}

/** The neutral beginner key: specs and debug floors. */
export const NEUTRAL_LOOT_KEY: FloorLootKey = Object.freeze({
    theme: 'neutral',
    band: 'beginner',
    dungeonId: null,
    floor: 1,
});

// ─── treasure ───

/** Every `floorLoot` row, in `ITEM_REGISTRY` order. */
function floorLootRows(): ItemDef[] {
    return Object.values(ITEM_REGISTRY).filter(item => item.floorLoot);
}

/**
 * The treasure sub-pool: each treasure row repeated by today's weight times
 * `poolResolution`, in `ITEM_REGISTRY` order, so their relative odds are
 * today's. Drawn at `treasureShare` of the non-pile draws, the same in every
 * dungeon.
 */
export const TREASURE_SUBPOOL: readonly string[] = Object.freeze(
    floorLootRows()
        .filter(item => isFloorTreasure(item.id))
        .flatMap(item => Array<string>(floorLootEntries(item)).fill(item.id)),
);

// ─── the pools ───

/**
 * The signature items that apply on `key`'s floor: `table`'s rows for its
 * dungeon whose range holds the floor, sorted and without repeats.
 */
export function signatureItemsFor(key: FloorLootKey, table: readonly EosSignatureLootRow[]): readonly string[] {
    if (key.dungeonId === null) return [];
    const ids = table
        .filter(row => row.dungeonId === key.dungeonId && key.floor >= row.fromFloor && key.floor <= row.toFloor)
        .map(row => row.itemId);
    return [...new Set(ids)].sort();
}

/** One row's entries in a pool (`floorLootEntries`): 0 when any multiplier is 0, else at least 1. */
function rowEntries(item: ItemDef, theme: LootTheme, band: LootBand, signature: boolean): number {
    const config = BALANCE.floorLoot;
    const themeMultiplier = theme === 'neutral' ? 1 : (config.themeMultipliers[theme][item.id] ?? 1);
    const bandMultiplier = config.bandMultipliers[band][item.id] ?? 1;
    const signatureMultiplier: number = signature ? config.signatureBoost : 1;
    return floorLootEntries(item, themeMultiplier * bandMultiplier * signatureMultiplier);
}

// ─── the food floor ───

/** The row a pool short of the food floor is topped up with: the Apple. */
export const FOOD_TOP_UP_ITEM_ID = 'apple_red';

/**
 * Belly one floor item restores when eaten in a dungeon, as the food floor
 * counts it (§8, "The food floor"): a `heal-belly` item its amount (Apple 50,
 * Big Apple 100, Huge Apple `maxBellyCeiling`, Grimy Food 30), a Gummi or
 * Nectar its dungeon belly (`gummiDungeonBelly`), anything else 0. The +5 a
 * berry or seed gives when eaten is not food supply and is not counted.
 */
export function floorItemBelly(itemId: string): number {
    const effect = ITEM_REGISTRY[itemId]?.effect;
    if (effect?.kind === 'heal-belly') return effect.amount;
    if (effect?.kind === 'iq-gain') return gummiDungeonBelly(effect);
    return 0;
}

/** `(1 − moneyPileChance) × (1 − treasureShare)`: the share of item tiles that draw from the pool. */
function poolDrawShare(): number {
    return (1 - BALANCE.moneyPileChance) * (1 - BALANCE.floorLoot.treasureShare);
}

/**
 * Expected belly per floor item tile of a floor drawing from `pool`: a Poké
 * pile and a treasure draw feed nobody, the rest is the pool's mean
 * `floorItemBelly`. The basis of §4's 6.0 for the one pool before v16, and
 * of `BALANCE.floorLoot.minBellyPerItemTile`.
 */
export function bellyPerItemTile(pool: readonly string[]): number {
    if (pool.length === 0) return 0;
    return (poolDrawShare() * pool.reduce((sum, id) => sum + floorItemBelly(id), 0)) / pool.length;
}

/**
 * The fewest extra Apple entries that lift a pool of `entries` entries and
 * `belly` summed `floorItemBelly` to `minBellyPerItemTile`: 0 for a pool
 * already at or over it. Only a namesake's signature range falls short
 * today (non-food signatures at x3 thin out the food; nine of them did,
 * by up to 23 Apples in a pool of about 1,250), so a flavor touch can never
 * starve a team, and no theme × band pool is touched.
 */
function foodTopUp(entries: number, belly: number): number {
    const floor = BALANCE.floorLoot.minBellyPerItemTile;
    const apple = floorItemBelly(FOOD_TOP_UP_ITEM_ID);
    const share = poolDrawShare();
    // An Apple alone must clear the floor, or no number of them would.
    if (share * apple <= floor) throw new Error('the food floor is above what an Apple-only pool gives');
    let extra = 0;
    while ((share * (belly + extra * apple)) / (entries + extra) < floor) extra++;
    return extra;
}

/**
 * The pool for `key` with signature rows from `table`, built fresh. Pure:
 * the spec hands it a fixture table; the game reads `floorLootPool`, which
 * passes `EOS_SIGNATURE_LOOT` and caches.
 *
 * Every non-treasure `floorLoot` row in `ITEM_REGISTRY` order, at its
 * entries (`rowEntries`). A pool that then sits under the food floor gets
 * the fewest extra Apple entries that clear it (`foodTopUp`), added to the
 * Apple's own run so the order holds.
 */
export function buildFloorLootPool(key: FloorLootKey, table: readonly EosSignatureLootRow[]): readonly string[] {
    const signatures = new Set(signatureItemsFor(key, table));
    const rows = floorLootRows()
        .filter(item => !isFloorTreasure(item.id))
        .map(item => ({ id: item.id, entries: rowEntries(item, key.theme, key.band, signatures.has(item.id)) }));
    const entries = rows.reduce((sum, row) => sum + row.entries, 0);
    const belly = rows.reduce((sum, row) => sum + row.entries * floorItemBelly(row.id), 0);
    const extra = foodTopUp(entries, belly);
    return Object.freeze(
        rows.flatMap(row =>
            Array<string>(row.entries + (row.id === FOOD_TOP_UP_ITEM_ID ? extra : 0)).fill(row.id),
        ),
    );
}

const POOL_CACHE = new Map<string, readonly string[]>();

/**
 * The cache's string for a key. The dungeon and floor matter only through
 * which signature items apply, so the string carries those rather than the
 * floor: a dungeon with no signature rows shares its theme and band's one
 * pool, and a namesake has one pool per distinct signature set (§8, "The
 * cache").
 */
function poolCacheKey(key: FloorLootKey, table: readonly EosSignatureLootRow[]): string {
    return `${key.theme}|${key.band}|${signatureItemsFor(key, table).join(',')}`;
}

/** The floor-loot pool for `key`, built once and then shared (the same frozen array). */
export function floorLootPool(key: FloorLootKey): readonly string[] {
    const cacheKey = poolCacheKey(key, EOS_SIGNATURE_LOOT);
    let pool = POOL_CACHE.get(cacheKey);
    if (!pool) {
        pool = buildFloorLootPool(key, EOS_SIGNATURE_LOOT);
        POOL_CACHE.set(cacheKey, pool);
    }
    return pool;
}

// ─── the lookalikes (§9, #6643) ───

/** One lookalike a floor can hold, and its odds on that floor. */
export interface LookalikeOnFloor {
    readonly itemId: string;
    /** The share of the floor's item tiles that hold it, in [0, 1] (EoS's percent / 100). */
    readonly tileOdds: number;
}

/**
 * A `LOOKALIKE_LOOT` row's odds as a share of item tiles:
 * `BALANCE.floorLoot.lookalikes.measuredTileOdds` under the row's own range
 * (`id@from-to`), else under its dungeon, else the assumed figure.
 */
export function lookalikeRowTileOdds(row: LookalikeLootRow): number {
    const { measuredTileOdds, assumedTileOdds } = BALANCE.floorLoot.lookalikes;
    const percent =
        measuredTileOdds[`${row.dungeonId}@${row.fromFloor}-${row.toFloor}`]?.[row.itemId] ??
        measuredTileOdds[row.dungeonId]?.[row.itemId] ??
        assumedTileOdds;
    return percent / 100;
}

/**
 * The lookalikes on `key`'s floor from `table`, by item id, each at the
 * highest odds of the rows that cover the floor (two ranges laid onto fewer
 * floors can share one). Empty for a run with no dungeon. Pure: the spec
 * hands it a fixture table; the game reads `lookalikesFor`.
 */
export function lookalikesOnFloor(key: FloorLootKey, table: readonly LookalikeLootRow[]): readonly LookalikeOnFloor[] {
    if (key.dungeonId === null) return [];
    const odds = new Map<string, number>();
    for (const row of table) {
        if (row.dungeonId !== key.dungeonId || key.floor < row.fromFloor || key.floor > row.toFloor) continue;
        odds.set(row.itemId, Math.max(odds.get(row.itemId) ?? 0, lookalikeRowTileOdds(row)));
    }
    return Object.freeze(
        [...odds.entries()]
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([itemId, tileOdds]) => Object.freeze({ itemId, tileOdds })),
    );
}

const LOOKALIKE_CACHE = new Map<string, readonly LookalikeOnFloor[]>();

/** `lookalikesOnFloor` over `LOOKALIKE_LOOT`, built once per dungeon and floor. */
export function lookalikesFor(key: FloorLootKey): readonly LookalikeOnFloor[] {
    if (key.dungeonId === null) return [];
    const cacheKey = `${key.dungeonId}|${key.floor}`;
    let found = LOOKALIKE_CACHE.get(cacheKey);
    if (!found) {
        found = lookalikesOnFloor(key, LOOKALIKE_LOOT);
        LOOKALIKE_CACHE.set(cacheKey, found);
    }
    return found;
}

/**
 * The share of the draws that reach the lookalike step (neither a pile nor
 * a treasure) that it takes on `key`'s floor: the lookalikes' summed tile
 * odds over `(1 − moneyPileChance) × (1 − treasureShare)`, so each one's
 * odds on an item TILE are its EoS figure. 0 on a floor with none.
 */
export function lookalikeShare(key: FloorLootKey): number {
    const total = lookalikesFor(key).reduce((sum, row) => sum + row.tileOdds, 0);
    return total === 0 ? 0 : total / poolDrawShare();
}

/**
 * The lookalike one draw `roll` in [0, 1) lands on among `key`'s floor's
 * lookalikes, weighted by their tile odds, walked in item-id order.
 * Undefined on a floor with none.
 */
export function pickLookalike(key: FloorLootKey, roll: number): string | undefined {
    const rows = lookalikesFor(key);
    if (rows.length === 0) return undefined;
    const total = rows.reduce((sum, row) => sum + row.tileOdds, 0);
    let left = roll * total;
    for (const row of rows) {
        left -= row.tileOdds;
        if (left < 0) return row.itemId;
    }
    return rows[rows.length - 1].itemId;
}
