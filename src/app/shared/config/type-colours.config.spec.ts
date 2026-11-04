import { filterableTypes } from '../lib/roster/species-filter';
import { TYPE_GLYPHS } from '../components/type-icon/type-icon.component';
import { DHUD_PANEL_BG } from './ui-colours.config';
import { contrastRatio, TYPE_COLOURS, typeChipColours, typeTint } from './type-colours.config';

describe('type chip colours', () => {
    it('colours every type a species can have', () => {
        for (const type of filterableTypes()) expect(TYPE_COLOURS[type], type).toBeDefined();
    });

    it('letters every chip at WCAG AA contrast (4.5:1)', () => {
        for (const type of [...Object.keys(TYPE_COLOURS), '???']) {
            const { fill, ink } = typeChipColours(type);
            expect(contrastRatio(fill, ink), type).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('measures contrast as WCAG does', () => {
        expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
        expect(contrastRatio('#777777', '#777777')).toBe(1);
    });

    it('tints a move card for every type, legible at rest, hovered and pressed', () => {
        // The card's lettering: white names, --dhud-text-dim (#c6d0e8) words
        for (const type of [...Object.keys(TYPE_COLOURS), '???']) {
            const tint = typeTint(type, DHUD_PANEL_BG);
            for (const bg of [tint.top, tint.body, tint.hover]) {
                expect(contrastRatio('#ffffff', bg), type).toBeGreaterThanOrEqual(4.5);
                expect(contrastRatio('#c6d0e8', bg), type).toBeGreaterThanOrEqual(4.5);
            }
            // The left accent is a non-text edge (1.4.11)
            expect(contrastRatio(tint.accent, tint.body), type).toBeGreaterThanOrEqual(3);
        }
    });

    it('draws a glyph for every type', () => {
        for (const type of Object.keys(TYPE_COLOURS)) expect(TYPE_GLYPHS[type], type).toBeDefined();
    });
});
