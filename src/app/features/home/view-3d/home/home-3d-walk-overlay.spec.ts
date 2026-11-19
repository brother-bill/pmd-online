import { describe, expect, it } from 'vitest';

import { ScreenShade, sameEmoteChips } from './home-3d-walk-overlay';

describe('the 3D walk overlay (gaps 5 and 7 of the 2026-11-18 parity audit)', () => {
    it("lays the camera's fade over the canvas, writing only what changed", () => {
        const element = document.createElement('div');
        const shade = new ScreenShade();
        shade.apply(element, { alpha: 0.456, color: 'rgb(0, 0, 0)' });
        expect(element.style.opacity).toBe('0.46');
        expect(element.style.background).toContain('rgb(0, 0, 0)');
        element.style.opacity = '0.3';
        shade.apply(element, { alpha: 0.459, color: 'rgb(0, 0, 0)' });
        expect(element.style.opacity).toBe('0.3');
        shade.apply(element, { alpha: 1, color: 'rgb(255, 255, 255)' });
        expect(element.style.opacity).toBe('1');
        expect(element.style.background).toContain('rgb(255, 255, 255)');
    });

    it('clears the shade when the frame carries none', () => {
        const element = document.createElement('div');
        const shade = new ScreenShade();
        shade.apply(element, { alpha: 1, color: 'rgb(0, 0, 0)' });
        shade.apply(element, undefined);
        expect(element.style.opacity).toBe('0');
    });

    it('compares emote chips by glyph, colour and whole-px spot', () => {
        const chip = { glyph: '!', color: '#fff23c', x: 10, y: 20 };
        expect(sameEmoteChips([chip], [{ ...chip }])).toBe(true);
        expect(sameEmoteChips([chip], [{ ...chip, x: 11 }])).toBe(false);
        expect(sameEmoteChips([chip], [{ ...chip, glyph: '?' }])).toBe(false);
        expect(sameEmoteChips([chip], [])).toBe(false);
    });
});
