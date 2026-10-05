import { describe, expect, it } from 'vitest';
import { ACCESSORIES } from './accessories.config';
import {
    CRAFT_RECIPES,
    CRAFT_STATIONS,
    getCraftRecipe,
    starterCraftRecipeIds,
    type CraftRecipeDef,
    type CraftStationId,
} from './craft-recipes.config';
import { CRAFTING_TABLE_ID, FURNITURE_REGISTRY, getFurnitureDef } from './furniture-registry';
import { ITEM_REGISTRY, WATERING_CAN_ID, getItemDef } from './item-registry';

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

    it('ships the launch rows: the six refining steps, every crafting tool and the crafted stations', () => {
        const refining = CRAFT_RECIPES.filter(recipe => getItemDef(recipe.output.id)?.category === 'material');
        expect(refining.map(recipe => recipe.id).sort()).toEqual(['cloth', 'glass', 'iron_ingot', 'nails', 'plank', 'string']);
        const tools = Object.values(ITEM_REGISTRY)
            .filter(def => def.category === 'tool' && def.id !== WATERING_CAN_ID)
            .map(def => def.id)
            .sort();
        expect(tools).toHaveLength(16);
        const made = CRAFT_RECIPES.filter(recipe => getItemDef(recipe.output.id)?.category === 'tool');
        expect(made.map(recipe => recipe.output.id).sort()).toEqual(tools);
        // Every crafted furniture row has its recipe, and the Crafting Table
        // has none: it is bought (doc 53 §2.3), since nothing is made before one.
        const crafted = Object.values(FURNITURE_REGISTRY)
            .filter(def => def.source === 'craft')
            .map(def => def.id)
            .sort();
        const furniture = CRAFT_RECIPES.filter(recipe => recipe.output.kind === 'furniture');
        expect(furniture.map(recipe => recipe.output.id).sort()).toEqual(crafted);
        expect(crafted).toContain('anvil');
        expect(getCraftRecipe(CRAFTING_TABLE_ID)).toBeUndefined();
        expect(CRAFT_RECIPES).toHaveLength(refining.length + made.length + furniture.length);
    });

    it('makes every station from what stations made before it can make (doc 53 §3.1)', () => {
        // Which stations an item needs, all the way down: its recipe's own
        // station, plus whatever its inputs and tools need. A raw find needs
        // none. A station whose own recipe needs that station is one only
        // crafting could ever enter: the Anvil from ingots, say.
        const needs = new Map<string, Set<CraftStationId>>();
        const stationsFor = (itemId: string): Set<CraftStationId> => {
            const known = needs.get(itemId);
            if (known) return known;
            const recipe = MADE_BY.get(itemId)?.[0];
            const out = new Set<CraftStationId>(recipe ? [recipe.station] : []);
            needs.set(itemId, out);
            for (const from of recipe ? prerequisites(recipe) : []) {
                for (const station of stationsFor(from)) out.add(station);
            }
            return out;
        };
        for (const recipe of CRAFT_RECIPES.filter(r => r.output.kind === 'furniture')) {
            const station = getFurnitureDef(recipe.output.id)?.station;
            expect(recipe.station, recipe.id).toBe('table');
            expect(recipe.learn, recipe.id).toBe('scroll');
            if (station) expect([...stationsFor(recipe.output.id)], recipe.id).not.toContain(station);
        }
        // …and every station kind has a row to make (or buy) it.
        const placeable = new Set(Object.values(FURNITURE_REGISTRY).map(def => def.station).filter(Boolean));
        expect([...placeable].sort()).toEqual([...CRAFT_STATIONS].sort());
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

    it('lets the first table make the whole starter set from raw materials (doc 53 §3.2)', () => {
        const starters = starterCraftRecipeIds();
        expect(starters.sort()).toEqual(['hammer', 'nails', 'plank', 'saw']);
        for (const id of starters) expect(getCraftRecipe(id)?.station, id).toBe('table');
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
        expect([...owned].sort()).toEqual(['hammer', 'nails', 'plank', 'saw']);
    });

    it('makes a found material worth more crafted than sold raw (doc 53 §7, first invariant)', () => {
        for (const recipe of CRAFT_RECIPES) {
            if (recipe.output.kind === 'accessory') continue;
            const spent = recipe.inputs.reduce((sum, input) => sum + getItemDef(input.itemId)!.sellPrice * input.qty, 0);
            const made = getItemDef(recipe.output.id)!.sellPrice * recipe.output.qty;
            expect(spent, `${recipe.id}: spends ${spent}, makes ${made}`).toBeLessThan(made);
        }
    });
});
