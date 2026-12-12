/**
 * The theme × band floor-loot pools (docs/audit/loot-pool-sources.md §7 and
 * §8; owner 2026-12-09, option A).
 *
 * A floor's pool is chosen by its `FloorLootKey`: the loot theme of the
 * run's dungeon's FIRST `themeTag`, the level band of its dungeon level and,
 * for an EoS namesake, its id and the floor (which signature items apply).
 * Each row of `ITEM_REGISTRY` with `floorLoot` takes
 * `max(1, round(base × theme × band × signature × poolResolution))` entries,
 * or none when any multiplier is 0 (`BALANCE.floorLoot`). The treasure rows
 * (the Key and the `onFloors` deposit boxes) are never in a pool: they are
 * the separate `TREASURE_SUBPOOL`, drawn at `BALANCE.floorLoot.treasureShare`,
 * so a treasure's odds stay one number in every dungeon.
 *
 * Every pool is a pure function of the config, so every peer builds the
 * same one from the run's dungeon, level and floor, with no wire field.
 *
 * NOTHING DRAWS FROM THESE YET. `rollFloorItem` still reads
 * `FLOOR_LOOT_POOL`; moving it here is the floor-loot switch (§8 step 3),
 * which bumps `GENERATOR_VERSION`.
 */
import { BALANCE } from '../../config/balance.config';
import { DEPOSIT_BOXES } from '../../config/deposit-box.config';
import type { ThemeTag } from '../../config/dungeon-registry';
import { EOS_SIGNATURE_LOOT } from '../../config/eos-signature-loot.generated';
import type { EosSignatureLootRow } from '../../config/eos-signature-loot.generated';
import { ITEM_REGISTRY, SEALED_KEY_ITEM_ID } from '../../config/item-registry';
import type { ItemDef } from '../../config/item-registry';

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
const LOOT_THEME_BY_TAG: Readonly<Record<ThemeTag, ThemedLootTheme>> = {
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

/** The treasure rows: the Key and every deposit box that lies on floors. */
const TREASURE_ITEM_IDS: ReadonlySet<string> = new Set([
    SEALED_KEY_ITEM_ID,
    ...DEPOSIT_BOXES.filter(box => box.onFloors).map(box => box.id),
]);

/** Whether `itemId` is a floor treasure row (drawn from `TREASURE_SUBPOOL`, never a theme pool). */
export function isFloorTreasure(itemId: string): boolean {
    return TREASURE_ITEM_IDS.has(itemId);
}

/** A floor-loot row's base weight: `lootWeight`, else `shopWeight`, at least 1 (as `floorLootEntries`). */
function baseWeight(item: Pick<ItemDef, 'lootWeight' | 'shopWeight'>): number {
    return Math.max(1, item.lootWeight ?? item.shopWeight);
}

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
        .flatMap(item =>
            Array<string>(Math.round(baseWeight(item) * BALANCE.floorLoot.poolResolution)).fill(item.id),
        ),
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

/** One row's entries in a pool: 0 when any multiplier is 0, else at least 1. */
function rowEntries(item: ItemDef, theme: LootTheme, band: LootBand, signature: boolean): number {
    const config = BALANCE.floorLoot;
    const themeMultiplier = theme === 'neutral' ? 1 : (config.themeMultipliers[theme][item.id] ?? 1);
    const bandMultiplier = config.bandMultipliers[band][item.id] ?? 1;
    const signatureMultiplier: number = signature ? config.signatureBoost : 1;
    const multiplier = themeMultiplier * bandMultiplier * signatureMultiplier;
    if (multiplier === 0) return 0;
    return Math.max(1, Math.round(baseWeight(item) * multiplier * config.poolResolution));
}

/**
 * The pool for `key` with signature rows from `table`, built fresh. Pure:
 * the spec hands it a fixture table; the game reads `floorLootPool`, which
 * passes `EOS_SIGNATURE_LOOT` and caches.
 */
export function buildFloorLootPool(key: FloorLootKey, table: readonly EosSignatureLootRow[]): readonly string[] {
    const signatures = new Set(signatureItemsFor(key, table));
    return Object.freeze(
        floorLootRows()
            .filter(item => !isFloorTreasure(item.id))
            .flatMap(item =>
                Array<string>(rowEntries(item, key.theme, key.band, signatures.has(item.id))).fill(item.id),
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
