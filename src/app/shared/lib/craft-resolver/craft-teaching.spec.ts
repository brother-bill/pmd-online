import { RANK_TIERS } from '../../config/rank.config';
import { highestTierReached, rankTierPaidFlag } from '../rank/rank-rewards';
import { recipesTaughtBy } from './craft-teaching';

/** Doc 53 §15: what a save has been taught by its beats and by the ranks it has held. */
describe('recipesTaughtBy', () => {
    const none: ReadonlySet<string> = new Set();

    it('teaches a fresh save nothing', () => {
        expect(recipesTaughtBy({ beats: none, rankTier: 1 })).toEqual([]);
    });

    it('teaches a story recipe on its own beat, and on no other', () => {
        expect(recipesTaughtBy({ beats: new Set(['act1.lugia']), rankTier: 1 })).toEqual(['statue_lugia']);
        expect(recipesTaughtBy({ beats: new Set(['act2.jirachi-day-6']), rankTier: 1 })).toEqual([]);
        expect(recipesTaughtBy({ beats: new Set(['act2.jirachi-day-7']), rankTier: 1 })).toEqual(['statue_jirachi']);
    });

    it('teaches every rank recipe up to the tier held, so a jump of several misses none', () => {
        expect(recipesTaughtBy({ beats: none, rankTier: 2 })).toEqual(['trophy_bronze']);
        const toDiamond = ['trophy_bronze', 'trophy_silver', 'trophy_gold', 'trophy_diamond'];
        expect(recipesTaughtBy({ beats: none, rankTier: 5 })).toEqual(toDiamond);
        expect(recipesTaughtBy({ beats: none, rankTier: 8 })).toEqual(toDiamond);
        expect(recipesTaughtBy({ beats: none, rankTier: 9 })).toEqual([...toDiamond, 'trophy_master']);
    });

    it('teaches a save that passed its beats and ranks long ago all ten at once', () => {
        const beats = new Set(['act1.guild-induction', 'square.pond', 'act1.lugia', 'act2.groudon', 'act2.jirachi-day-7']);
        expect(recipesTaughtBy({ beats, rankTier: 10 })).toHaveLength(10);
    });

    it('keeps a rank recipe through a Kecleon theft that costs the tier', () => {
        // `penalizeRp` records every held tier before it docks a point.
        const paid = { [rankTierPaidFlag(2)]: true, [rankTierPaidFlag(3)]: true };
        const afterTheft = highestTierReached(RANK_TIERS[1].rpNeeded, paid);
        expect(recipesTaughtBy({ beats: none, rankTier: afterTheft })).toEqual(['trophy_bronze', 'trophy_silver']);
    });
});
