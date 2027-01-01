import { recipesTaughtBy } from './craft-teaching';

/** Doc 53 §15: what a save has been taught by the beats it has played. */
describe('recipesTaughtBy', () => {
    it('teaches a fresh save nothing', () => {
        expect(recipesTaughtBy(new Set())).toEqual([]);
    });

    it('teaches a story recipe on its own beat, however long ago, and on no other', () => {
        expect(recipesTaughtBy(new Set(['act1.guild-induction']))).toEqual(['guild_badge']);
        expect(recipesTaughtBy(new Set(['square.pond', 'act1.guild-induction', 'act2.groudon']))).toEqual(['guild_badge']);
        // These taught the statues of the old furniture, which nobody can make any more.
        expect(recipesTaughtBy(new Set(['act1.lugia', 'act2.groudon', 'square.pond']))).toEqual([]);
    });
});
