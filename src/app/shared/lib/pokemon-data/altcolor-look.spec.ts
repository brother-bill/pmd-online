import { describe, expect, it } from 'vitest';
import { altcolorLooksOf, lookChoices, lookForm, nextLook } from './altcolor-look';

/**
 * A Pokémon's look (player request 2026-12-15): alt n of its species'
 * SpriteCollab alternate colors, in the coat it has.
 */
describe('altcolorLooksOf', () => {
    it('reads the base forme by dex number', () => {
        expect(altcolorLooksOf('Bulbasaur').map(look => look.form)).toEqual(['0001']);
        expect(altcolorLooksOf('Charizard').map(look => look.form)).toEqual(['0004']);
    });

    it('has none for a species without alts, another forme, or a name nobody knows', () => {
        expect(altcolorLooksOf('Venusaur')).toEqual([]);
        // Raichu's alt is the base form's; Alolan Raichu is drawn as its own form.
        expect(altcolorLooksOf('Raichu')).toHaveLength(1);
        expect(altcolorLooksOf('Raichu-Alola')).toEqual([]);
        expect(altcolorLooksOf('Missingno')).toEqual([]);
        expect(altcolorLooksOf('')).toEqual([]);
        expect(altcolorLooksOf(undefined as unknown as string)).toEqual([]);
    });
});

describe('lookChoices', () => {
    it('offers alt 1 to a species with one, in either coat it carries', () => {
        expect(lookChoices({ species: 'Bulbasaur' })).toEqual([1]);
        expect(lookChoices({ species: 'Bulbasaur', shiny: true })).toEqual([1]);
    });

    it('offers a shiny only an alt that has a shiny sheet: a shiny keeps its own coat', () => {
        expect(lookChoices({ species: 'Charizard' })).toEqual([1]);
        expect(lookChoices({ species: 'Charizard', shiny: true })).toEqual([]);
        // Raichu's alt is shiny only.
        expect(lookChoices({ species: 'Raichu' })).toEqual([]);
        expect(lookChoices({ species: 'Raichu', shiny: true })).toEqual([1]);
    });

    it('offers nothing to a species without alts', () => {
        expect(lookChoices({ species: 'Venusaur' })).toEqual([]);
        expect(lookChoices({ species: 'Meloetta' })).toEqual([]);
    });
});

describe('lookForm', () => {
    it('is the alt form a look draws, in the coat the Pokémon has', () => {
        expect(lookForm({ species: 'Bulbasaur', look: 1 })).toBe('0001');
        expect(lookForm({ species: 'Bulbasaur', shiny: true, look: 1 })).toBe('0001');
        expect(lookForm({ species: 'Charizard', look: 1 })).toBe('0004');
    });

    it('survives an evolution as alt 1 of the new species', () => {
        expect(lookForm({ species: 'Charmander', look: 1 })).toBe('0001');
        expect(lookForm({ species: 'Charizard', look: 1 })).toBe('0004');
    });

    it('is the usual colors for no look, an alt the species lacks, a coat it lacks or a malformed look', () => {
        expect(lookForm({ species: 'Bulbasaur' })).toBeNull();
        expect(lookForm({ species: 'Bulbasaur', look: null })).toBeNull();
        expect(lookForm({ species: 'Bulbasaur', look: 0 })).toBeNull();
        expect(lookForm({ species: 'Bulbasaur', look: 2 })).toBeNull();
        expect(lookForm({ species: 'Bulbasaur', look: 1.5 })).toBeNull();
        expect(lookForm({ species: 'Bulbasaur', look: 99 })).toBeNull();
        expect(lookForm({ species: 'Venusaur', look: 1 })).toBeNull();
        expect(lookForm({ species: 'Charizard', shiny: true, look: 1 })).toBeNull();
    });
});

describe('nextLook', () => {
    it('toggles with one alt', () => {
        expect(nextLook(undefined, [1])).toBe(1);
        expect(nextLook(1, [1])).toBeNull();
    });

    it('steps usual → alt 1 → alt 2 → usual with two', () => {
        expect(nextLook(null, [1, 2])).toBe(1);
        expect(nextLook(1, [1, 2])).toBe(2);
        expect(nextLook(2, [1, 2])).toBeNull();
    });

    it('steps a stale look to the first choice, and has nothing without choices', () => {
        expect(nextLook(3, [1])).toBe(1);
        expect(nextLook(1, [])).toBeNull();
    });
});
