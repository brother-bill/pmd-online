import { PPTracker } from './pp-tracker';

describe('PPTracker — Multitalent max-PP bonus', () => {
    it('initEntity raises every slot max PP by the bonus and tops current PP off', () => {
        const base = new PPTracker();
        base.initEntity('a', ['Tackle']);
        const boosted = new PPTracker();
        boosted.initEntity('b', ['Tackle'], 5);

        const baseSlot = base.getMoveSlotsForEntity('a')![0];
        const boostedSlot = boosted.getMoveSlotsForEntity('b')![0];

        expect(boostedSlot.maxPp).toBe(baseSlot.maxPp + 5);
        expect(boostedSlot.currentPp).toBe(baseSlot.currentPp + 5);
        // No bonus (default 0) leaves the tracker at the move's own PP.
        expect(baseSlot.maxPp).toBeGreaterThan(0);
    });
});
