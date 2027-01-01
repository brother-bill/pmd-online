import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { scrollRecipesFor } from '../lib/material-haul/material-haul';
import { BALANCE } from './balance.config';
import { CRAFT_RECIPES, getCraftRecipe, offeredCraftRecipes } from './craft-recipes.config';
import type { ThemeTag } from './dungeon-registry';
import { convertFurniture, usePacks } from './pack-assets';
import { scrollWareId, waresStockShelves } from './shops/shop.config';

const TAGS = Object.keys(BALANCE.crafting.haul.table) as ThemeTag[];
const row = (recipeId: string) => ({ itemKey: scrollWareId(recipeId), shelf: 'workshop', seasonal: false, qty: 1, buyPrice: BALANCE.crafting.scrollPrice });
const sold = () => waresStockShelves([row('patchwork_quilt_bed'), row('pack_barrel'), row('compost')], { ownedAccessories: new Set(), knownRecipes: new Set() }).scrolls.map(({ name }) => name);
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

    it('are the table\'s, and the art packs\' pieces once those took the old furniture\'s place', () => {
        expect(offeredCraftRecipes().filter(({ output }) => output.kind !== 'ware')).toEqual(CRAFT_RECIPES);
        expect(gone('pack_barrel')).toBe(false);
        convertFurniture(false);
        expect(offeredCraftRecipes()).toEqual(CRAFT_RECIPES);
        expect(gone('pack_barrel')).toBe(true);
        expect(scrollRecipesFor(TAGS).filter(({ id }) => gone(id))).toEqual([]);
        expect(sold()).toEqual(['compost']);
    });

    it('sell no scroll for old furniture, which the server still lists', () => {
        expect(getCraftRecipe('patchwork_quilt_bed')).toBeUndefined();
        expect(sold()).toEqual(['pack_barrel', 'compost']);
    });

    it('keep the materials, tools, clothes and garden beds, and leave every kind of dungeon something to teach', () => {
        for (const recipe of CRAFT_RECIPES.filter(({ output }) => output.kind !== 'furniture')) expect(gone(recipe.id), recipe.id).toBe(false);
        expect(gone('crop_bed_reviver')).toBe(false);
        expect(scrollRecipesFor(TAGS).some(({ id }) => id === 'pack_barrel')).toBe(true);
        for (const tag of TAGS) expect(scrollRecipesFor([tag]), tag).not.toEqual([]);
    });
});
