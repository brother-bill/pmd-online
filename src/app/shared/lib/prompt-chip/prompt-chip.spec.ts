import { describe, expect, it } from 'vitest';
import { promptChipFootY } from './prompt-chip';

describe('promptChipFootY', () => {
    it('lifts a chip anchored at the walker\'s feet above its head', () => {
        // Feet at 400, head at 340: the chip's foot sits 4 px over the head.
        expect(promptChipFootY(400, 340)).toBe(336);
    });

    it('keeps a point that is already above the head', () => {
        expect(promptChipFootY(200, 340)).toBe(200);
    });

    it('leaves the point alone with no head to clear', () => {
        expect(promptChipFootY(400, null)).toBe(400);
        expect(promptChipFootY(400, Number.NaN)).toBe(400);
    });
});
