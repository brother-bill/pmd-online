import { describe, expect, it } from 'vitest';
import type { CraftRecipeDef } from '../../config/craft-recipes.config';
import { CRAFT_RECIPES } from '../../config/craft-recipes.config';
import { craftability, craftCountLimit, craftCounts, ingredientSpendPlan, recipeNeeds, spendPlan } from './craft-resolver';

/** Doc 53 §3.4's refusals and spend order, on a recipe with two inputs and two tools. */
const TOOLBOX: CraftRecipeDef = {
    id: 'toolbox',
    station: 'table',
    inputs: [
        { itemId: 'plank', qty: 3 },
        { itemId: 'nails', qty: 4 },
    ],
    tools: ['hammer', 'saw'],
    output: { kind: 'item', id: 'toolbox', qty: 1 },
    learn: 'scroll',
};

const KNOWN = new Set(['toolbox']);

describe('craftCounts', () => {
    it('counts loose bag copies and every storage copy, locked ones included', () => {
        const counts = craftCounts(
            [
                { itemId: 'plank', qty: 4, stickyQty: 1 },
                { itemId: 'nails', qty: 2, stickyQty: 2 },
                { itemId: 'hammer', qty: 1 },
            ],
            [
                { itemId: 'plank', qty: 2, lockedQty: 3 },
                { itemId: 'saw', qty: 0, lockedQty: 1 },
            ],
        );
        expect(Object.fromEntries(counts)).toEqual({ plank: 8, hammer: 1, saw: 1 });
    });

    it('never counts below zero from a stuck count above the stack', () => {
        expect(craftCounts([{ itemId: 'plank', qty: 2, stickyQty: 5 }], []).get('plank')).toBeUndefined();
    });
});

describe('craftability', () => {
    it('is ok with the recipe known, the tools owned and the inputs on hand', () => {
        const counts = new Map([['plank', 3], ['nails', 4], ['hammer', 1], ['saw', 1]]);
        expect(craftability(TOOLBOX, counts, KNOWN)).toEqual({
            ok: true,
            unknown: false,
            missingInputs: [],
            missingTools: [],
        });
    });

    it('reports every reason at once: unknown, short inputs and missing tools', () => {
        const counts = new Map([['plank', 1], ['nails', 4], ['hammer', 1]]);
        expect(craftability(TOOLBOX, counts, new Set())).toEqual({
            ok: false,
            unknown: true,
            missingInputs: [{ itemId: 'plank', need: 3, have: 1 }],
            missingTools: ['saw'],
        });
    });

    it('refuses a known recipe the player cannot pay for', () => {
        const result = craftability(TOOLBOX, new Map([['hammer', 1], ['saw', 1]]), KNOWN);
        expect(result.ok).toBe(false);
        expect(result.unknown).toBe(false);
        expect(result.missingInputs).toEqual([
            { itemId: 'plank', need: 3, have: 0 },
            { itemId: 'nails', need: 4, have: 0 },
        ]);
    });

    it('reads a stuck tool as not owned, through craftCounts', () => {
        const counts = craftCounts(
            [
                { itemId: 'plank', qty: 3 },
                { itemId: 'nails', qty: 4 },
                { itemId: 'hammer', qty: 1, stickyQty: 1 },
                { itemId: 'saw', qty: 1 },
            ],
            [],
        );
        expect(craftability(TOOLBOX, counts, KNOWN).missingTools).toEqual(['hammer']);
    });

    it('needs nothing of a recipe it does not name', () => {
        const plank = CRAFT_RECIPES.find(recipe => recipe.id === 'plank');
        expect(plank).toBeDefined();
        if (!plank) return;
        expect(recipeNeeds(plank)).toEqual(new Map([['wood', 2]]));
        expect(craftability(plank, new Map([['wood', 2], ['saw', 1]]), new Set(['plank'])).ok).toBe(true);
    });
});

describe('spendPlan', () => {
    it('takes the bag first, then storage free copies, then locked ones', () => {
        const plan = spendPlan(
            TOOLBOX,
            [{ itemId: 'plank', qty: 1 }],
            [
                { itemId: 'plank', qty: 1, lockedQty: 5 },
                { itemId: 'nails', qty: 10 },
            ],
        );
        expect(plan).toEqual([
            { itemId: 'plank', from: 'bag', qty: 1 },
            { itemId: 'plank', from: 'storage', qty: 1 },
            { itemId: 'plank', from: 'storageLocked', qty: 1 },
            { itemId: 'nails', from: 'storage', qty: 4 },
        ]);
    });

    it('stops at what it needs and leaves the rest where it is', () => {
        expect(
            spendPlan(TOOLBOX, [{ itemId: 'plank', qty: 9 }, { itemId: 'nails', qty: 9 }], [{ itemId: 'plank', qty: 9 }]),
        ).toEqual([
            { itemId: 'plank', from: 'bag', qty: 3 },
            { itemId: 'nails', from: 'bag', qty: 4 },
        ]);
    });

    it('never spends a stuck bag copy', () => {
        const plan = spendPlan(
            TOOLBOX,
            [
                { itemId: 'plank', qty: 3, stickyQty: 2 },
                { itemId: 'nails', qty: 4 },
            ],
            [{ itemId: 'plank', qty: 2 }],
        );
        expect(plan).toEqual([
            { itemId: 'plank', from: 'bag', qty: 1 },
            { itemId: 'plank', from: 'storage', qty: 2 },
            { itemId: 'nails', from: 'bag', qty: 4 },
        ]);
        expect(spendPlan(TOOLBOX, [{ itemId: 'plank', qty: 3, stickyQty: 1 }, { itemId: 'nails', qty: 4 }], [])).toBeNull();
    });

    it('is null when any input is short, so no partial plan exists', () => {
        expect(spendPlan(TOOLBOX, [{ itemId: 'plank', qty: 3 }, { itemId: 'nails', qty: 3 }], [])).toBeNull();
        expect(spendPlan(TOOLBOX, [], [])).toBeNull();
    });

    it('never spends a tool, even one held in the bag', () => {
        const plan = spendPlan(
            TOOLBOX,
            [
                { itemId: 'plank', qty: 3 },
                { itemId: 'nails', qty: 4 },
                { itemId: 'hammer', qty: 1 },
                { itemId: 'saw', qty: 1 },
            ],
            [],
        );
        expect(plan?.map(step => step.itemId)).toEqual(['plank', 'nails']);
    });

    it('covers every launch recipe exactly when its inputs are all in the bag', () => {
        for (const recipe of CRAFT_RECIPES) {
            const bag = recipe.inputs.map(input => ({ itemId: input.itemId, qty: input.qty }));
            const plan = spendPlan(recipe, bag, []);
            expect(plan, recipe.id).toEqual(recipe.inputs.map(input => ({ ...input, from: 'bag' })));
        }
    });
});

describe('several crafts at once (doc 53 §15)', () => {
    const counts = new Map([['plank', 10], ['nails', 13], ['hammer', 1], ['saw', 1]]);

    it('needs and spends count times the inputs, never a partial batch', () => {
        expect(Object.fromEntries(recipeNeeds(TOOLBOX, 3))).toEqual({ plank: 9, nails: 12 });
        expect(craftability(TOOLBOX, counts, KNOWN, 3).ok).toBe(true);
        expect(craftability(TOOLBOX, counts, KNOWN, 4).missingInputs).toEqual([
            { itemId: 'plank', need: 12, have: 10 },
            { itemId: 'nails', need: 16, have: 13 },
        ]);
        const bag = [{ itemId: 'plank', qty: 10 }, { itemId: 'nails', qty: 13 }];
        expect(spendPlan(TOOLBOX, bag, [], 3)).toEqual([
            { itemId: 'plank', from: 'bag', qty: 9 },
            { itemId: 'nails', from: 'bag', qty: 12 },
        ]);
        expect(spendPlan(TOOLBOX, bag, [], 4)).toBeNull();
    });

    it('offers as many as the inputs cover', () => {
        expect(craftCountLimit(TOOLBOX, counts, () => true)).toEqual({ max: 3, limitedBy: 'materials' });
        expect(craftCountLimit(TOOLBOX, new Map(), () => true)).toEqual({ max: 0, limitedBy: 'materials' });
    });

    it('holds a batch to one stack of the output', () => {
        const pebbles: CraftRecipeDef = { ...TOOLBOX, inputs: [{ itemId: 'sand', qty: 1 }], tools: [], output: { kind: 'item', id: 'geo_pebble', qty: 6 } };
        expect(craftCountLimit(pebbles, new Map([['sand', 500]]), () => true)).toEqual({ max: 16, limitedBy: 'stack' });
    });

    it('stops at the room left, and still offers one craft with no room at all', () => {
        expect(craftCountLimit(TOOLBOX, counts, qty => qty <= 2)).toEqual({ max: 2, limitedBy: 'room' });
        expect(craftCountLimit(TOOLBOX, counts, () => false)).toEqual({ max: 1, limitedBy: 'owed' });
    });

    it('makes a Wardrobe piece once', () => {
        const scarf: CraftRecipeDef = { ...TOOLBOX, output: { kind: 'accessory', id: 'scarf-red', qty: 1 } };
        expect(craftCountLimit(scarf, counts, () => true)).toEqual({ max: 1, limitedBy: 'once' });
    });
});

describe('ingredientSpendPlan (the TM tutor\'s price, 2026-12-10)', () => {
    it('spends by the craft rule: loose bag copies, then free storage, then locked; never a stuck copy', () => {
        const plan = ingredientSpendPlan(
            [{ itemId: 'plank', qty: 5 }, { itemId: 'nails', qty: 2 }],
            [{ itemId: 'plank', qty: 3, stickyQty: 1 }, { itemId: 'nails', qty: 2 }],
            [{ itemId: 'plank', qty: 1, lockedQty: 5 }],
        );
        expect(plan).toEqual([
            { itemId: 'plank', from: 'bag', qty: 2 },
            { itemId: 'plank', from: 'storage', qty: 1 },
            { itemId: 'plank', from: 'storageLocked', qty: 2 },
            { itemId: 'nails', from: 'bag', qty: 2 },
        ]);
    });

    it('is null when anything is short, so a partial payment is never written', () => {
        expect(ingredientSpendPlan([{ itemId: 'glass', qty: 3 }], [{ itemId: 'glass', qty: 2 }], [])).toBeNull();
    });
});
