import { describe, expect, it } from 'vitest';

import { tagShare } from './pack-room-tags';

/** The lettering's CSS px a share of a view comes to. */
const letters = (height: number, magnification: number) => tagShare(height, magnification) * height * 0.62;

describe('a price tag on screen', () => {
    it('reads the same however tall the view is, and never under 14 px', () => {
        expect(letters(950, 2)).toBeCloseTo(26);
        expect(letters(1300, 2)).toBeCloseTo(26);
        expect(letters(346, 1)).toBeCloseTo(14);
    });

    it('grows with the player\'s size, but takes no more than an eighth of a small view', () => {
        expect(letters(950, 3)).toBeGreaterThan(letters(950, 2));
        expect(tagShare(200, 4)).toBeLessThanOrEqual(0.125);
    });
});
