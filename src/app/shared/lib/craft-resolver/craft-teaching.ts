import { offeredCraftRecipes } from '../../config/craft-recipes.config';
import { emptyGateSnapshot, evaluateGate } from '../progression-gate/gate';

/**
 * The ids of every recipe the story has taught a save with these beats (doc 53
 * §15), in table order; `beats` by the ids `markBeat` takes, with no `spine.`
 * prefix. Pure: `CraftingService.learnTaught` reads the save, asks this and
 * records the answer.
 */
export function recipesTaughtBy(beats: ReadonlySet<string>): string[] {
    const snapshot = { ...emptyGateSnapshot(), beats };
    return offeredCraftRecipes().filter(recipe => recipe.taughtBy && evaluateGate(recipe.taughtBy, snapshot)).map(
        recipe => recipe.id,
    );
}
