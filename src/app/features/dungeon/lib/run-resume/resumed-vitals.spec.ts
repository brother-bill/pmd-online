import { describe, expect, it } from 'vitest';

import { applyResumedVitals, resumedFloorClock, thawedByAllClear, vitalsStillWaiting } from './resumed-vitals';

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

describe('thawedByAllClear', () => {
    it('an active run that still carries its SOS code was thawed by an all-clear', () => {
        expect(thawedByAllClear({ status: 'active', rescueCode: 'H7K2MH7K2MH7K2MH7K2M' })).toBe(true);
    });

    it('a run still waiting on its SOS is not (the board path decides that one)', () => {
        expect(thawedByAllClear({ status: 'awaiting-rescue', rescueCode: 'H7K2MH7K2MH7K2MH7K2M' })).toBe(false);
    });

    it('a plain parked run, which a quicksave writes without a code, is not', () => {
        expect(thawedByAllClear({ status: 'active' })).toBe(false);
        expect(thawedByAllClear({ status: 'active', rescueCode: null })).toBe(false);
    });
});

describe('resumedFloorClock', () => {
    it('a parked run keeps the turns it spent on the floor', () => {
        expect(resumedFloorClock(640, false)).toBe(640);
    });

    it('a rescued run starts the floor clock again, so the wind that felled it cannot blow it out at once', () => {
        expect(resumedFloorClock(1000, true)).toBeUndefined();
    });
});

/** The resumed floor is saved before the vitals go on the bodies (player report 2026-12-29). */
describe('vitalsStillWaiting', () => {
    const party = [
        { rosterId: 'lead', hp: 12, maxHp: 31, pp: [4, 0], guards: { lumGuard: 9 }, charge: { move: 'Fly', aim: 'up' as const } },
        { rosterId: 'mate', hp: 0, maxHp: 20, pp: [] },
    ];

    it('gives the row\'s HP, PP, berry guards and charge back to be saved again', () => {
        expect(vitalsStillWaiting({ party, rescued: false }, 'lead'))
            .toEqual({ hp: 12, maxHp: 31, pp: [4, 0], guards: { lumGuard: 9 }, charge: { move: 'Fly', aim: 'up' } });
    });

    it('stands a member saved at 0 HP up at 1, as the resume does', () => {
        expect(vitalsStillWaiting({ party, rescued: false }, 'mate')).toEqual({ hp: 1, maxHp: 20, pp: [] });
    });

    it('is null when the body is right: nothing waits, a rescued run, a member the row does not name', () => {
        expect(vitalsStillWaiting(null, 'lead')).toBeNull();
        expect(vitalsStillWaiting({ party, rescued: true }, 'lead')).toBeNull();
        expect(vitalsStillWaiting({ party, rescued: false }, 'new')).toBeNull();
    });
});
