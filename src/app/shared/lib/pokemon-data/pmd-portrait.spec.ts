import { arrivedFormVariant, portraitVariantsFor } from './pmd-portrait';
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
        // Cosmetic formes (since 2026-11-05), which a Minecraft arrival can be.
        [201, 'B', '0001'],
        [201, 'F', '0005'],
        [201, 'Exclamation', '0026'],
        [669, 'Blue', '0003'],
        [670, 'Eternal', '0005'],
        [676, 'La Reine', '0007'],
        [586, 'Winter', '0003'],
    ])('dex %i %s is form %s', (dex, forme, form) => {
        expect(PORTRAIT_FORMS[dex]?.[forme]).toBe(form);
    });

    it('lists no forme as the base form', () => {
        const values = Object.values(PORTRAIT_FORMS).flatMap(formes => Object.values(formes));
        expect(values).not.toContain('0000');
        expect(values.every(value => /^\d{4}(\/\d{4}\/\d{4})?$/.test(value))).toBe(true);
    });
});

/**
 * The form a Minecraft arrival is drawn with (`arrivedAs`, pmd-contracts'
 * travel `originalForm`): PMD shows it as its species, and its art is the
 * SpriteCollab form it came as where there is one.
 */
describe('arrivedFormVariant', () => {
    const as = (name: string) => ({ name });

    it.each([
        ['Unown', 'Unown-B', '0001'],
        ['Unown', 'Unown-Z', '0025'],
        // Cobblemon's "!" and "?" are SpriteCollab's Exclamation and Question.
        ['Unown', 'Unown-!', '0026'],
        ['Unown', 'Unown-?', '0027'],
        // A letter, not the female variant Meowstic-F's "F" means.
        ['Unown', 'Unown-F', '0005'],
        ['Flabébé', 'Flabébé-Blue', '0003'],
        // @pkmn's own spelling, with combining accents.
        ['Flabe\u0301be\u0301', 'Flabe\u0301be\u0301-Yellow', '0001'],
        ['Florges', 'Florges-White', '0004'],
        ['Furfrou', 'Furfrou-La-Reine', '0007'],
        ['Sawsbuck', 'Sawsbuck-Autumn', '0002'],
        ['Alcremie', 'Alcremie-Salted-Cream', '0035'],
    ])('draws %s that arrived as %s with form %s', (species, arrived, form) => {
        expect(arrivedFormVariant(species, as(arrived))).toBe(form);
    });

    it('is null when nothing is set', () => {
        expect(arrivedFormVariant('Unown', null)).toBeNull();
        expect(arrivedFormVariant('Unown', undefined)).toBeNull();
    });

    it("never draws another species' form: a Flabébé-Blue that evolved is drawn as Floette", () => {
        expect(arrivedFormVariant('Floette', as('Flabébé-Blue'))).toBeNull();
        expect(arrivedFormVariant('Unown', as('Pikachu-Alola-Bias'))).toBeNull();
        // A prefix of a longer name is not the species: Mr. Mime is not Mr. Rime.
        expect(arrivedFormVariant('Mr. Mime', as('Mr. Rime-Galar'))).toBeNull();
    });

    it('draws a form SpriteCollab lacks as the species, never a lookalike form', () => {
        // Regional bias is not the Alola-cap Pikachu (form 0013).
        expect(arrivedFormVariant('Pikachu', as('Pikachu-Alola-Bias'))).toBeNull();
        expect(arrivedFormVariant('Mime Jr.', as('Mime Jr.-Galar-Bias'))).toBeNull();
        // SpriteCollab draws nine Furfrou trims; Cinnamon is not one.
        expect(arrivedFormVariant('Furfrou', as('Furfrou-Cinnamon'))).toBeNull();
    });

    it('draws a battle state as its species: PMD plays it as one, and shows battle states only in battle', () => {
        expect(arrivedFormVariant('Venusaur', as('Venusaur-Mega'))).toBeNull();
        expect(arrivedFormVariant('Venusaur', as('Venusaur-Gmax'))).toBeNull();
        expect(arrivedFormVariant('Charizard', as('Charizard-Mega-X'))).toBeNull();
        expect(arrivedFormVariant('Castform', as('Castform-Rainy'))).toBeNull();
        expect(arrivedFormVariant('Darmanitan-Galar', as('Darmanitan-Galar-Zen'))).toBeNull();
        expect(arrivedFormVariant('Toxtricity-Low-Key', as('Toxtricity-Low-Key-Gmax'))).toBeNull();
    });

    it('is null for a species the dex does not know', () => {
        expect(arrivedFormVariant('Missingno', as('Missingno-B'))).toBeNull();
    });
});

describe('portraitVariantsFor with arrivedAs', () => {
    it('asks for the arrived form first, then the base form, in its own dex directory', () => {
        expect(portraitVariantsFor('Unown', { arrivedAs: { name: 'Unown-B' } })).toEqual({
            dexId: '0201',
            variants: ['0001', '0000'],
        });
    });

    it("asks a shiny for the form's recolour, then the form, then the base coat's", () => {
        expect(portraitVariantsFor('Unown', { shiny: true, arrivedAs: { name: 'Unown-!' } })?.variants).toEqual([
            '0026/0001',
            '0026',
            '0000/0001',
            '0000',
        ]);
    });

    it("is the species' own variants when the arrived form has no art or is another species'", () => {
        expect(portraitVariantsFor('Pikachu', { arrivedAs: { name: 'Pikachu-Alola-Bias' } })).toEqual({
            dexId: '0025',
            variants: ['0000'],
        });
        expect(portraitVariantsFor('Floette', { arrivedAs: { name: 'Flabébé-Blue' } })).toEqual({
            dexId: '0670',
            variants: ['0000'],
        });
    });
});
