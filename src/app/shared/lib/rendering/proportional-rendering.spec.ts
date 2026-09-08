import { describe, expect, it } from 'vitest';
import {
    boxesAgree,
    isProportional,
    parseCssPixels,
    ratioToWidth,
    relativeSpread,
} from './proportional-rendering';

describe('parseCssPixels', () => {
    it('parses a unitless custom-property value', () => {
        expect(parseCssPixels('1.5')).toBe(1.5);
    });

    it('parses a real px length', () => {
        expect(parseCssPixels('42px')).toBe(42);
    });

    it('trims surrounding whitespace', () => {
        expect(parseCssPixels(' 10px ')).toBe(10);
    });

    it('throws on a non-numeric value', () => {
        expect(() => parseCssPixels('auto')).toThrow();
        expect(() => parseCssPixels('')).toThrow();
    });
});

describe('ratioToWidth', () => {
    it('divides the value by the viewport width', () => {
        expect(ratioToWidth(960, 1920)).toBe(0.5);
    });
});

describe('relativeSpread', () => {
    it('is zero for identical ratios', () => {
        expect(relativeSpread([0.5, 0.5, 0.5])).toBe(0);
    });

    it('reports the (max-min)/mean spread', () => {
        // ratios 1, 1, 0.5: mean 0.8333, spread (1-0.5)/0.8333 = 0.6
        expect(relativeSpread([1, 1, 0.5])).toBeCloseTo(0.6, 5);
    });

    it('throws on an empty sample set', () => {
        expect(() => relativeSpread([])).toThrow();
    });
});

describe('isProportional', () => {
    const widths = [1280, 1920, 2560, 3840];

    it('accepts values that scale linearly with viewport width', () => {
        const values = widths.map(w => w * 0.5);
        expect(isProportional(values, widths, 0.001)).toBe(true);
    });

    it('rejects values that stop scaling past a fixed cap', () => {
        // This is not a synthetic example: it is the exact shape of
        // phaser-game.component.scss's `#game-container canvas` rule
        // (max-width: 1920px; max-height: 1080px) evaluated at these four
        // widths. Below the cap the canvas fills the container 1:1; at
        // 2560/3840 it is pinned to 1920. If that CSS is ever reinstated,
        // this is what the real probe will see.
        const cappedCanvasWidths = [1280, 1920, 1920, 1920];
        expect(isProportional(cappedCanvasWidths, widths, 0.02)).toBe(false);
    });

    it('throws when the sample arrays are mismatched in length', () => {
        expect(() => isProportional([1, 2], [1], 0.02)).toThrow();
    });
});

describe('boxesAgree', () => {
    it('accepts an exact match', () => {
        expect(boxesAgree({ width: 1920, height: 1080 }, { width: 1920, height: 1080 }, 2)).toBe(
            true,
        );
    });

    it('accepts a difference within tolerance', () => {
        expect(boxesAgree({ width: 1920, height: 1080 }, { width: 1921, height: 1079 }, 2)).toBe(
            true,
        );
    });

    it('rejects the gap the 1920x1080 canvas cap produces at 1440p', () => {
        // Canvas pinned at the cap; the HUD design box (.overlay-wrapper)
        // keeps scaling with the real container — see the isProportional
        // test above for why these are the real numbers, not placeholders.
        const canvas = { width: 1920, height: 1080 };
        const hudDesignBox = { width: 2560, height: 1440 };
        expect(boxesAgree(canvas, hudDesignBox, 2)).toBe(false);
    });
});
