/**
 * What a dungeon's floors can lay (owner 2026-12-19, the Lootpool thread:
 * "could be nice to have a link to this in the wiki to show users the
 * lootpools"), as numbers the wiki and the static dungeon pages print.
 *
 * Nothing here is a table of its own. Every figure is read from the code the
 * floor builder draws with (`DungeonStateManager.rollFloorItem` and
 * `buryItems`):
 *
 *   - the steps of a floor item: a Poké pile at `BALANCE.moneyPileChance`,
 *     a `TREASURE_SUBPOOL` row at `BALANCE.floorLoot.treasureShare`, a
 *     lookalike at `lookalikeShare(key)` on a floor `LOOKALIKE_LOOT` covers,
 *     else one entry of `floorLootPool(key)`;
 *   - the key each dungeon's floors are built with (`floorLootKey` over the
 *     dungeon's tags, its `dungeonLevel` and the floor, as
 *     `runFloorLootKey` reads a run of it);
 *   - what a wall holds, `BURIED_LOOT_TABLE`.
 *
 * So a change to a weight, a theme, a band, a signature row or a lookalike
 * moves the page with it, and `wiki-floor-loot.content.spec.ts` holds the
 * odds here to `floorItemTileOdds`, the treasure page's own reading of the
 * same draw.
 *
 * Language-free: ids and numbers. The words are `wiki-floor-loot.content.ts`
 * (the reader) and `scripts/site-pages/pages/dungeons/` (the static pages).
 */
import { BALANCE } from '../../../shared/config/balance.config';
import { BURIED_LOOT_TABLE, BURIED_LOOT_TOTAL_WEIGHT } from '../../../shared/config/buried-loot.config';
import { DUNGEON_REGISTRY, dungeonLevel, type DungeonDef, type ThemeTag } from '../../../shared/config/dungeon-registry';
import { ITEM_REGISTRY, POKE_MONEY_ITEM_ID } from '../../../shared/config/item-registry';
import { LATE_SIGNATURE_ITEMS, SIGNATURE_LOOT } from '../../../shared/config/late-signature-loot.config';
import {
    LOOT_THEME_BY_TAG,
    TREASURE_SUBPOOL,
    floorLootKey,
    floorLootPool,
    lookalikeShare,
    lookalikesFor,
    signatureItemsFor,
    type FloorLootKey,
    type LookalikeOnFloor,
    type LootBand,
    type LootTheme,
    type ThemedLootTheme,
} from '../../../shared/lib/items/floor-loot-pool';

// ─── One floor item ───

/** Which step of the draw a floor item came from. */
export type FloorTileSource = 'money' | 'treasure' | 'lookalike' | 'pool';

/** One thing a floor item tile can be, and the share of a floor's item tiles that are it. */
export interface FloorTileOdds {
    /** An `ITEM_REGISTRY` id, or `POKE_MONEY_ITEM_ID` for a pile of Poké. */
    readonly itemId: string;
    /** In [0, 1]: a Poké pile counts as an item tile, as Explorers of Sky counts it. */
    readonly odds: number;
    readonly source: FloorTileSource;
}

/** How many times each id is in `entries`, in first-seen order. */
function entryCounts(entries: readonly string[]): Map<string, number> {
    const counts = new Map<string, number>();
    for (const id of entries) counts.set(id, (counts.get(id) ?? 0) + 1);
    return counts;
}

/** The share of item tiles that reach the treasure step: everything but a Poké pile. */
const notPile = (): number => 1 - BALANCE.moneyPileChance;

/**
 * Every thing an item tile of a floor keyed `key` can hold, with its odds,
 * following `rollFloorItem`'s steps: the Poké pile, then the treasure rows
 * (in `TREASURE_SUBPOOL` order), the floor's lookalikes (item-id order) and
 * the pool's rows (`ITEM_REGISTRY` order). The odds sum to 1.
 */
export function floorTileOdds(key: FloorLootKey): readonly FloorTileOdds[] {
    const rows: FloorTileOdds[] = [{ itemId: POKE_MONEY_ITEM_ID, odds: BALANCE.moneyPileChance, source: 'money' }];
    const treasureTiles = notPile() * BALANCE.floorLoot.treasureShare;
    for (const [itemId, count] of entryCounts(TREASURE_SUBPOOL)) {
        rows.push({ itemId, odds: (treasureTiles * count) / TREASURE_SUBPOOL.length, source: 'treasure' });
    }
    for (const lookalike of lookalikesFor(key)) {
        rows.push({ itemId: lookalike.itemId, odds: lookalike.tileOdds, source: 'lookalike' });
    }
    const pool = floorLootPool(key);
    const poolTiles = notPile() * (1 - BALANCE.floorLoot.treasureShare) * (1 - lookalikeShare(key));
    for (const [itemId, count] of entryCounts(pool)) {
        rows.push({ itemId, odds: (poolTiles * count) / pool.length, source: 'pool' });
    }
    return rows;
}

// ─── Themes and bands ───

/** The six themes, in `BALANCE.floorLoot.themeMultipliers` order. */
export const LOOT_THEMES: readonly ThemedLootTheme[] = Object.keys(
    BALANCE.floorLoot.themeMultipliers,
) as ThemedLootTheme[];

/** The landscapes (dungeon theme tags) that read as `theme`, in `LOOT_THEME_BY_TAG` order. */
export function tagsOfTheme(theme: ThemedLootTheme): readonly ThemeTag[] {
    return (Object.entries(LOOT_THEME_BY_TAG) as [ThemeTag, ThemedLootTheme][])
        .filter(([, value]) => value === theme)
        .map(([tag]) => tag);
}

/** One item's multiplier in a theme's or a band's row. */
export interface LootMultiplier {
    readonly itemId: string;
    readonly multiplier: number;
}

/** A row of multipliers, every one that is not 1, largest first (table order among equals). */
function multipliersOf(row: Readonly<Record<string, number>>): readonly LootMultiplier[] {
    return Object.entries(row)
        .filter(([, multiplier]) => multiplier !== 1)
        .map(([itemId, multiplier]) => ({ itemId, multiplier }))
        .sort((a, b) => b.multiplier - a.multiplier);
}

/** What `theme` changes: each item it makes more or less common than its usual weight. */
export function themeMultipliers(theme: ThemedLootTheme): readonly LootMultiplier[] {
    return multipliersOf(BALANCE.floorLoot.themeMultipliers[theme]);
}

/** What `band` changes; a 0 is an item that band's floors never lay. */
export function bandMultipliers(band: LootBand): readonly LootMultiplier[] {
    return multipliersOf(BALANCE.floorLoot.bandMultipliers[band]);
}

/** A band and the dungeon levels it covers (`lootBandFor`), shallow to deep. */
export interface LootBandRange {
    readonly band: LootBand;
    readonly fromDL: number;
    readonly toDL: number;
}

export const LOOT_BAND_RANGES: readonly LootBandRange[] = BALANCE.floorLoot.bands.map((entry, i, bands) => ({
    band: entry.band,
    fromDL: i === 0 ? 1 : bands[i - 1].maxDL + 1,
    toDL: entry.maxDL,
}));

/**
 * The key of a theme × band pool with no dungeon behind it: no signature
 * rows and no lookalikes, so its odds are the pool as every dungeon of that
 * theme and band lays it outside a namesake's floors.
 */
export function plainPoolKey(theme: LootTheme, band: LootBand): FloorLootKey {
    return { theme, band, dungeonId: null, floor: 1 };
}

/** One item across the six theme pools of a band. */
export interface BandPoolRow {
    readonly itemId: string;
    /** Per theme, in `LOOT_THEMES` order; 0 where that pool has none. */
    readonly odds: readonly number[];
}

/**
 * Every item the six pools of `band` hold, in `ITEM_REGISTRY` order, with
 * its odds on a floor item tile in each (the pool step only: the Poké
 * pile and treasure are the same in every pool).
 */
export function bandPoolRows(band: LootBand): readonly BandPoolRow[] {
    const perTheme = LOOT_THEMES.map(theme => {
        const odds = new Map<string, number>();
        for (const row of floorTileOdds(plainPoolKey(theme, band))) if (row.source === 'pool') odds.set(row.itemId, row.odds);
        return odds;
    });
    // Every pool is built over `ITEM_REGISTRY`'s rows in its order, so the merge keeps that order.
    const ids = Object.keys(ITEM_REGISTRY).filter(id => perTheme.some(odds => odds.has(id)));
    return ids.map(itemId => ({ itemId, odds: perTheme.map(odds => odds.get(itemId) ?? 0) }));
}

// ─── A dungeon ───

/** Whether a dungeon's signature items are our own pick rather than its Explorers of Sky namesake's. */
export function hasOwnSignatures(dungeonId: string): boolean {
    return dungeonId in LATE_SIGNATURE_ITEMS;
}

/** A run of a dungeon's floors that lay the same thing. */
export interface FloorLootRange {
    /** First and last floor, 1-based, inclusive. */
    readonly from: number;
    readonly to: number;
    /** The key the first floor of the run is built with (every floor of it lays the same). */
    readonly key: FloorLootKey;
    /** The signature items boosted here (`signatureItemsFor`), by id. */
    readonly signatures: readonly string[];
    /** The lookalikes that lie here (`lookalikesFor`), by id. */
    readonly lookalikes: readonly LookalikeOnFloor[];
}

/** What a dungeon's floors lay. */
export interface DungeonFloorLoot {
    readonly dungeonId: string;
    readonly dungeonLevel: number;
    readonly theme: LootTheme;
    readonly band: LootBand;
    /** The dungeon's floors, split where the signature items or the lookalikes change. */
    readonly ranges: readonly FloorLootRange[];
}

/** What tells two floors' draws apart once the theme and band are the dungeon's. */
function rangeSignature(signatures: readonly string[], lookalikes: readonly LookalikeOnFloor[]): string {
    return `${signatures.join(',')}|${lookalikes.map(row => `${row.itemId}:${row.tileOdds}`).join(',')}`;
}

/**
 * What `def`'s floors lay, floor by floor as `runFloorLootKey` keys them on
 * a run of it at its own dungeon level. Only the regular floors: the boss
 * arena lays no item (`buildBossArena` flags none).
 */
export function dungeonFloorLoot(def: DungeonDef): DungeonFloorLoot {
    const level = dungeonLevel(def.index);
    const ranges: FloorLootRange[] = [];
    let last = '';
    for (let floor = 1; floor <= def.floors; floor++) {
        const key = floorLootKey({ themeTags: def.themeTags, dungeonId: def.id, dungeonLevel: level, floor });
        const signatures = signatureItemsFor(key, SIGNATURE_LOOT);
        const lookalikes = lookalikesFor(key);
        const id = rangeSignature(signatures, lookalikes);
        const open = ranges[ranges.length - 1];
        if (open && id === last) ranges[ranges.length - 1] = { ...open, to: floor };
        else ranges.push({ from: floor, to: floor, key, signatures, lookalikes });
        last = id;
    }
    const first = floorLootKey({ themeTags: def.themeTags, dungeonId: def.id, dungeonLevel: level, floor: 1 });
    return { dungeonId: def.id, dungeonLevel: level, theme: first.theme, band: first.band, ranges };
}

let dungeonCache: readonly DungeonFloorLoot[] | null = null;

/** Every registry dungeon's floor loot, in quest order, built once. */
export function allDungeonFloorLoot(): readonly DungeonFloorLoot[] {
    dungeonCache ??= [...DUNGEON_REGISTRY].sort((a, b) => a.index - b.index).map(dungeonFloorLoot);
    return dungeonCache;
}

// ─── The walls ───

/** One thing a buried item can be, and its share of buried items. */
export interface BuriedOdds {
    readonly itemId: string;
    readonly odds: number;
}

/** `BURIED_LOOT_TABLE` as shares, in table order (a repeated id summed into its first row). */
export const BURIED_ODDS: readonly BuriedOdds[] = [
    ...BURIED_LOOT_TABLE.reduce(
        (sums, row) => sums.set(row.itemId, (sums.get(row.itemId) ?? 0) + row.weight),
        new Map<string, number>(),
    ),
].map(([itemId, weight]) => ({ itemId, odds: weight / BURIED_LOOT_TOTAL_WEIGHT }));
