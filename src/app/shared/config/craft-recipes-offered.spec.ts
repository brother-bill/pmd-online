import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { recipesTaughtAtRank } from '../lib/craft-resolver/craft-teaching';
import { scrollRecipesFor } from '../lib/material-haul/material-haul';
import { BALANCE } from './balance.config';
import { CRAFT_RECIPES, offeredCraftRecipes } from './craft-recipes.config';
import type { ThemeTag } from './dungeon-registry';
import { convertFurniture, usePacks } from './pack-assets';
import { scrollWareId, waresStockShelves } from './shops/shop.config';

const TAGS = Object.keys(BALANCE.crafting.haul.table) as ThemeTag[];
const row = (recipeId: string) => ({ itemKey: scrollWareId(recipeId), shelf: 'workshop', seasonal: false, qty: 1, buyPrice: BALANCE.crafting.scrollPrice });
const sold = () => waresStockShelves([row('patchwork_quilt_bed'), row('compost')], { ownedAccessories: new Set(), knownRecipes: new Set() }).scrolls.map(({ name }) => name);
const gone = (id: string) => !offeredCraftRecipes().some(recipe => recipe.id === id);

describe('the recipes there are for a player', () => {
    beforeEach(() => {
        usePacks();
        convertFurniture();
    });
    afterEach(() => {
        usePacks(false);
        convertFurniture(false);
    });

    it('are all of them before the old furniture is converted', () => {
        convertFurniture(false);
        expect(offeredCraftRecipes()).toEqual(CRAFT_RECIPES);
        expect(sold()).toContain('patchwork_quilt_bed');
        expect(recipesTaughtAtRank(2)).toEqual(['trophy_bronze']);
    });

    it('leave out converted furniture wherever a recipe is taught or sold', () => {
        expect(gone('patchwork_quilt_bed')).toBe(true);
        expect(scrollRecipesFor(TAGS).filter(({ id }) => gone(id))).toEqual([]);
        expect(sold()).toEqual(['compost']);
        expect(recipesTaughtAtRank(2)).toEqual([]);
    });

    it('keep the materials, tools, clothes and garden beds, and leave every kind of dungeon something to teach', () => {
        for (const recipe of CRAFT_RECIPES.filter(({ output }) => output.kind !== 'furniture')) expect(gone(recipe.id), recipe.id).toBe(false);
        expect(gone('crop_bed_reviver')).toBe(false);
        expect(scrollRecipesFor(TAGS).some(({ id }) => id === 'pack_barrel')).toBe(true);
        for (const tag of TAGS) expect(scrollRecipesFor([tag]), tag).not.toEqual([]);
    });
});
