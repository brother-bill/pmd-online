import { describe, expect, it } from 'vitest';

import { festivalDue, shouldPushFestival } from './festival-push';
import type { FestivalPushInput } from './festival-push';

const TODAY = '2026-12-06';
const YESTERDAY = '2026-12-05';

/** Day 4 due, the first entry of the day, walked in from town, no other beat. */
const base: FestivalPushInput = {
    week: { next: 4, waiting: null },
    today: TODAY,
    lastPushedDay: null,
    fromDungeon: false,
    pushedThisVisit: false,
    otherBeat: false,
};

const push = (overrides: Partial<FestivalPushInput> = {}) => shouldPushFestival({ ...base, ...overrides });

describe('festivalDue', () => {
    it('is day 4 with nothing to wait for', () => {
        expect(festivalDue({ next: 4, waiting: null })).toBe(true);
        expect(festivalDue({ next: 4, waiting: 'tomorrow' })).toBe(false);
        expect(festivalDue({ next: 3, waiting: null })).toBe(false);
        expect(festivalDue({ next: 5, waiting: null })).toBe(false);
        expect(festivalDue({ next: null, waiting: null })).toBe(false);
        expect(festivalDue(null)).toBe(false);
    });
});

describe('shouldPushFestival', () => {
    it('pushes on the first square entry of a game day on which day 4 is due', () => {
        expect(push()).toBe(true);
        expect(push({ lastPushedDay: YESTERDAY })).toBe(true);
    });

    it('does not push again on a later entry the same day that did not come from a dungeon', () => {
        expect(push({ lastPushedDay: TODAY })).toBe(false);
    });

    it('pushes again on an entry after a dungeon run while day 4 stays due', () => {
        expect(push({ lastPushedDay: TODAY, fromDungeon: true })).toBe(true);
    });

    it('never pushes twice in one square visit', () => {
        expect(push({ pushedThisVisit: true })).toBe(false);
        expect(push({ pushedThisVisit: true, fromDungeon: true, lastPushedDay: TODAY })).toBe(false);
    });

    it('does not push when day 4 is not due', () => {
        // Day 3 played today: day 4 is tomorrow's.
        expect(push({ week: { next: 4, waiting: 'tomorrow' } })).toBe(false);
        // Earlier in the Week, and no Act 2 at all.
        expect(push({ week: { next: 2, waiting: null } })).toBe(false);
        expect(push({ week: null, fromDungeon: true })).toBe(false);
    });

    it('does not push once day 4 has played', () => {
        expect(push({ week: { next: 5, waiting: null } })).toBe(false);
        expect(push({ week: { next: 5, waiting: 'tomorrow' }, fromDungeon: true })).toBe(false);
        expect(push({ week: { next: null, waiting: null } })).toBe(false);
    });

    it('does not push on an entry another story beat already had', () => {
        expect(push({ otherBeat: true })).toBe(false);
        expect(push({ otherBeat: true, fromDungeon: true })).toBe(false);
    });
});
