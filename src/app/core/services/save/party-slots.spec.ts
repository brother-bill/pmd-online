import { nextPartySlot } from './party-slots';

describe('nextPartySlot', () => {
    it('makes the first recruit the leader', () => {
        expect(nextPartySlot([])).toBe(0);
        expect(nextPartySlot([-1, -1])).toBe(0);
    });

    it('fills the two party slots after the leader', () => {
        expect(nextPartySlot([0])).toBe(1);
        expect(nextPartySlot([0, 1])).toBe(2);
    });

    it('sends recruits to storage when the party of 3 is full', () => {
        expect(nextPartySlot([0, 1, 2])).toBe(-1);
        expect(nextPartySlot([0, 1, 2, -1, -1])).toBe(-1);
    });

    it('backfills a vacated party slot', () => {
        expect(nextPartySlot([0, 2])).toBe(1);
    });
});
