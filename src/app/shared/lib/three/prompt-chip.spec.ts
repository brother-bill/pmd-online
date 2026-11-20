import { describe, expect, it } from 'vitest';
import { labelFootY, promptChipFootY } from './prompt-chip';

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

describe('labelFootY', () => {
    const head = { x: 300, y: 340 };

    it('raises a label close to the walker across the screen over its head', () => {
        expect(labelFootY({ x: 330, y: 400 }, head, 60)).toBe(336);
    });

    it('leaves a label beside the walker, past the clearance, where it hangs', () => {
        expect(labelFootY({ x: 400, y: 400 }, head, 60)).toBe(400);
    });

    it('keeps a close label that is already over the head, or one with no head to clear', () => {
        expect(labelFootY({ x: 300, y: 200 }, head, 60)).toBe(200);
        expect(labelFootY({ x: 300, y: 400 }, null, 60)).toBe(400);
        expect(labelFootY({ x: 300, y: 400 }, { x: Number.NaN, y: 340 }, 60)).toBe(400);
    });
});
