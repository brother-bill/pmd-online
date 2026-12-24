import { MAX_PARTY_SLOT, nextPartySlot, partySlotRepairs } from './party-slots';

describe('nextPartySlot', () => {
    it('fields a team of three offline: the leader and two more (owner 2026-12-19)', () => {
        expect(MAX_PARTY_SLOT + 1).toBe(3);
    });

    it('makes the first recruit the leader', () => {
        expect(nextPartySlot([])).toBe(0);
        expect(nextPartySlot([-1, -1])).toBe(0);
    });

    it('fills the party slots after the leader, in order', () => {
        expect(nextPartySlot([0])).toBe(1);
        expect(nextPartySlot([0, 1])).toBe(2);
    });

    it('sends recruits to storage when the party of 3 is full', () => {
        expect(nextPartySlot([0, 1, 2])).toBe(-1);
        expect(nextPartySlot([0, 1, 2, -1, -1])).toBe(-1);
    });

    it('backfills a vacated party slot', () => {
        expect(nextPartySlot([0, -1])).toBe(1);
        expect(nextPartySlot([0, 2])).toBe(1);
        expect(nextPartySlot([0, 1, -1])).toBe(2);
    });

    it('ignores out-of-range slots when assigning', () => {
        // A save from the leader + 3 days (2026-12-06) can still hold a member
        // at slot 3; the assigner must not treat it as filling a real slot.
        expect(nextPartySlot([0, 3])).toBe(1);
        expect(nextPartySlot([0, 1, 3])).toBe(2);
    });
});

describe('partySlotRepairs', () => {
    const team = (...slots: [string, number][]) => slots.map(([id, partySlot]) => ({ id, partySlot }));

    it('changes nothing on a roster in order', () => {
        expect(partySlotRepairs(team(['a', 0], ['b', 1], ['c', -1]), 'c', ['b'])).toEqual([]);
        expect(partySlotRepairs([], null, [])).toEqual([]);
    });

    it('keeps the one that just arrived in a slot two hold, and stores the other', () => {
        expect(partySlotRepairs(team(['a', 0], ['b', 1], ['c', 1]), 'a', ['c'])).toEqual([{ id: 'b', partySlot: -1 }]);
        expect(partySlotRepairs(team(['hero', 0], ['b', 0]), 'hero', ['b'])).toEqual([{ id: 'hero', partySlot: -1 }]);
    });

    it('fills an empty lead with the hero, else the first of the party, else anybody', () => {
        expect(partySlotRepairs(team(['a', 2], ['b', 1], ['hero', -1]), 'hero', [])).toEqual([{ id: 'hero', partySlot: 0 }]);
        expect(partySlotRepairs(team(['a', 2], ['b', 1]), null, [])).toEqual([{ id: 'b', partySlot: 0 }]);
        expect(partySlotRepairs(team(['a', -1]), 'gone', [])).toEqual([{ id: 'a', partySlot: 0 }]);
    });
});
