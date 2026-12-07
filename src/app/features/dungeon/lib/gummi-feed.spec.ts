import { describe, expect, it } from 'vitest';
import { MAX_IQ } from '../../../shared/lib/pokemon-data';
import { gummisWorthEating, iqSkillsLearned, planGummiFeed } from './gummi-feed';

/** Gummis by the handful (owner, 2026-12-06): the count, the IQ after, the skills. */
describe('gummi feed rules', () => {
    it('eats what was asked while it still raises IQ', () => {
        expect(planGummiFeed(40, 5, 12)).toEqual({ eaten: 12, iqBefore: 40, iqAfter: 100 });
    });

    it('stops at the cap instead of spending copies that change nothing', () => {
        expect(gummisWorthEating(990, 5)).toBe(2);
        expect(planGummiFeed(990, 5, 50)).toEqual({ eaten: 2, iqBefore: 990, iqAfter: MAX_IQ });
    });

    it('still lets one Gummi be eaten at the cap, as a dungeon does', () => {
        expect(gummisWorthEating(MAX_IQ, 5)).toBe(1);
        expect(planGummiFeed(MAX_IQ, 5, 10)).toEqual({ eaten: 1, iqBefore: MAX_IQ, iqAfter: MAX_IQ });
    });

    it('feeds nothing for a Gummi that gives nothing, or a count below one', () => {
        expect(gummisWorthEating(40, 0)).toBe(0);
        expect(planGummiFeed(40, 0, 10).eaten).toBe(0);
        expect(planGummiFeed(40, 5, 0).eaten).toBe(0);
    });

    it('names the IQ skills a feed crosses, in the table order (Bulbasaur, group F)', () => {
        const bulbasaur = { dexNo: 1, species: 'Bulbasaur' };
        expect(iqSkillsLearned(bulbasaur, 40, 100)).toEqual(['PP Saver', 'Self-Curer']);
        // Nontraitor (40) was already had at 40.
        expect(iqSkillsLearned(bulbasaur, 40, 54)).toEqual([]);
        expect(iqSkillsLearned(bulbasaur, 100, 100)).toEqual([]);
    });
});
