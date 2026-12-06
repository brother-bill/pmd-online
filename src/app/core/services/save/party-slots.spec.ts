import { nextPartySlot } from './party-slots';

describe('nextPartySlot', () => {
    it('makes the first recruit the leader', () => {
        expect(nextPartySlot([])).toBe(0);
        expect(nextPartySlot([-1, -1])).toBe(0);
    });

    it('fills the single partner slot after the leader', () => {
        expect(nextPartySlot([0])).toBe(1);
    });

    it('sends recruits to storage when the party of 2 is full', () => {
        expect(nextPartySlot([0, 1])).toBe(-1);
        expect(nextPartySlot([0, 1, -1, -1])).toBe(-1);
    });

    it('backfills a vacated partner slot', () => {
        expect(nextPartySlot([0, -1])).toBe(1);
    });

    it('ignores legacy out-of-range slots when assigning', () => {
        // A pre-cap save can still hold a member at slot 2; the slot
        // assigner must not treat it as filling the partner slot.
        expect(nextPartySlot([0, 2])).toBe(1);
    });
});
