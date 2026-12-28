import { offeredCraftRecipes } from '../../config/craft-recipes.config';
import { emptyGateSnapshot, evaluateGate } from '../progression-gate/gate';

/**
 * The recipes the story and the rank ladder teach (doc 53 §15). Pure: no
 * Angular, no save. `CraftingService.learnTaught` reads the save, asks this
 * and records the answer.
 */
export interface CraftTeachingState {
    /** Beats that have played, by the ids `markBeat` takes (no `spine.` prefix). */
    beats: ReadonlySet<string>;
    /** The highest tier the team has ever held (`highestTierReached`), so a lost rank takes no recipe back. */
    rankTier: number;
}

/** The ids of every recipe a save in this state has been taught, in table order. */
export function recipesTaughtBy({ beats, rankTier }: CraftTeachingState): string[] {
    const snapshot = { ...emptyGateSnapshot(), beats, rankTier };
    return offeredCraftRecipes().filter(recipe => recipe.taughtBy && evaluateGate(recipe.taughtBy, snapshot)).map(
        recipe => recipe.id,
    );
}

/** The ids of the recipes reaching rank `tier` itself teaches, for its ceremony; most ranks teach none. */
export function recipesTaughtAtRank(tier: number): string[] {
    return offeredCraftRecipes().filter(({ taughtBy }) => taughtBy?.kind === 'rank' && taughtBy.tier === tier).map(
        recipe => recipe.id,
    );
}
