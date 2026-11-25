/**
 * Local wildlife rarity tiers for the Dungeon Gate (doc 69 §4.1, ticket F1).
 *
 * A `SpawnEntry` has only a `weight`, so the tier is derived, never stored:
 *
 *  - On each regular floor `f`, a species' share is its weight over the sum
 *    of the weights live on `f` (an entry without `floors` is live on every
 *    floor; a species listed twice adds up).
 *  - Its dungeon share is the mean over the floors that spawn anything; a
 *    floor where it is absent contributes 0.
 *  - `r = share / max share`. Common `r > cuts.common`, uncommon
 *    `r >= cuts.uncommon`, rare `r >= cuts.rare`, very rare below
 *    (`BALANCE.gate.wildlifeTierCuts`).
 *
 * The boss is not in the spawn table, so it is never listed. Species without
 * a sprite are dropped, exactly as `DungeonRunService.buildEnemyPool` drops
 * them: they never spawn. Pure and synchronous over a table the caller
 * hands in (the generated tables load on demand, #4924: the Set Out dialog
 * passes `DungeonSpawnTablesService.tables()`); `wildlifeTiers` memoises per
 * dungeon because the tables are static.
 */
import { BALANCE } from '../../../../shared/config/balance.config';
import { getDungeonById, type SpawnEntry } from '../../../../shared/config/dungeon-registry';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';

export type WildTier = 'common' | 'uncommon' | 'rare' | 'veryRare';

/** Display order, most to least common. */
export const WILD_TIERS: readonly WildTier[] = ['common', 'uncommon', 'rare', 'veryRare'];

export interface WildlifeEntry {
    readonly species: string;
    readonly tier: WildTier;
    /** Mean per-floor spawn share, 0..1. Exposed for tests and sorting. */
    readonly share: number;
}

export interface WildlifeTierCuts {
    readonly common: number;
    readonly uncommon: number;
    readonly rare: number;
}

/** `r` (share over the dungeon's top share) to a tier. */
export function tierForRatio(r: number, cuts: WildlifeTierCuts = BALANCE.gate.wildlifeTierCuts): WildTier {
    if (r > cuts.common) return 'common';
    if (r >= cuts.uncommon) return 'uncommon';
    if (r >= cuts.rare) return 'rare';
    return 'veryRare';
}

/**
 * The tiering over one table. `floors` is the number of regular floors (the
 * boss floor is excluded: it spawns the boss, not the table). Sorted by tier,
 * then share (descending), then species name, so the order is stable.
 */
export function tierWildlife(
    table: readonly SpawnEntry[],
    floors: number,
    cuts: WildlifeTierCuts = BALANCE.gate.wildlifeTierCuts,
): WildlifeEntry[] {
    const sums = new Map<string, number>();
    let spawningFloors = 0;
    const floorCount = Math.max(1, Math.floor(floors));
    for (let f = 1; f <= floorCount; f++) {
        const live = table.filter(e => e.weight > 0 && (!e.floors || (f >= e.floors[0] && f <= e.floors[1])));
        const total = live.reduce((sum, e) => sum + e.weight, 0);
        if (total <= 0) continue;
        spawningFloors++;
        for (const e of live) sums.set(e.species, (sums.get(e.species) ?? 0) + e.weight / total);
    }
    if (spawningFloors === 0) return [];
    const shares = [...sums].map(([species, sum]) => ({ species, share: sum / spawningFloors }));
    const max = Math.max(...shares.map(s => s.share));
    const order = (t: WildTier): number => WILD_TIERS.indexOf(t);
    return shares
        .map(s => ({ ...s, tier: tierForRatio(s.share / max, cuts) }))
        .sort(
            (a, b) =>
                order(a.tier) - order(b.tier) || b.share - a.share || a.species.localeCompare(b.species),
        );
}

/** Species that can actually spawn: the pool builder's sprite filter. */
function spawnable(table: readonly SpawnEntry[]): SpawnEntry[] {
    return table.filter(e => getPMDSpriteInfo(e.species).hasSprite);
}

/** Per tables object, then per dungeon id: a stand-in table never reads the real one's answers. */
const memo = new WeakMap<object, Map<string, readonly WildlifeEntry[]>>();

/**
 * A registry dungeon's local wildlife over `tables` (the generated spawn
 * tables, keyed by dungeon id), tiered. Unknown ids and dungeons without a
 * table give an empty list. Memoised per id.
 */
export function wildlifeTiers(
    dungeonId: string,
    tables: Readonly<Record<string, readonly SpawnEntry[]>>,
): readonly WildlifeEntry[] {
    let byId = memo.get(tables);
    if (!byId) memo.set(tables, (byId = new Map()));
    const cached = byId.get(dungeonId);
    if (cached) return cached;
    const def = getDungeonById(dungeonId);
    const table = tables[dungeonId];
    const result: readonly WildlifeEntry[] = def && table ? Object.freeze(tierWildlife(spawnable(table), def.floors)) : [];
    byId.set(dungeonId, result);
    return result;
}

/** The species of one tier, in display order. */
export function speciesInTier(entries: readonly WildlifeEntry[], tier: WildTier): string[] {
    return entries.filter(e => e.tier === tier).map(e => e.species);
}
