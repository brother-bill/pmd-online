import { describe, expect, it } from 'vitest';
import type { PokemonVariant } from '../../types/sprite-manifest';
import {
    drawnVariantId,
    peerSpriteIdentity,
    peerSpriteVariant,
    pickSpriteVariant,
    spriteVariantFor,
    spriteVariantKey,
} from './sprite-variant';

/**
 * A look (an altcolor picked at Chansey, altcolor-look.ts) is a coat like
 * shiny: one answer from the roster entry or the peer's presence, picked by
 * its SpriteCollab form number in the manifest.
 */
const v = (id: string, name: string): PokemonVariant => ({ id, name, path: id.replace(/\//g, '_') });

/** Bulbasaur (0001), as sprite-sets.json lists it. */
const BULBASAUR = [v('0000', '0000'), v('0000/0001', 'Shiny'), v('0001', 'Altcolor'), v('0001/0001', 'Altcolor_Shiny')];
/** Charizard (0006): its altcolor is 0004, with no shiny. */
const CHARIZARD = [
    v('0000', '0000'),
    v('0000/0001', 'Shiny'),
    v('0001', 'Mega_X'),
    v('0001/0001', 'Mega_X_Shiny'),
    v('0004', 'Altcolor'),
];

const entry = (species: string, extra: Record<string, unknown> = {}) => ({ species, ...extra });

describe('spriteVariantFor — the look', () => {
    it('carries the alt form of a Pokémon with a look', () => {
        expect(spriteVariantFor(entry('Bulbasaur', { look: 1 }))).toEqual({ look: '0001' });
        expect(spriteVariantFor(entry('Bulbasaur', { look: 1, shiny: true }))).toEqual({ shiny: true, look: '0001' });
        expect(spriteVariantFor(entry('Charizard', { look: 1 }))).toEqual({ look: '0004' });
    });

    it('carries nothing new for no look, or a species without alts', () => {
        expect(spriteVariantFor(entry('Bulbasaur'))).toEqual({});
        expect(spriteVariantFor(entry('Venusaur', { look: 1 }))).toEqual({});
    });

    it('a forme has no look of its own, and a form it arrived as wins over the look', () => {
        // Raichu's alt is shiny only, and of the base form.
        expect(spriteVariantFor(entry('Raichu-Alola', { look: 1, shiny: true })).look).toBeUndefined();
        const arrived = spriteVariantFor(entry('Raichu', { look: 1, shiny: true, arrivedAs: { name: 'Raichu-Alola' } }));
        expect(arrived.form).toBe('0001');
        const RAICHU = [v('0000', '0000'), v('0000/0001', 'Shiny'), v('0001', 'Alola'), v('0001/0001', 'Alola_Shiny'), v('0004/0001', 'Altcolor_Shiny')];
        expect(pickSpriteVariant(RAICHU, arrived)?.id).toBe('0001/0001');
        expect(pickSpriteVariant(RAICHU, spriteVariantFor(entry('Raichu', { look: 1, shiny: true })))?.id).toBe('0004/0001');
    });
});

describe('pickSpriteVariant — the look', () => {
    it('draws the alt by its form number, in its own coat', () => {
        expect(pickSpriteVariant(BULBASAUR, { look: '0001' })?.id).toBe('0001');
        expect(pickSpriteVariant(BULBASAUR, { look: '0001', shiny: true })?.id).toBe('0001/0001');
    });

    it('a shiny never draws the plain alt: with no alt shiny it keeps its own', () => {
        expect(pickSpriteVariant(CHARIZARD, { look: '0004', shiny: true })?.id).toBe('0000/0001');
    });

    it('a Mega wins over the look', () => {
        expect(pickSpriteVariant(CHARIZARD, { look: '0004', mega: 'Mega-X' })?.id).toBe('0001');
    });

    it('a look the manifest lacks draws the usual colors', () => {
        expect(pickSpriteVariant(CHARIZARD, { look: '0009' })).toBeUndefined();
        const manifest = {
            default_variant: '0000',
            variants: Object.fromEntries(
                CHARIZARD.map(variant => [variant.id, { animations: {}, metadata: variant }]),
            ),
        };
        expect(drawnVariantId(manifest, { look: '0009' })).toBe('0000');
    });
});

describe('a peer coat, from presence — the look', () => {
    it('reads lk on the peer species, in town and in a dungeon', () => {
        expect(peerSpriteVariant({ species: 'Bulbasaur', lk: 1 }, 'town')).toEqual({ look: '0001' });
        expect(peerSpriteVariant({ species: 'Bulbasaur', lk: 1, shiny: 1 }, 'dungeon')).toEqual({
            shiny: true,
            look: '0001',
        });
    });

    it('draws the usual colors for 0, an unknown species, a missing species or an alt it lacks', () => {
        expect(peerSpriteVariant({ species: 'Bulbasaur', lk: 0 }, 'town')).toEqual({});
        expect(peerSpriteVariant({ species: 'Venusaur', lk: 1 }, 'town')).toEqual({});
        expect(peerSpriteVariant({ lk: 1 }, 'town')).toEqual({});
        expect(peerSpriteVariant({ species: 'Bulbasaur', lk: 7 }, 'town')).toEqual({});
    });

    it('a changed look rebuilds the ghost', () => {
        expect(peerSpriteIdentity({ species: 'Bulbasaur', lk: 1 }, 'town')).not.toBe(
            peerSpriteIdentity({ species: 'Bulbasaur', lk: 0 }, 'town'),
        );
    });
});

describe('spriteVariantKey — the look', () => {
    it('keys a look apart from the usual colors and from a form', () => {
        expect(spriteVariantKey({ look: '0001' })).toBe(':look:0001');
        expect(spriteVariantKey({ shiny: true, look: '0001' })).toBe(':shiny:look:0001');
        expect(spriteVariantKey({ form: '0001' })).not.toBe(spriteVariantKey({ look: '0001' }));
    });
});
