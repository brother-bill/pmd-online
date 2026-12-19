import { describe, expect, it } from 'vitest';
import { portraitVariantsFor } from '../pokemon-data';
import { portraitOf, portraitSubjectKey, speciesPortrait } from './species-portrait';
import { portraitCoatOf, portraitVariantCandidates } from './portrait-face';

/**
 * The portrait follows the look (an altcolor picked at Chansey) where the
 * CDN has an alt portrait, and falls back to the usual face where it has not.
 */
describe('portraitVariantsFor — the look', () => {
    it('asks for the alt first, then the usual face', () => {
        expect(portraitVariantsFor('Bulbasaur', { look: '0001' })?.variants).toEqual(['0001', '0000']);
    });

    it('a shiny keeps its coat: the alt shiny, then its own shiny, never the plain alt', () => {
        expect(portraitVariantsFor('Bulbasaur', { look: '0001', shiny: true })?.variants).toEqual([
            '0001/0001',
            '0000/0001',
            '0000',
        ]);
    });

    it('a form wins over the look', () => {
        expect(portraitVariantsFor('Raichu-Alola', { look: '0004' })?.variants).toEqual(['0001', '0000']);
        expect(
            portraitVariantsFor('Raichu', { look: '0004', arrivedAs: { name: 'Raichu-Alola' } })?.variants,
        ).toEqual(['0001', '0000']);
    });
});

describe('portraitOf — the look', () => {
    it('reads a roster entry look, or a peer lk, on its species and coat', () => {
        expect(portraitOf({ species: 'Bulbasaur', look: 1 }).look).toBe('0001');
        expect(portraitOf({ species: 'Bulbasaur', lk: 1, shiny: 1 }).look).toBe('0001');
        expect(portraitOf({ species: 'Charizard', look: 1 }).look).toBe('0004');
    });

    it('has none for the usual colors, a species without alts, a coat the alt lacks, or nobody', () => {
        expect(portraitOf({ species: 'Bulbasaur' }).look).toBeNull();
        expect(portraitOf({ species: 'Venusaur', look: 1 }).look).toBeNull();
        expect(portraitOf({ species: 'Charizard', look: 1, shiny: true }).look).toBeNull();
        expect(speciesPortrait('Bulbasaur').look).toBeNull();
    });

    it('a look is a different face to the art cache', () => {
        expect(portraitSubjectKey(portraitOf({ species: 'Bulbasaur', look: 1 }))).toBe('Bulbasaur:look:0001');
        expect(portraitSubjectKey(portraitOf({ species: 'Bulbasaur' }))).toBe('Bulbasaur');
    });
});

describe('a speaker face — the look', () => {
    it('speaks with the alt face its sprite is drawn in', () => {
        const coat = portraitCoatOf({ look: '0001' });
        expect(coat).toEqual({ variantId: '0001' });
        expect(portraitVariantCandidates(coat)).toEqual(['0001']);
    });
});
