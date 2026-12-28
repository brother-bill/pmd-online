import { wardrobeKey } from '../../config/accessories.config';
import { getCraftRecipe } from '../../config/craft-recipes.config';
import { itemNameText } from '../items/item-name';
import type { Translate } from '../log-line/log-line';

/**
 * What a recipe makes, by name in the player's language: the item's name, or
 * the Wardrobe piece's, or the furniture's. An id this build has no recipe for comes back as is.
 */
export function craftOutputName(recipeId: string, t: Translate): string {
    const output = getCraftRecipe(recipeId)?.output;
    if (!output) return recipeId;
    if (output.kind === 'ware') return t(`story.crafting.piece.${recipeId}`);
    return output.kind === 'accessory' ? t(wardrobeKey(output.id)) : itemNameText(output.id, t);
}
