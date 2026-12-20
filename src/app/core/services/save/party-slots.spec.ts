import { MAX_PARTY_SLOT, nextPartySlot } from './party-slots';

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
