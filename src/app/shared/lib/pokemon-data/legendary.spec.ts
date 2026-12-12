import { describe, expect, it } from 'vitest';
import { isLegendarySpecies } from './legendary';

/**
 * Which species count as legendary for the "no wild shiny legendaries" rule
 * (owner, 2026-12-10): the dex's legendary and mythical tags, formes included.
 */
describe('isLegendarySpecies', () => {
    it('is true for every kind of legendary and for a mythical', () => {
        expect(isLegendarySpecies('Zapdos')).toBe(true); // Sub-Legendary
        expect(isLegendarySpecies('Dialga')).toBe(true); // Restricted Legendary
        expect(isLegendarySpecies('Celebi')).toBe(true); // Mythical
        expect(isLegendarySpecies('Deoxys-Attack')).toBe(true); // a forme keeps its tags
        expect(isLegendarySpecies('Giratina-Origin')).toBe(true);
    });

    it('is false for everyone else, an Ultra Beast and an unknown name included', () => {
        expect(isLegendarySpecies('Rattata')).toBe(false);
        expect(isLegendarySpecies('Dragonite')).toBe(false); // pseudo-legendary is not legendary
        expect(isLegendarySpecies('Nihilego')).toBe(false);
        expect(isLegendarySpecies('Not A Pokemon')).toBe(false);
    });

});
