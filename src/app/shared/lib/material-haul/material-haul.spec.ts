import { clearMoney } from '../../../features/dungeon/scenes/expedition-settlement';
import { CRAFT_RECIPES } from '../../config/craft-recipes.config';
import { BALANCE } from '../../config/balance.config';
import {
    DUNGEON_REGISTRY,
    MAX_DUNGEON_FLOORS,
    dungeonLevel,
    type ThemeTag,
} from '../../config/dungeon-registry';
import { getItemDef } from '../../config/item-registry';
import { gameplayRng, seedGameplayRng } from '../util/rng';
import {
    HAUL_SEED_SALT,
    haulFor,
    haulGrantId,
    haulPool,
    haulPoolByBand,
    haulRolls,
    scrollPickWeight,
    scrollRecipesFor,
} from './material-haul';

function materialsFor(tags: readonly ThemeTag[], floors: number, seed: number) {
    return haulFor(tags, floors, seed, 'test-dungeon', new Set()).materials;
}

const HAUL = BALANCE.crafting.haul;
const TAGS = Object.keys(HAUL.table) as ThemeTag[];

function totalQty(haul: { qty: number }[]): number {
    return haul.reduce((sum, entry) => sum + entry.qty, 0);
}

describe('material haul (doc 53 §2.1)', () => {
    it('is a pure function of (themeTags, floorsCleared, runSeed)', () => {
        for (let seed = 0; seed < 50; seed++) {
            expect(materialsFor(['cave', 'rock'], 12, seed)).toEqual(materialsFor(['cave', 'rock'], 12, seed));
        }
        // …and the seed matters: fifty runs of one dungeon do not all pay the same.
        const distinct = new Set(
            Array.from({ length: 50 }, (_, seed) => JSON.stringify(materialsFor(['cave'], 12, seed))),
        );
        expect(distinct.size).toBeGreaterThan(1);
    });

    it('never touches gameplayRng — the floor and combat stream', () => {
        seedGameplayRng(0x5eed);
        const expected = [gameplayRng(), gameplayRng(), gameplayRng()];
        seedGameplayRng(0x5eed);
        for (let seed = 0; seed < 20; seed++) materialsFor(['forest', 'mountain'], 20, seed);
        expect([gameplayRng(), gameplayRng(), gameplayRng()]).toEqual(expected);
    });

    it('keys its stream away from every floor seed of the run', () => {
        // `floorSeedFrom(runSeed, floor)` is `mixSeed(runSeed, floor)`; the
        // haul's `n` must never be a floor number.
        expect(HAUL_SEED_SALT).toBeGreaterThan(MAX_DUNGEON_FLOORS);
    });

    it('spends a fixed two draws a roll, so more floors only ADD rolls', () => {
        // The stream is a prefix: the first rolls of a long clear are the
        // whole haul of a short one, so each material can only grow.
        for (let seed = 0; seed < 50; seed++) {
            const short = materialsFor(['cave'], 5, seed);
            const long = materialsFor(['cave'], 25, seed);
            for (const entry of short) {
                const after = long.find(e => e.itemId === entry.itemId);
                expect(after?.qty ?? 0, `${seed}:${entry.itemId}`).toBeGreaterThanOrEqual(entry.qty);
            }
            expect(totalQty(long)).toBeGreaterThan(totalQty(short));
        }
    });

    it('pays rolls × qty within the configured bounds, from the dungeon pool only', () => {
        for (const def of DUNGEON_REGISTRY) {
            const rolls = haulRolls(def.floors);
            const pool = new Set(haulPool(def.themeTags).map(entry => entry.itemId));
            for (let seed = 0; seed < 10; seed++) {
                const haul = materialsFor(def.themeTags, def.floors, seed);
                const qty = totalQty(haul);
                expect(qty, def.id).toBeGreaterThanOrEqual(rolls * HAUL.qtyMin);
                expect(qty, def.id).toBeLessThanOrEqual(rolls * HAUL.qtyMax);
                expect(haul.length, def.id).toBeLessThanOrEqual(rolls);
                for (const entry of haul) expect(pool.has(entry.itemId), entry.itemId).toBe(true);
                // Merged: one row per material.
                expect(new Set(haul.map(entry => entry.itemId)).size).toBe(haul.length);
            }
        }
    });

    it('by band: the whole pool once each, most common first, a shared material in its commonest band', () => {
        // The band is read back off the weight, so no two may be equal.
        expect(HAUL.weight.common).toBeGreaterThan(HAUL.weight.uncommon);
        expect(HAUL.weight.uncommon).toBeGreaterThan(HAUL.weight.rare);
        for (const def of DUNGEON_REGISTRY) {
            const listed = haulPoolByBand(def.themeTags).flatMap(({ band, itemIds }) =>
                itemIds.map(itemId => ({ itemId, weight: HAUL.weight[band] })),
            );
            expect(listed.map(entry => entry.weight), def.id).toEqual(
                listed.map(entry => entry.weight).sort((a, b) => b - a),
            );
            expect(
                listed.sort((a, b) => (a.itemId < b.itemId ? -1 : 1)),
                def.id,
            ).toEqual(haulPool(def.themeTags));
        }
        // Stone is common in a cave and less common in a ruin.
        const both = haulPoolByBand(['ruin', 'cave']);
        expect(both.find(({ band }) => band === 'common')!.itemIds).toContain('stone');
        expect(both.find(({ band }) => band === 'uncommon')!.itemIds).not.toContain('stone');
        // A band nothing is in is left out, and no tags is no bands.
        expect(haulPoolByBand(['spooky']).map(({ band }) => band)).toEqual(['common']);
        expect(haulPoolByBand([])).toEqual([]);
    });

    it('adds a roll every few floors, capped', () => {
        expect(haulRolls(0)).toBe(HAUL.rollsBase);
        expect(haulRolls(HAUL.floorsPerExtraRoll - 1)).toBe(HAUL.rollsBase);
        expect(haulRolls(HAUL.floorsPerExtraRoll)).toBe(HAUL.rollsBase + 1);
        expect(haulRolls(MAX_DUNGEON_FLOORS)).toBe(HAUL.rollsMax);
        expect(haulRolls(-3)).toBe(HAUL.rollsBase);
    });

    it('unions tags with the higher weight winning, whatever order they are listed in', () => {
        const pool = haulPool(['ice', 'cave']);
        expect(pool).toEqual(haulPool(['cave', 'ice']));
        expect(pool.find(entry => entry.itemId === 'crystal_shard')?.weight).toBe(HAUL.weight.rare);
        expect(pool.find(entry => entry.itemId === 'twigs')?.weight).toBe(HAUL.weight.common);
        // `twigs` is uncommon in jungle but common in forest: common wins.
        expect(haulPool(['jungle', 'forest']).find(e => e.itemId === 'twigs')?.weight).toBe(
            HAUL.weight.common,
        );
        expect(materialsFor([], 10, 1)).toEqual([]);
    });

    it('themes every ThemeTag, with registry materials only', () => {
        for (const tag of TAGS) {
            expect(haulPool([tag]).length, tag).toBeGreaterThan(0);
            for (const { itemId } of haulPool([tag])) {
                expect(getItemDef(itemId)?.category, `${tag}:${itemId}`).toBe('material');
            }
        }
        // Every registry dungeon hauls something.
        for (const def of DUNGEON_REGISTRY) {
            expect(haulPool(def.themeTags).length, def.id).toBeGreaterThan(0);
        }
    });

    it('is worth crafting, never more than the clear itself pays (doc 53 §7)', () => {
        const meanQty = (HAUL.qtyMin + HAUL.qtyMax) / 2;
        for (const def of DUNGEON_REGISTRY) {
            const pool = haulPool(def.themeTags);
            const total = pool.reduce((sum, entry) => sum + entry.weight, 0);
            const meanSell =
                pool.reduce((sum, entry) => sum + entry.weight * getItemDef(entry.itemId)!.sellPrice, 0) /
                total;
            const expected = haulRolls(def.floors) * meanQty * meanSell;
            expect(expected, def.id).toBeLessThan(clearMoney(dungeonLevel(def.index)));
        }
    });

    it('mints one grant id per material per run', () => {
        expect(haulGrantId('tiny-woods', 1234, 'wood')).toBe('haul:tiny-woods:1234:wood');
    });
});

describe('biome recipe discovery', () => {
    const tags: readonly ThemeTag[] = ['forest', 'cave'];
    const candidates = CRAFT_RECIPES.filter(recipe => recipe.learn === 'scroll' &&
        recipe.themeTags?.some(tag => tags.includes(tag)));
    const roll = (seed: number, known: ReadonlySet<string> = new Set(), id = 'tiny-woods') =>
        haulFor(tags, 5, seed, id, known);

    it('is deterministic per dungeon, seed and known set, succeeding at about scrollChance', () => {
        const drops = new Set<string>();
        let misses = 0;
        let changedDungeon = false;
        for (let seed = 0; seed < 1000; seed++) {
            const haul = roll(seed);
            expect(haul).toEqual(roll(seed));
            if (haul.scroll) {
                drops.add(haul.scroll);
                expect(candidates.some(recipe => recipe.id === haul.scroll)).toBe(true);
            } else misses++;
            if (haul.scroll !== roll(seed, new Set(), 'other-dungeon').scroll) changedDungeon = true;
        }
        expect(drops.size).toBeGreaterThan(1);
        // 1000 clears at the tuned chance: within a generous band of it.
        const hits = (1000 - misses) / 1000;
        expect(hits).toBeGreaterThan(HAUL.scrollChance * 0.6);
        expect(hits).toBeLessThan(HAUL.scrollChance * 1.4);
        expect(changedDungeon).toBe(true);
    });

    it('stays above the 4% a player reported as hundreds of runs without a basic recipe (2026-12-13)', () => {
        expect(HAUL.scrollChance).toBeGreaterThan(0.04);
        expect(HAUL.scrollChance).toBeLessThanOrEqual(1);
    });

    it('names only scroll recipes as the basics, and weights them over the rest', () => {
        expect(HAUL.basicRecipes.length).toBeGreaterThan(0);
        expect(HAUL.basicRecipeWeight).toBeGreaterThan(1);
        for (const id of HAUL.basicRecipes) {
            const recipe = CRAFT_RECIPES.find(r => r.id === id);
            expect(recipe?.learn, id).toBe('scroll');
            expect(scrollPickWeight(recipe!), id).toBe(HAUL.basicRecipeWeight);
        }
        for (const recipe of CRAFT_RECIPES) {
            if (!HAUL.basicRecipes.includes(recipe.id)) expect(scrollPickWeight(recipe), recipe.id).toBe(1);
        }
    });

    it('picks an unknown basic more often than any other unknown recipe', () => {
        const basics = candidates.filter(recipe => HAUL.basicRecipes.includes(recipe.id));
        expect(basics.length).toBeGreaterThan(0);
        const counts = new Map<string, number>();
        let hits = 0;
        for (let seed = 0; seed < 40_000; seed++) {
            const scroll = roll(seed).scroll;
            if (!scroll) continue;
            hits++;
            counts.set(scroll, (counts.get(scroll) ?? 0) + 1);
        }
        const total = candidates.reduce((sum, recipe) => sum + scrollPickWeight(recipe), 0);
        const basicShare = basics.reduce((sum, recipe) => sum + (counts.get(recipe.id) ?? 0), 0) / hits;
        const expectedShare = basics.length * HAUL.basicRecipeWeight / total;
        expect(basicShare).toBeGreaterThan(expectedShare * 0.8);
        expect(basicShare).toBeLessThan(expectedShare * 1.2);
        expect(basicShare).toBeGreaterThan(basics.length / candidates.length);
    });

    it('still teaches the other recipes once the basics are known', () => {
        const known = new Set<string>(HAUL.basicRecipes);
        const drops = Array.from({ length: 2000 }, (_, seed) => roll(seed, known).scroll).filter(Boolean);
        expect(drops.length).toBeGreaterThan(0);
        for (const id of drops) expect(HAUL.basicRecipes.includes(id!), id).toBe(false);
    });

    it('never picks a known recipe, and teaches the last unknown one on a successful roll', () => {
        const remaining = candidates[0].id;
        const known = new Set(CRAFT_RECIPES.map(recipe => recipe.id).filter(id => id !== remaining));
        const drops = Array.from({ length: 1000 }, (_, seed) => roll(seed, known).scroll).filter(Boolean);
        expect(drops.length).toBeGreaterThan(0);
        expect(new Set(drops)).toEqual(new Set([remaining]));
    });

    it('drops nothing when no matching unknown scroll remains, without changing materials', () => {
        const known = new Set(candidates.map(recipe => recipe.id));
        for (let seed = 0; seed < 100; seed++) {
            expect(roll(seed, known).scroll).toBeUndefined();
            expect(roll(seed, known).materials).toEqual(roll(seed).materials);
            expect(haulFor([], 5, seed, 'tiny-woods', new Set()).scroll).toBeUndefined();
        }
    });

    it('leaves the combat RNG stream untouched, including discovery', () => {
        seedGameplayRng(123);
        const next = gameplayRng();
        seedGameplayRng(123);
        for (let seed = 0; seed < 100; seed++) roll(seed);
        expect(gameplayRng()).toBe(next);
    });

    it('names the same candidates the pick draws from, for every dungeon (the wiki table reads them)', () => {
        for (const def of DUNGEON_REGISTRY) {
            const expected = CRAFT_RECIPES.filter(recipe => recipe.learn === 'scroll' &&
                recipe.themeTags?.some(tag => def.themeTags.includes(tag))).map(recipe => recipe.id).sort();
            expect(scrollRecipesFor(def.themeTags).map(recipe => recipe.id), def.id).toEqual(expected);
            const ids = new Set(expected);
            for (let seed = 0; seed < 200; seed++) {
                const scroll = haulFor(def.themeTags, 5, seed, def.id, new Set()).scroll;
                if (scroll) expect(ids.has(scroll), `${def.id} seed ${seed}: ${scroll}`).toBe(true);
            }
        }
    });

    it('leaves known recipes out of the candidates', () => {
        const all = scrollRecipesFor(tags);
        const known = new Set(all.slice(0, 3).map(recipe => recipe.id));
        expect(scrollRecipesFor(tags, known)).toEqual(all.slice(3));
    });

    it('teaches every scroll recipe in at least one dungeon', () => {
        const taught = new Set(DUNGEON_REGISTRY.flatMap(def => scrollRecipesFor(def.themeTags).map(recipe => recipe.id)));
        for (const recipe of CRAFT_RECIPES) {
            if (recipe.learn === 'scroll') expect(taught.has(recipe.id), recipe.id).toBe(true);
        }
    });

    it('tags every scroll recipe and leaves starters out of discovery', () => {
        for (const recipe of CRAFT_RECIPES) {
            if (recipe.learn === 'scroll') expect(recipe.themeTags?.length, recipe.id).toBeGreaterThan(0);
            else expect(recipe.themeTags, recipe.id).toBeUndefined();
        }
    });
});
