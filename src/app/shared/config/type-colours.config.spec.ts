import { filterableTypes } from '../lib/roster/species-filter';
import { contrastRatio, TYPE_COLOURS, typeChipColours } from './type-colours.config';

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
});
