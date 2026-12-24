/**
 * The biome haul (doc 53 §2.1): the handful of crafting materials a clear
 * brings home, themed on where the run went. Tiny Woods pays wood and twigs,
 * a cave clay and ore.
 *
 * Pure: same `(themeTags, floorsCleared, runSeed, dungeonId, known)`, same haul on every
 * device. That is what lets every member of a co-op party roll the haul into
 * their own save with nothing sent — they share the run seed, but each
 * filters discovery through their own known recipes — and what
 * makes the grant ids (`haul:<dungeon>:<runSeed>:<itemId>`) pay once.
 *
 * It never touches `gameplayRng()`. That stream is the one "a floor seed
 * reproduces the entire simulation" from: a haul drawn from it at run end
 * would depend on how many draws the boss floor used, and one drawn inside
 * the run would shift every later roll. The haul has its own stream, a
 * namespaced sub-seed of the run seed, the way the pond and the kitchen keep
 * theirs. And it is not floor loot, so `FLOOR_LOOT_POOL`, `GENERATOR_VERSION`
 * and every outstanding rescue code are untouched.
 */
import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { CRAFT_RECIPES, type CraftRecipeDef } from '../../config/craft-recipes.config';
import { BALANCE } from '../../config/balance.config';
import type { ThemeTag } from '../../config/dungeon-registry';
import { mixSeed, randInt, weightedIndex } from '../util/rng';

export interface HaulEntry {
    itemId: string;
    qty: number;
}

export type HaulBand = keyof typeof BALANCE.crafting.haul.weight;
/** Most common first. */
const BANDS: readonly HaulBand[] = ['common', 'uncommon', 'rare'];

/**
 * The haul's stream key. `mixSeed(runSeed, n)` is also how a FLOOR seed is
 * derived (`floorSeedFrom`), so the haul's `n` is a hash far outside any
 * floor number — the haul can never replay a floor's stream.
 */
export const HAUL_SEED_SALT = hashString('crafting:material-haul');

/**
 * A dungeon's pool: the union of its tags' rows, the higher weight winning
 * for an id two tags share. Sorted by id, so the order the registry lists a
 * dungeon's tags in cannot move what a seed pays.
 */
export function haulPool(themeTags: readonly ThemeTag[]): { itemId: string; weight: number }[] {
    const { table, weight } = BALANCE.crafting.haul;
    const best = new Map<string, number>();
    for (const tag of themeTags) {
        const row = table[tag];
        for (const band of BANDS) {
            for (const itemId of row[band]) {
                best.set(itemId, Math.max(best.get(itemId) ?? 0, weight[band]));
            }
        }
    }
    return [...best]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([itemId, w]) => ({ itemId, weight: w }));
}

/**
 * A dungeon's pool as a player reads it: its materials by band, most common
 * first, an empty band left out. Each material is in the one band whose
 * weight `haulPool` gave it, so one that several of the place's tags pay is
 * listed once, in its most common band. The weights have to differ for that,
 * which `material-haul.spec.ts` checks.
 */
export function haulPoolByBand(themeTags: readonly ThemeTag[]): { band: HaulBand; itemIds: string[] }[] {
    const { weight } = BALANCE.crafting.haul;
    const pool = haulPool(themeTags);
    return BANDS.map(band => ({
        band,
        itemIds: pool.filter(entry => entry.weight === weight[band]).map(entry => entry.itemId),
    })).filter(({ itemIds }) => itemIds.length > 0);
}

/** Rolls for a clear of `floorsCleared` floors: one more per few floors, capped. */
export function haulRolls(floorsCleared: number): number {
    const { rollsBase, floorsPerExtraRoll, rollsMax } = BALANCE.crafting.haul;
    const floors = Math.max(0, Math.floor(floorsCleared));
    return Math.min(rollsMax, rollsBase + Math.floor(floors / floorsPerExtraRoll));
}

/**
 * The haul for one clear. Every roll spends exactly two draws — the pick,
 * then the quantity — so a retuned weight changes which material a roll
 * lands on but never desynchronises the rolls after it. Repeats of an id
 * are merged, in the order each was first rolled. Discovery spends two
 * draws on its own dungeon/run stream and picks at most one unknown scroll,
 * weighted by `scrollPickWeight`.
 */
export function haulFor(
    themeTags: readonly ThemeTag[],
    floorsCleared: number,
    runSeed: number,
    dungeonId: string,
    known: ReadonlySet<string>,
): { materials: HaulEntry[]; scroll?: string } {
    const pool = haulPool(themeTags);
    const { qtyMin, qtyMax } = BALANCE.crafting.haul;
    const rng = mulberry32(mixSeed(runSeed >>> 0, HAUL_SEED_SALT));
    const weights = pool.map(entry => entry.weight);
    const haul = new Map<string, number>();
    for (let roll = pool.length ? haulRolls(floorsCleared) : 0; roll > 0; roll--) {
        const { itemId } = pool[weightedIndex(weights, rng)];
        const qty = qtyMin + randInt(qtyMax - qtyMin + 1, rng);
        haul.set(itemId, (haul.get(itemId) ?? 0) + qty);
    }
    // Separate stream: discovery never changes the existing material payout.
    // Both draws are spent even when no unknown scroll remains.
    const scrollRng = mulberry32(hashString(`crafting:scroll:${dungeonId}:${runSeed}`));
    const chance = scrollRng();
    const pick = scrollRng();
    const recipes = scrollRecipesFor(themeTags, known);
    const scroll = chance < BALANCE.crafting.haul.scrollChance && recipes.length > 0
        ? recipes[weightedIndex(recipes.map(scrollPickWeight), () => pick)].id
        : undefined;
    return {
        materials: [...haul].map(([itemId, qty]) => ({ itemId, qty })),
        ...(scroll ? { scroll } : {}),
    };
}

/**
 * How often a clear's scroll lands on `recipe` against its other unknown
 * candidates: `basicRecipeWeight` for the refining basics everything else
 * is made from, 1 for the rest.
 */
export function scrollPickWeight(recipe: CraftRecipeDef): number {
    const { basicRecipes, basicRecipeWeight } = BALANCE.crafting.haul;
    return basicRecipes.includes(recipe.id) ? basicRecipeWeight : 1;
}

/**
 * The recipes a clear of a dungeon with these `themeTags` can teach from a
 * scroll: every `scroll` recipe whose themes meet the dungeon's, less the
 * ones in `known`, sorted by id (the order `haulFor`'s weighted pick walks). With
 * nothing known it is everything the dungeon can ever teach, which is what
 * the wiki's table of recipe scrolls by dungeon lists.
 */
export function scrollRecipesFor(
    themeTags: readonly ThemeTag[],
    known: ReadonlySet<string> = new Set(),
): CraftRecipeDef[] {
    return CRAFT_RECIPES.filter(recipe =>
        recipe.learn === 'scroll' && !known.has(recipe.id) &&
        recipe.themeTags?.some(tag => themeTags.includes(tag)),
    ).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** The grant id one material of a haul is delivered under — once per run. */
export function haulGrantId(dungeonId: string, runSeed: number, itemId: string): string {
    return `haul:${dungeonId}:${runSeed}:${itemId}`;
}
