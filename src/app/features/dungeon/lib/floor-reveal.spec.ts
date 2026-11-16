import { describe, expect, it } from 'vitest';
import { floorCountKnown, revealedFloorTotal, revealedStoryDepth, revealsFloorCount } from './floor-reveal';

/** The one floor-reveal rule (owner, playtest 2026-11-03): no depth until the first clear. */
describe('floor reveal', () => {
    it('a dungeon\'s depth is known only once the local save has cleared it', () => {
        const reads = { isCleared: (id: string) => id === 'tiny-woods' };
        expect(floorCountKnown('tiny-woods', reads)).toBe(true);
        expect(floorCountKnown('thunderwave-cave', reads)).toBe(false);
        expect(revealsFloorCount(true)).toBe(true);
        expect(revealsFloorCount(false)).toBe(false);
    });

    it('the HUD total: hidden before the clear, shown after, always in the tutorial, null stays null', () => {
        expect(revealedFloorTotal(5, { cleared: false, tutorial: false })).toBeNull();
        expect(revealedFloorTotal(5, { cleared: true, tutorial: false })).toBe(5);
        expect(revealedFloorTotal(2, { cleared: false, tutorial: true })).toBe(2);
        expect(revealedFloorTotal(null, { cleared: true, tutorial: false })).toBeNull();
    });

    it('a story descent always shows its own length; the full depth waits for the first clear (doc 69 D16)', () => {
        expect(revealedStoryDepth(20, 57, false)).toEqual({ story: 20, total: null });
        expect(revealedStoryDepth(20, 57, true)).toEqual({ story: 20, total: 57 });
    });
});
