import { hashString } from '@singularity/pmd-contracts';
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
 * A Spinda's spot seed (doc 94 §7, spot-seed.ts) rides the coat as
 * `SpriteVariant.spots`: one answer from the roster entry or the peer's
 * presence, part of the key so each Spinda is its own manager and ghost,
 * and never a manifest pick.
 */
const v = (id: string, name: string): PokemonVariant => ({ id, name, path: id.replace(/\//g, '_') });
/** Spinda (0327): the base and its shiny. */
const SPINDA = [v('0000', '0000'), v('0000/0001', 'Shiny')];

describe('spriteVariantKey — spots', () => {
    it('appends :spots:<seed> last, and nothing without one', () => {
        expect(spriteVariantKey({ spots: 42 })).toBe(':spots:42');
        expect(spriteVariantKey({ shiny: true, spots: 0xffffffff })).toBe(':shiny:spots:4294967295');
        expect(spriteVariantKey({ shiny: true, look: '0001', spots: 7 })).toBe(':shiny:look:0001:spots:7');
        expect(spriteVariantKey({})).toBe('');
        expect(spriteVariantKey({ spots: 0 })).toBe('');
    });

    it('gives two Spinda two keys', () => {
        expect(spriteVariantKey({ spots: 1 })).not.toBe(spriteVariantKey({ spots: 2 }));
    });
});

describe('spriteVariantFor — spots', () => {
    it('carries a Spinda\'s stored seed', () => {
        expect(spriteVariantFor({ species: 'Spinda', id: 'a', spotSeed: 1234 })).toEqual({ spots: 1234 });
        expect(spriteVariantFor({ species: 'Spinda', spotSeed: 1234, shiny: true })).toEqual({ shiny: true, spots: 1234 });
    });

    it('derives the seed of a Spinda saved before v17 from its id', () => {
        expect(spriteVariantFor({ species: 'Spinda', id: 'spinda-old' }).spots).toBe(hashString('spinda-old'));
        // 0 or garbage stored is no seed, so it derives too.
        expect(spriteVariantFor({ species: 'Spinda', id: 'spinda-old', spotSeed: 0 }).spots).toBe(hashString('spinda-old'));
    });

    it('carries no spots for a Spinda with no seed and no id', () => {
        expect(spriteVariantFor({ species: 'Spinda' })).toEqual({});
        expect(spriteVariantFor({ species: 'Spinda', spotSeed: 0 })).toEqual({});
        expect(spriteVariantFor({ species: 'Spinda', spotSeed: -3 })).toEqual({});
        expect(spriteVariantFor({ species: 'Spinda', spotSeed: 2.5 })).toEqual({});
    });

    it('only Spinda: any other species carries no spots, whatever it holds', () => {
        expect(spriteVariantFor({ species: 'Bulbasaur', id: 'b', spotSeed: 1234 })).toEqual({});
        expect(spriteVariantFor({ species: 'Smeargle', id: 's' })).toEqual({});
        expect(spriteVariantFor(null)).toEqual({});
    });
});

describe('peerSpriteVariant — spots', () => {
    it('reads sp for a Spinda, in town and in a dungeon alike', () => {
        for (const where of ['town', 'dungeon'] as const) {
            expect(peerSpriteVariant({ species: 'Spinda', sp: 99 }, where)).toEqual({ spots: 99 });
            expect(peerSpriteVariant({ species: 'Spinda', sp: 99, shiny: 1 }, where)).toEqual({ shiny: true, spots: 99 });
        }
    });

    it('draws nothing for 0 or garbage', () => {
        for (const sp of [0, -1, 1.5, 0x100000000, Number.NaN, '5' as unknown as number]) {
            expect(peerSpriteVariant({ species: 'Spinda', sp }, 'town')).toEqual({});
        }
    });

    it('draws nothing for another species, or without a species', () => {
        expect(peerSpriteVariant({ species: 'Pikachu', sp: 99 }, 'town')).toEqual({});
        expect(peerSpriteVariant({ sp: 99 }, 'dungeon')).toEqual({});
    });

    it('a peer whose seed changes is a new ghost', () => {
        const a = peerSpriteIdentity({ species: 'Spinda', sp: 1 }, 'town');
        const b = peerSpriteIdentity({ species: 'Spinda', sp: 2 }, 'town');
        expect(a).toBe('Spinda:spots:1');
        expect(a).not.toBe(b);
        expect(peerSpriteIdentity({ species: 'Spinda' }, 'town')).toBe('Spinda');
    });
});

describe('spots choose no manifest variant', () => {
    it('pickSpriteVariant and drawnVariantId read only the coat', () => {
        expect(pickSpriteVariant(SPINDA, { spots: 42 })).toBeUndefined();
        expect(pickSpriteVariant(SPINDA, { shiny: true, spots: 42 })?.id).toBe('0000/0001');
        const manifest = {
            default_variant: '0000',
            variants: Object.fromEntries(SPINDA.map(x => [x.id, { metadata: x }])),
        } as unknown as Parameters<typeof drawnVariantId>[0];
        expect(drawnVariantId(manifest, { spots: 42 })).toBe('0000');
        expect(drawnVariantId(manifest, { shiny: true, spots: 42 })).toBe('0000/0001');
    });
});
