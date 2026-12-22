import { CRAFT_RECIPES } from '../../../../shared/config/craft-recipes.config';
import { ACT1_CAMPAIGN } from './act1.campaign';
import { ACT2_CAMPAIGN } from './act2.campaign';
import { SQUARE_CAMPAIGN } from './square.campaign';

/**
 * A story recipe names its beat as a plain id, from a config that may not
 * import the story (doc 53 §15). A beat renamed here would leave the recipe
 * unlearnable with nothing to say so.
 */
describe('the beats that teach a crafting recipe', () => {
    const beats = new Set([ACT1_CAMPAIGN, ACT2_CAMPAIGN, SQUARE_CAMPAIGN].flatMap(campaign => campaign.beats.map(beat => beat.id)));
    const taught = CRAFT_RECIPES.flatMap(recipe =>
        recipe.taughtBy?.kind === 'beat' ? [{ id: recipe.id, beat: recipe.taughtBy.beat }] : [],
    );

    it('finds the story recipes', () => {
        expect(taught.length).toBeGreaterThan(0);
    });

    it.each(taught)('$id: $beat is a campaign beat', ({ beat }) => {
        expect(beats.has(beat)).toBe(true);
    });
});
