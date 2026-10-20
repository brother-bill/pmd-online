import { portraitVariantsFor } from './pmd-portrait';
import { PORTRAIT_FORMS } from './portrait-forms.generated';

/**
 * Which portrait variants a species asks for (owner report 2026-10-20: a
 * Squawkabilly-Blue from Minecraft showed Bulbasaur, SpriteCollab's
 * placeholder, because the lookup went through the SPRITE id).
 */
describe('portraitVariantsFor', () => {
    it('finds the portrait by dex number, though 931 has no overworld sprites', () => {
        expect(portraitVariantsFor('Squawkabilly')).toEqual({ dexId: '0931', variants: ['0000'] });
    });

    it("asks for the forme's SpriteCollab form first, then the base form", () => {
        expect(portraitVariantsFor('Squawkabilly-Blue')).toEqual({
            dexId: '0931',
            variants: ['0001', '0000'],
        });
        expect(portraitVariantsFor('Squawkabilly-Yellow')?.variants[0]).toBe('0002');
        expect(portraitVariantsFor('Squawkabilly-White')?.variants[0]).toBe('0003');
    });

    it("asks a shiny for each form's recolour before its plain coat", () => {
        expect(portraitVariantsFor('Squawkabilly-Blue', { shiny: true })?.variants).toEqual([
            '0001/0001',
            '0001',
            '0000/0001',
            '0000',
        ]);
        expect(portraitVariantsFor('Pikachu', { shiny: true })?.variants).toEqual(['0000/0001', '0000']);
    });

    it("draws a female forme with the base form's female variant", () => {
        expect(portraitVariantsFor('Meowstic-F')?.variants).toEqual(['0000/0000/0002', '0000']);
        expect(portraitVariantsFor('Indeedee-F', { shiny: true })?.variants).toEqual([
            '0000/0001/0002',
            '0000/0000/0002',
            '0000/0001',
            '0000',
        ]);
    });

    it('draws a forme SpriteCollab has no form for as its species', () => {
        // Totem Gumshoos is drawn as Gumshoos: no form of its own.
        expect(portraitVariantsFor('Gumshoos-Totem')).toEqual({ dexId: '0735', variants: ['0000'] });
    });

    it('is null for a species the dex does not know', () => {
        expect(portraitVariantsFor('Missingno')).toBeNull();
        expect(portraitVariantsFor('Squawkabilly-Purple')).toBeNull();
    });
});

/**
 * Spot checks of the generated table against SpriteCollab's own form names
 * (tracker.json @ the CDN's commit). A regeneration that loses one of these
 * matched a forme by the wrong rule.
 */
describe('PORTRAIT_FORMS', () => {
    it.each([
        [931, 'Blue', '0001'],
        [6, 'Mega-X', '0001'],
        [6, 'Mega-Y', '0002'],
        [6, 'Gmax', '0003'],
        [52, 'Galar', '0002'],
        [25, 'Original', '0008'],
        [20, 'Alola-Totem', '0001'],
        [550, 'Blue-Striped', '0001'],
        [678, 'F', '0000/0000/0002'],
        [741, "Pa'u", '0002'],
    ])('dex %i %s is form %s', (dex, forme, form) => {
        expect(PORTRAIT_FORMS[dex]?.[forme]).toBe(form);
    });

    it('lists no forme as the base form', () => {
        const values = Object.values(PORTRAIT_FORMS).flatMap(formes => Object.values(formes));
        expect(values).not.toContain('0000');
        expect(values.every(value => /^\d{4}(\/\d{4}\/\d{4})?$/.test(value))).toBe(true);
    });
});
