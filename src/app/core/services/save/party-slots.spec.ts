import { MAX_PARTY_SLOT, nextPartySlot } from './party-slots';

describe('nextPartySlot', () => {
    it('fields a team of four, as Explorers of Sky does (owner 2026-12-06)', () => {
        expect(MAX_PARTY_SLOT + 1).toBe(4);
    });

    it('makes the first recruit the leader', () => {
        expect(nextPartySlot([])).toBe(0);
        expect(nextPartySlot([-1, -1])).toBe(0);
    });

    it('fills the party slots after the leader, in order', () => {
        expect(nextPartySlot([0])).toBe(1);
        expect(nextPartySlot([0, 1])).toBe(2);
        expect(nextPartySlot([0, 1, 2])).toBe(3);
    });

    it('sends recruits to storage when the party of 4 is full', () => {
        expect(nextPartySlot([0, 1, 2, 3])).toBe(-1);
        expect(nextPartySlot([0, 1, 2, 3, -1, -1])).toBe(-1);
    });

    it('backfills a vacated party slot', () => {
        expect(nextPartySlot([0, -1])).toBe(1);
        expect(nextPartySlot([0, 1, 3])).toBe(2);
    });

    it('ignores out-of-range slots when assigning', () => {
        // A save edited by hand can hold a member past the last slot; the
        // assigner must not treat it as filling a real one.
        expect(nextPartySlot([0, 4])).toBe(1);
    });
});
