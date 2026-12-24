import { describe, expect, it } from 'vitest';
import { portraitVariantsFor } from '../pokemon-data';
import { portraitLooksOf, portraitOf, portraitSubjectKey, speciesPortrait } from './species-portrait';
import { pickPortraitFace, portraitCoatOf, portraitVariantCandidates } from './portrait-face';
import { spriteVariantFor } from '../sprites/sprite-variant';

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

    it('a female forme speaks with the female face, its shiny with the shiny female one', () => {
        // 0916 as the CDN serves it (2026-12-24): a female portrait, though no female sprite.
        const manifest = {
            id: '0916',
            default_variant: '0000',
            variants: Object.fromEntries(
                ['0000', '0000/0000/0002', '0000/0001', '0000/0001/0002'].map(id => [
                    id,
                    { id, path: id.split('/').join('_'), traits: ['Normal'] },
                ]),
            ),
        };
        const face = (species: string, shiny: boolean) =>
            pickPortraitFace(manifest, portraitCoatOf(spriteVariantFor({ species, shiny })), 'Happy')?.variantId;
        expect(face('Oinkologne-F', false)).toBe('0000/0000/0002');
        expect(face('Oinkologne-F', true)).toBe('0000/0001/0002');
        expect(face('Oinkologne', false)).toBe('0000');
    });
});

describe('portraitLooksOf: what a view carries beside the species', () => {
    it('reads a roster entry and a presence row alike, and says nothing for the usual face', () => {
        expect(portraitLooksOf({ species: 'Bulbasaur', look: 1 })).toEqual({ look: 1 });
        expect(portraitLooksOf({ species: 'Bulbasaur', lk: 1, sp: 0 })).toEqual({ look: 1 });
        expect(portraitLooksOf({ species: 'Unown', arrivedAs: { name: 'Unown-B' } })).toEqual({ arrivedAs: { name: 'Unown-B' } });
        expect(portraitLooksOf({ species: 'Spinda', sp: 77 })).toEqual({ spotSeed: 77 });
        expect(portraitLooksOf({ species: 'Bulbasaur', shiny: true, lk: 0, sp: 0 })).toBeUndefined();
    });

    it('keeps the spots of a Spinda saved without a seed', () => {
        const spinda = { species: 'Spinda', id: 'r-spinda' };
        expect(portraitOf({ ...portraitLooksOf(spinda), species: 'Spinda' }).spotSeed).toBe(portraitOf(spinda).spotSeed);
    });
});
