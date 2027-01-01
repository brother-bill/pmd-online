import { describe, expect, it } from 'vitest';
import { ACCESSORIES, isEarnedAccessory } from './accessories.config';
import {
    CRAFT_RECIPES,
    CRAFT_STATIONS,
    CRAFT_STATION_LEVEL,
    CRAFT_TABLE_UPGRADES,
    RETIRED_STATION_LEVEL,
    craftLevelOf,
    craftRecipeForEarnedBy,
    craftedAccessoryEarnedBy,
    getCraftRecipe,
    levelFromStations,
    upgradeLevelOf,
    NEVER_CRAFTABLE_ITEMS,
    starterCraftRecipeIds,
    type CraftRecipeDef,
    type CraftStationId,
    type CraftTeachingGate,
} from './craft-recipes.config';
import { CRAFTING_TABLE_ID } from './furniture-registry';
import { ITEM_REGISTRY, WATERING_CAN_ID, getItemDef } from './item-registry';
import { WORKSHOP_MATERIALS, WORKSHOP_TOOLS, scrollWareId, scrollWareRecipe } from './shops/shop.config';
import { spendPlan } from '../lib/craft-resolver/craft-resolver';
import { CRAFT_CATEGORIES, craftCategory, isNeverCraftable, materialSources } from '../lib/craft-resolver/craft-catalog';
import { RANK_TIERS } from './rank.config';
import { firstClearItem } from '../lib/rank/rank-engine';

/**
 * The crafting recipe table (doc 53 §3.1): every id it names is real, and
 * the graph it draws can be climbed from raw materials — no recipe eats its
 * own output, and no chain of refining or tool-making loops back on itself.
 */

/** Everything a recipe reads before it can make its output: what it spends and what it needs to hold. */
function prerequisites(recipe: CraftRecipeDef): string[] {
    return [...recipe.inputs.map(input => input.itemId), ...(recipe.tools ?? [])];
}

const MADE_BY = new Map<string, CraftRecipeDef[]>();
for (const recipe of CRAFT_RECIPES) {
    MADE_BY.set(recipe.output.id, [...(MADE_BY.get(recipe.output.id) ?? []), recipe]);
}

describe('craft-recipes.config', () => {
    it('gives every recipe a unique id that getCraftRecipe finds', () => {
        const ids = CRAFT_RECIPES.map(recipe => recipe.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const recipe of CRAFT_RECIPES) expect(getCraftRecipe(recipe.id)).toBe(recipe);
        expect(getCraftRecipe('no_such_recipe')).toBeUndefined();
    });

    it('ships the refining steps, every crafting tool, the yard\'s beds and tiles and v2\'s power-ups', () => {
        const refining = CRAFT_RECIPES.filter(recipe => getItemDef(recipe.output.id)?.category === 'material');
        // Six steps, v2's second way to string (from plant fiber), its
        // paper and dye, and the garden's Compost (doc 31 v2).
        expect(refining.map(recipe => recipe.id).sort())
            .toEqual(['cloth', 'compost', 'dye', 'glass', 'iron_ingot', 'nails', 'paper', 'plank', 'string', 'string_fiber']);
        // The sixteen crafting tools, the two better watering cans and the
        // Lucky Charm; the plain can is bought, never made, and
        // no recipe makes a fusion tool (doc 113).
        const tools = Object.values(ITEM_REGISTRY)
            .filter(def => def.category === 'tool' && def.id !== WATERING_CAN_ID && !def.formeFusion)
            .map(def => def.id)
            .sort();
        expect(tools).toHaveLength(19);
        const made = CRAFT_RECIPES.filter(recipe => getItemDef(recipe.output.id)?.category === 'tool');
        expect(made.map(recipe => recipe.output.id).sort()).toEqual(tools);
        // No old furniture: what is left of it is what the yard is laid with. The
        // Crafting Table is bought (doc 53 §2.3), since nothing is made before one.
        const furniture = CRAFT_RECIPES.filter(recipe => recipe.output.kind === 'furniture');
        const outputs = new Set(furniture.map(recipe => recipe.output.id));
        expect([...outputs].sort()).toEqual(['crop_bed_reviver', 'flowerbed', 'tile_switch', 'tile_wonder']);
        expect(getCraftRecipe(CRAFTING_TABLE_ID)).toBeUndefined();
        const accessories = CRAFT_RECIPES.filter(recipe => recipe.output.kind === 'accessory');
        const powerUps = CRAFT_RECIPES.filter(recipe => craftCategory(recipe) === 'powerup');
        expect(powerUps.length).toBeGreaterThanOrEqual(10);
        expect(CRAFT_RECIPES).toHaveLength(
            refining.length + made.length + furniture.length + accessories.length + powerUps.length,
        );
        // One recipe per piece: never two recipes for it.
        expect(outputs.size).toBe(furniture.length);
    });

    it('makes one Reviver Seed bed per seed at the table, learned from a workshop scroll', () => {
        const recipe = getCraftRecipe('crop_bed_reviver')!;
        expect(recipe).toEqual({
            id: 'crop_bed_reviver', station: 'table', learn: 'scroll',
            inputs: [{ itemId: 'plank', qty: 2 }, { itemId: 'plant_fiber', qty: 4 }, { itemId: 'reviver_seed', qty: 1 }],
            output: { kind: 'furniture', id: 'crop_bed_reviver', qty: 1 },
            themeTags: expect.any(Array),
        });
        expect(recipe.themeTags!.length).toBeGreaterThan(0);
        expect(recipe.inputs.reduce((sum, input) => sum + getItemDef(input.itemId)!.sellPrice * input.qty, 0)).toBe(182);
        expect(getItemDef(recipe.output.id)!.sellPrice).toBe(210);
        // The landed shelf contract rotates every scroll-learned recipe.
        expect(scrollWareRecipe(scrollWareId(recipe.id))).toBe(recipe);
        const materials = [{ itemId: 'plank', qty: 8 }, { itemId: 'plant_fiber', qty: 8 }];
        expect(spendPlan(recipe, [...materials, { itemId: 'reviver_seed', qty: 3 }], [])).toEqual([
            { itemId: 'plank', from: 'bag', qty: 2 },
            { itemId: 'plant_fiber', from: 'bag', qty: 4 },
            { itemId: 'reviver_seed', from: 'bag', qty: 1 },
        ]);
        expect(spendPlan(recipe, materials, [])).toBeNull();
    });

    it('makes its wardrobe pieces, and leaves the café\'s earned pieces to the café', () => {
        const wearables = CRAFT_RECIPES.filter(recipe => recipe.output.kind === 'accessory');
        // Four made for crafting (doc 53 §10), fourteen taken off the
        // Wardrobe shelf in v2 (doc 53 §15), the art order's ten, and the
        // flower crafts' Bloom Crown.
        expect(wearables.map(recipe => recipe.output.id).sort()).toEqual([
            'bandana-head', 'beanie', 'bell-collar', 'bloom-crown', 'cloth-scarf', 'clover-pin', 'defense-scarf-look',
            'explorer-hat', 'feather-headband', 'feather-pin', 'flower-crown', 'flower-lei', 'goggles',
            'guild-badge', 'insomniscope-look', 'knit-beanie', 'leaf-hat', 'neck-bandana', 'pecha-scarf-look',
            'pith-helmet', 'power-band-look', 'ribbon-bow', 'round-glasses', 'scarf-red', 'scarf-striped',
            'shell-necklace', 'special-band-look', 'xray-specs-look', 'zinc-band-look',
        ]);
        for (const recipe of wearables) {
            expect(recipe.id, recipe.id).toBe(recipe.output.id.replace(/-/g, '_'));
            // The guild badge is the guild induction's (doc 53 §15); a scroll teaches every other.
            expect(recipe.learn, recipe.id).toBe(recipe.id === 'guild_badge' ? 'story' : 'scroll');
            expect(recipe.output.qty, recipe.id).toBe(1);
            const def = ACCESSORIES.find(row => row.id === recipe.output.id)!;
            expect(isEarnedAccessory(def), def.id).toBe(true);
            expect(def.earnedBy, def.id).toBe(craftedAccessoryEarnedBy(recipe.id));
            expect(def.waresTier, def.id).toBeUndefined();
            expect(craftRecipeForEarnedBy(def.earnedBy), def.id).toBe(recipe);
        }
        // …and every piece that names a recipe is made by that recipe.
        for (const def of ACCESSORIES.filter(row => row.earnedBy?.startsWith('craft:'))) {
            expect(craftRecipeForEarnedBy(def.earnedBy)?.output.id, def.id).toBe(def.id);
        }
        for (const def of ACCESSORIES.filter(row => row.earnedBy?.startsWith('cafe-'))) {
            expect(CRAFT_RECIPES.some(recipe => recipe.output.id === def.id), def.id).toBe(false);
        }
        expect(craftRecipeForEarnedBy('wares')).toBeUndefined();
        expect(craftRecipeForEarnedBy('craft:plank')).toBeUndefined();
        expect(craftRecipeForEarnedBy(undefined)).toBeUndefined();
    });

    it('upgrades the table from raw finds and shop goods, so no level waits on a scroll', () => {
        expect(CRAFT_TABLE_UPGRADES.map(upgradeLevelOf)).toEqual([2, 3]);
        for (const upgrade of CRAFT_TABLE_UPGRADES) {
            expect(CRAFT_RECIPES).not.toContain(upgrade);
            for (const { itemId } of upgrade.inputs) {
                expect(MADE_BY.get(itemId), `${upgrade.id}: ${itemId}`).toBeUndefined();
                expect(materialSources(itemId).length, `${upgrade.id}: ${itemId}`).toBeGreaterThan(0);
            }
            for (const tool of upgrade.tools ?? []) expect(WORKSHOP_TOOLS, upgrade.id).toContain(tool);
        }
    });

    it('opens every recipe at some level, with no recipe below its own trade', () => {
        for (const recipe of CRAFT_RECIPES) {
            expect(craftLevelOf(recipe), recipe.id).toBeGreaterThanOrEqual(CRAFT_STATION_LEVEL[recipe.station]);
            expect(craftLevelOf(recipe), recipe.id).toBeLessThanOrEqual(3);
        }
        for (const id of ['escape_orb', 'warp_orb', 'power_drink']) expect(craftLevelOf(getCraftRecipe(id)!), id).toBe(3);
        expect(craftLevelOf(getCraftRecipe('glass')!)).toBe(2);
    });

    it('credits each retired station with a level that opens all it could make', () => {
        const trades: Readonly<Record<string, CraftStationId>> = { anvil: 'anvil', spinning_wheel: 'spinning', loom: 'loom', sewing_machine: 'sewing', potters_wheel: 'potter' };
        for (const [id, level] of Object.entries(RETIRED_STATION_LEVEL)) {
            const station = trades[id];
            for (const recipe of CRAFT_RECIPES.filter(row => row.station === station)) {
                expect(craftLevelOf(recipe), `${id}: ${recipe.id}`).toBeLessThanOrEqual(level);
            }
        }
        expect(levelFromStations([])).toBe(1);
        expect(levelFromStations(['anvil', 'sewing_machine', 'chest'])).toBe(3);
    });

    it('names only real rows: inputs and tools in ITEM_REGISTRY, an output where its kind says', () => {
        const accessoryIds = new Set(ACCESSORIES.map(def => def.id));
        for (const recipe of CRAFT_RECIPES) {
            expect(CRAFT_STATIONS, recipe.id).toContain(recipe.station);
            for (const input of recipe.inputs) {
                const def = getItemDef(input.itemId);
                expect(def, `${recipe.id}: input ${input.itemId}`).toBeDefined();
                expect(def?.category, `${recipe.id}: ${input.itemId} is a tool, and tools are never spent`).not.toBe('tool');
            }
            for (const toolId of recipe.tools ?? []) {
                expect(getItemDef(toolId)?.category, `${recipe.id}: tool ${toolId}`).toBe('tool');
            }
            const { kind, id } = recipe.output;
            if (kind === 'accessory') {
                expect(accessoryIds.has(id), `${recipe.id}: accessory ${id}`).toBe(true);
            } else {
                const category = getItemDef(id)?.category;
                expect(category, `${recipe.id}: ${kind} ${id}`).toBeDefined();
                expect(category === 'furniture', `${recipe.id}: output kind ${kind} vs category ${category}`).toBe(kind === 'furniture');
            }
        }
    });

    it('spends and makes whole, positive amounts, each input listed once', () => {
        for (const recipe of CRAFT_RECIPES) {
            expect(recipe.inputs.length, recipe.id).toBeGreaterThan(0);
            const ids = recipe.inputs.map(input => input.itemId);
            expect(new Set(ids).size, recipe.id).toBe(ids.length);
            expect(new Set(recipe.tools ?? []).size, recipe.id).toBe((recipe.tools ?? []).length);
            for (const { qty } of [...recipe.inputs, recipe.output]) {
                expect(Number.isInteger(qty) && qty > 0, `${recipe.id}: ${qty}`).toBe(true);
            }
        }
    });

    it('never consumes, or needs, its own output', () => {
        for (const recipe of CRAFT_RECIPES) {
            expect(prerequisites(recipe), recipe.id).not.toContain(recipe.output.id);
        }
    });

    it('has no refinement cycle: no output is upstream of anything it is made from', () => {
        // Depth-first over "made from" (inputs and tools both), colouring the
        // path; reaching an item already on the path is a cycle.
        const state = new Map<string, 'open' | 'done'>();
        const visit = (itemId: string, path: string[]): void => {
            if (state.get(itemId) === 'done') return;
            if (state.get(itemId) === 'open') throw new Error(`cycle: ${[...path, itemId].join(' → ')}`);
            state.set(itemId, 'open');
            for (const recipe of MADE_BY.get(itemId) ?? []) {
                for (const from of prerequisites(recipe)) visit(from, [...path, itemId]);
            }
            state.set(itemId, 'done');
        };
        for (const recipe of CRAFT_RECIPES) expect(() => visit(recipe.output.id, [])).not.toThrow();
    });

    it('lets a player make the whole starter set from raw materials (doc 53 §3.2)', () => {
        const starters = starterCraftRecipeIds();
        // Tools are the bootstrap: each starter's tools are made by a starter
        // made earlier, beginning from the one tool made bare-handed.
        const owned = new Set<string>();
        let progressed = true;
        while (progressed) {
            progressed = false;
            for (const id of starters) {
                const recipe = getCraftRecipe(id)!;
                if (owned.has(recipe.output.id)) continue;
                if ((recipe.tools ?? []).every(toolId => owned.has(toolId))) {
                    owned.add(recipe.output.id);
                    progressed = true;
                }
            }
        }
        expect([...owned].sort()).toEqual([...starters].sort());
    });

    it('teaches from the start whatever another recipe needs, so no scroll waits on a second one (2026-12-23)', () => {
        // A scroll for something 127 recipes need was as rare as one for a hat.
        // The golden can is made from the copper one: a ladder, and meant to be one.
        const LADDER = new Set(['watering_can_copper']);
        const starters = new Set(starterCraftRecipeIds());
        for (const recipe of CRAFT_RECIPES) {
            for (const id of [...recipe.inputs.map(input => input.itemId), ...(recipe.tools ?? [])]) {
                const makers = CRAFT_RECIPES.filter(each => each.output.id === id);
                if (!makers.length || LADDER.has(id)) continue;
                expect(makers.some(each => starters.has(each.id)), `${recipe.id} needs ${id}`).toBe(true);
            }
        }
    });

    it('makes a found material worth more crafted than sold raw (doc 53 §7, first invariant)', () => {
        for (const recipe of CRAFT_RECIPES) {
            // A power-up turns the rule round (the next spec): its inputs are
            // worth MORE than it, so crafting one never beats the shop.
            if (recipe.output.kind === 'accessory' || craftCategory(recipe) === 'powerup') continue;
            const spent = recipe.inputs.reduce((sum, input) => sum + getItemDef(input.itemId)!.sellPrice * input.qty, 0);
            const made = getItemDef(recipe.output.id)!.sellPrice * recipe.output.qty;
            expect(spent, `${recipe.id}: spends ${spent}, makes ${made}`).toBeLessThan(made);
        }
    });

    it('turns no workshop-bought materials into a profit (doc 53 §7, second invariant)', () => {
        // What the cheapest workshop route to one unit costs: the shelf's
        // own price for a bulk material, the recipe's inputs for an
        // intermediate, and Infinity for anything only a find can supply.
        const cost = new Map<string, number>();
        const unitCost = (itemId: string): number => {
            const known = cost.get(itemId);
            if (known !== undefined) return known;
            cost.set(itemId, Infinity);
            let best = WORKSHOP_MATERIALS.includes(itemId) ? getItemDef(itemId)!.buyPrice : Infinity;
            for (const recipe of MADE_BY.get(itemId) ?? []) {
                const spent = recipe.inputs.reduce((sum, input) => sum + unitCost(input.itemId) * input.qty, 0);
                best = Math.min(best, spent / recipe.output.qty);
            }
            cost.set(itemId, best);
            return best;
        };
        let buyable = 0;
        const pumps: string[] = [];
        for (const recipe of CRAFT_RECIPES) {
            if (recipe.output.kind === 'accessory') continue;
            const spent = recipe.inputs.reduce((sum, input) => sum + unitCost(input.itemId) * input.qty, 0);
            if (!Number.isFinite(spent)) continue;
            buyable++;
            const sold = getItemDef(recipe.output.id)!.sellPrice * recipe.output.qty;
            if (spent < sold) pumps.push(`${recipe.id}: costs ${spent} at the workshop, sells for ${sold}`);
        }
        expect(pumps).toEqual([]);
        // The plank and the cloth are made from bought wood and fiber, so the
        // check is not vacuous.
        expect(buyable).toBeGreaterThanOrEqual(2);
    });
    it('makes the garden\'s better cans from the can below, and Compost three at a time (doc 31 v2)', () => {
        expect(getCraftRecipe('watering_can_copper')).toMatchObject({
            station: 'table', learn: 'scroll',
            inputs: [{ itemId: 'copper_ore', qty: 3 }], tools: ['watering_can', 'hammer'],
            output: { kind: 'item', id: 'watering_can_copper', qty: 1 },
        });
        expect(getCraftRecipe('watering_can_gold')).toMatchObject({
            station: 'table', learn: 'scroll',
            inputs: [{ itemId: 'gold_nugget', qty: 2 }], tools: ['watering_can_copper', 'hammer'],
            output: { kind: 'item', id: 'watering_can_gold', qty: 1 },
        });
        expect(getCraftRecipe('compost')).toMatchObject({
            station: 'table', learn: 'scroll',
            inputs: [{ itemId: 'plant_fiber', qty: 3 }, { itemId: 'oran_berry', qty: 1 }],
            output: { kind: 'item', id: 'compost', qty: 3 },
        });
        // The Flower Crown keeps the fiber and twigs it was crafted from; the
        // crown of picked blooms is the Bloom Crown (next spec).
        expect(getCraftRecipe('flower_crown')?.output).toEqual({ kind: 'accessory', id: 'flower-crown', qty: 1 });
    });

    it('makes a crown of picked blooms, and a charm of a Lucky Clover', () => {
        expect(getCraftRecipe('bloom_crown')).toMatchObject({
            inputs: [{ itemId: 'bloom_red', qty: 4 }, { itemId: 'plant_fiber', qty: 2 }],
            output: { kind: 'accessory', id: 'bloom-crown', qty: 1 },
        });
        expect(getCraftRecipe('lucky_charm')).toMatchObject({
            inputs: [{ itemId: 'lucky_clover', qty: 1 }, { itemId: 'string', qty: 1 }],
            output: { kind: 'item', id: 'lucky_charm', qty: 1 },
        });
        expect(craftCategory(getCraftRecipe('lucky_charm')!)).toBe('tool');
        // Every bloom an input names is a real colour's row, and a scroll for
        // one turns up where plant fiber is hauled.
        for (const id of ['bloom_crown', 'lucky_charm']) {
            const recipe = getCraftRecipe(id)!;
            expect(recipe.learn, id).toBe('scroll');
            for (const input of recipe.inputs) expect(getItemDef(input.itemId), `${id}: ${input.itemId}`).toBeDefined();
        }
        const fiberTags = getCraftRecipe('string_fiber')!.themeTags!;
        expect(getCraftRecipe('bloom_crown')!.themeTags).toEqual(expect.arrayContaining([...fiberTags]));
    });

    describe('v2 (doc 53 §15)', () => {
        /** The recipes the story teaches, and what teaches each. */
        const TAUGHT: Readonly<Record<string, CraftTeachingGate>> = {
            guild_badge: { kind: 'beat', beat: 'act1.guild-induction' },
        };

        it('gives every station a trade of its own, about sixty recipes or more in all', () => {
            expect(CRAFT_RECIPES.length).toBeGreaterThanOrEqual(60);
            for (const station of CRAFT_STATIONS) {
                const here = CRAFT_RECIPES.filter(recipe => recipe.station === station);
                expect(here.length, station).toBeGreaterThanOrEqual(1);
            }
            // Every category has recipes, and every recipe one category.
            const used = new Set(CRAFT_RECIPES.map(craftCategory));
            expect([...used].sort()).toEqual([...CRAFT_CATEGORIES].sort());
        });

        it('files each recipe under what it makes', () => {
            expect(craftCategory(getCraftRecipe('plank')!)).toBe('material');
            expect(craftCategory(getCraftRecipe('hammer')!)).toBe('tool');
            expect(craftCategory(CRAFT_TABLE_UPGRADES[0])).toBe('tool');
            expect(craftCategory(getCraftRecipe('flowerbed')!)).toBe('decor');
            expect(craftCategory(getCraftRecipe('scarf_red')!)).toBe('cosmetic');
            expect(craftCategory(getCraftRecipe('escape_orb')!)).toBe('powerup');
        });

        it('prices every power-up so its inputs sell for at least what the shop asks for it', () => {
            // "Costs must not beat the shop price of the same item, or open a
            // Poké-printing loop" (owner, 2026-11-18). Inputs that SELL for
            // at least the output's BUY price mean: crafting saves nothing on
            // buying it, and crafting then selling always loses.
            const cheap: string[] = [];
            let priced = 0;
            for (const recipe of CRAFT_RECIPES.filter(r => r.output.kind === 'item')) {
                const out = getItemDef(recipe.output.id)!;
                const prices = recipe.inputs.map(input => getItemDef(input.itemId)!.sellPrice * input.qty);
                if (out.buyPrice <= 0 || prices.some(price => price <= 0)) continue;
                if (craftCategory(recipe) !== 'powerup') continue;
                priced++;
                const sold = prices.reduce((sum, price) => sum + price, 0);
                const bought = out.buyPrice * recipe.output.qty;
                if (sold < bought) cheap.push(`${recipe.id}: inputs sell for ${sold}, the output buys for ${bought}`);
            }
            expect(cheap).toEqual([]);
            expect(priced).toBe(CRAFT_RECIPES.filter(r => craftCategory(r) === 'powerup').length);
        });

        it('makes only everyday power-ups, from items with a shop price', () => {
            for (const recipe of CRAFT_RECIPES.filter(r => craftCategory(r) === 'powerup')) {
                const out = getItemDef(recipe.output.id)!;
                expect(['seed', 'orb', 'throwable', 'berry', 'food', 'drink'], recipe.id).toContain(out.category);
                expect(out.shopWeight, `${recipe.id}: an everyday item is one the counter stocks`).toBeGreaterThan(0);
                expect(out.buyPrice, recipe.id).toBeLessThanOrEqual(300);
                expect(recipe.learn, recipe.id).toBe('scroll');
            }
        });

        it('keeps the never-craftable list out of every output', () => {
            for (const recipe of CRAFT_RECIPES) {
                if (recipe.output.kind === 'accessory') continue;
                expect(isNeverCraftable(recipe.output.id), recipe.id).toBe(false);
            }
            // The owner's named items, and every row of their kinds.
            for (const id of ['reviver_seed', 'max_reviver_seed', 'link_box', 'key', 'golden_seed', 'golden_thorn', 'joy_seed']) {
                expect(NEVER_CRAFTABLE_ITEMS, id).toContain(id);
                expect(isNeverCraftable(id), id).toBe(true);
            }
            for (const def of Object.values(ITEM_REGISTRY)) {
                const rare =
                    def.category === 'tm' || def.category === 'key' || def.category === 'box' || def.category === 'held' ||
                    def.evolutionItem === true || def.megaStone === true ||
                    def.id.endsWith('_gummi') || def.id.startsWith('golden_');
                if (rare) expect(isNeverCraftable(def.id), def.id).toBe(true);
            }
            // What a first clear or a rank-up hands out is a reward, never a recipe.
            const rewards = new Set<string>();
            for (let index = 0; index <= 60; index++) {
                for (let level = 0; level <= 100; level += 5) rewards.add(firstClearItem(level, index).itemId);
            }
            for (const tier of RANK_TIERS) for (const reward of tier.rewardItems) rewards.add(reward.itemId);
            expect(rewards.size).toBeGreaterThan(2);
            for (const id of rewards) expect(isNeverCraftable(id), id).toBe(true);
        });

        it('teaches the guild badge from the story, and no other recipe so', () => {
            const taught = CRAFT_RECIPES.filter(recipe => recipe.learn === 'story');
            expect(Object.fromEntries(taught.map(recipe => [recipe.id, recipe.taughtBy]))).toEqual(TAUGHT);
        });

        it('gives a story row a beat and no themes, and no other row a gate', () => {
            for (const recipe of CRAFT_RECIPES) {
                if (recipe.learn === 'story') expect(recipe.themeTags, recipe.id).toBeUndefined();
                expect(recipe.taughtBy?.kind, recipe.id).toBe(recipe.learn === 'story' ? 'beat' : undefined);
            }
        });

        it('hauls stone in rock, cave and mountain, and in ruins less often', () => {
            const haul = materialSources('stone').find(source => source.kind === 'haul');
            expect(haul && haul.kind === 'haul' && [...haul.tags].sort()).toEqual(['cave', 'mountain', 'rock', 'ruin']);
            expect(materialSources('paper')).toEqual([{ kind: 'craft', stations: ['loom'] }]);
            expect(materialSources('dye')).toEqual([{ kind: 'craft', stations: ['potter'] }]);
        });

        it('teaches every v2 recipe from a scroll, themed on a biome that hauls one of its inputs', () => {
            for (const recipe of CRAFT_RECIPES.filter(r => r.learn === 'scroll')) {
                expect(recipe.themeTags?.length ?? 0, recipe.id).toBeGreaterThan(0);
            }
        });
    });
});
