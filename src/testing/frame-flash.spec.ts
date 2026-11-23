import { describe, expect, it } from 'vitest';
import { FLASH_LIMITS, brightShare, flashAfterDark, type FrameSample, type RgbaPicture } from '../../e2e/helpers/frame-flash-core';

/**
 * The e2e frame recorder's judgment (`e2e/helpers/frame-flash-core.ts`),
 * without a browser: automated agent jobs cannot run Playwright, so the rule
 * `camp-3d-default.spec.ts`'s road-home test asserts with is pinned here.
 */

/** A `width` x `height` picture, every pixel `rgb`, with `lit` painted over the cells it names. */
function picture(width: number, height: number, rgb: readonly [number, number, number], lit: readonly [number, number][] = []): RgbaPicture {
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) rgba.set([...rgb, 255], i * 4);
    for (const [x, y] of lit) rgba.set([255, 255, 255, 255], (y * width + x) * 4);
    return { width, height, rgba };
}

const WHOLE = { x0: 0, y0: 0, x1: 1, y1: 1 };

/** Samples one frame apart, from their bright shares. */
function run(...shares: number[]): FrameSample[] {
    return shares.map((bright, i) => ({ at: i * 16, bright }));
}

describe('the e2e frame-flash judgment', () => {
    it('counts the share of lit pixels in the box, by luminance', () => {
        expect(brightShare(picture(10, 10, [0, 0, 0]), WHOLE)).toBe(0);
        expect(brightShare(picture(10, 10, [240, 250, 255]), WHOLE)).toBe(1);
        // Pure blue is dark to the eye (luminance 18), pure green is not (182).
        expect(brightShare(picture(10, 10, [0, 0, 255]), WHOLE)).toBe(0);
        expect(brightShare(picture(10, 10, [0, 255, 0]), WHOLE)).toBe(1);
        // Exactly at the floor is lit.
        expect(brightShare(picture(1, 1, [FLASH_LIMITS.lumaFloor, FLASH_LIMITS.lumaFloor, FLASH_LIMITS.lumaFloor]), WHOLE)).toBe(1);
    });

    it('reads only the box: a lit title in the middle of a black card is not a picture', () => {
        const card = picture(10, 10, [0, 0, 0], [[4, 4], [5, 4], [4, 5], [5, 5]]);
        expect(brightShare(card, WHOLE)).toBeCloseTo(0.04, 9);
        expect(brightShare(card, { x0: 0, y0: 0, x1: 0.3, y1: 1 })).toBe(0);
        expect(brightShare(card, { x0: 0.4, y0: 0.4, x1: 0.6, y1: 0.6 })).toBe(1);
        // A box off the picture is empty, and empty is 0.
        expect(brightShare(card, { x0: 1, y0: 1, x1: 2, y1: 2 })).toBe(0);
    });

    it('a fade that goes black and stays black has no flash', () => {
        expect(flashAfterDark(run(0.9, 0.7, 0.3, 0.05, 0.01, 0, 0, 0.01))).toEqual({ firstDark: 4, flash: null });
    });

    it('finds the camp shown again after the black (owner playtest 2026-11-21)', () => {
        expect(flashAfterDark(run(0.9, 0.4, 0.01, 0, 0.95, 0, 0))).toEqual({ firstDark: 2, flash: 4 });
    });

    it('a run that never goes black is not judged a flash, and says it never went black', () => {
        expect(flashAfterDark(run(0.9, 0.9, 0.5, 0.9))).toEqual({ firstDark: null, flash: null });
        expect(flashAfterDark([])).toEqual({ firstDark: null, flash: null });
    });

    it('a dim frame after the black, a chip or a glyph, is not a picture', () => {
        expect(flashAfterDark(run(0.9, 0, 0.1, 0.2, 0))).toEqual({ firstDark: 1, flash: null });
    });
});
