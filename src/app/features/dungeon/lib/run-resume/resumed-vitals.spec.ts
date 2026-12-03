import { describe, expect, it } from 'vitest';

import { applyResumedVitals } from './resumed-vitals';

/**
 * A resumed run lays the quicksaved vitals over the fresh spawn. A run
 * another team rescued comes back rested (player reports, 2026-12-03: the
 * rescued leader stood up at 1 HP beside the enemy that had downed it).
 */
describe('applyResumedVitals', () => {
    it('a rescued run resumes at full HP, its PP left to the fresh floor init (full)', () => {
        const stats = { hp: 31, maxHp: 31 };
        // The SOS snapshot: taken as the team collapsed, moves run dry
        const pp = applyResumedVitals(stats, { hp: 0, pp: [0, 0, 1] }, true);
        expect(stats.hp).toBe(stats.maxHp);
        expect(pp).toBeNull();
    });

    it('a rescued ally that was hurt comes back at full HP too', () => {
        const stats = { hp: 44, maxHp: 44 };
        expect(applyResumedVitals(stats, { hp: 3, pp: [2] }, true)).toBeNull();
        expect(stats.hp).toBe(44);
    });

    it('a rescued member whose max grew since the snapshot is filled to the NEW max', () => {
        const stats = { hp: 50, maxHp: 50 };
        applyResumedVitals(stats, { hp: 0, pp: [] }, true);
        expect(stats.hp).toBe(50);
    });

    it('a plain parked run keeps its saved HP and PP, as before', () => {
        const stats = { hp: 31, maxHp: 31 };
        expect(applyResumedVitals(stats, { hp: 12, pp: [4, 5] }, false)).toEqual([4, 5]);
        expect(stats.hp).toBe(12);
    });

    it('a plain parked run never stands up below 1 HP or above its max', () => {
        const low = { hp: 31, maxHp: 31 };
        applyResumedVitals(low, { hp: 0, pp: [] }, false);
        expect(low.hp).toBe(1);
        const high = { hp: 31, maxHp: 31 };
        applyResumedVitals(high, { hp: 99, pp: [] }, false);
        expect(high.hp).toBe(31);
    });
});
