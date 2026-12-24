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

/**
 * Original colors and the Mega (owner 2026-12-19): the coat carries over
 * (Original + Shiny draws Original/0001), a Mega wins over the look, and a
 * Mega's own recolor in that look ('Original_Mega', which SpriteCollab lists
 * with no sprite yet) is drawn the day the CDN carries it, with no change.
 */
describe('original colors — Magearna', () => {
    /** Magearna (0801) as sprite-sets.json lists it today: Original and its shiny, no Mega art. */
    const MAGEARNA = [
        v('0000', '0000'),
        v('0000/0001', 'Shiny'),
        v('0001', 'Original'),
        v('0001/0001', 'Original_Shiny'),
    ];
    /** The same once SpriteCollab draws its Mega and Original_Mega (0002, 0003). */
    const MAGEARNA_WITH_MEGA = [
        ...MAGEARNA,
        v('0002', 'Mega'),
        v('0002/0001', 'Mega_Shiny'),
        v('0003', 'Original_Mega'),
        v('0003/0001', 'Original_Mega_Shiny'),
    ];
    const manifest = (variants: readonly PokemonVariant[]) => ({
        default_variant: '0000',
        variants: Object.fromEntries(variants.map(variant => [variant.id, { animations: {}, metadata: variant }])),
    });

    it('a Magearna with the Original look draws Original', () => {
        expect(spriteVariantFor(entry('Magearna', { look: 1 }))).toEqual({ look: '0001' });
        expect(drawnVariantId(manifest(MAGEARNA), spriteVariantFor(entry('Magearna', { look: 1 })))).toBe('0001');
    });

    it('a shiny Magearna with the Original look draws Original/0001', () => {
        const want = spriteVariantFor(entry('Magearna', { look: 1, shiny: true }));
        expect(want).toEqual({ shiny: true, look: '0001' });
        expect(drawnVariantId(manifest(MAGEARNA), want)).toBe('0001/0001');
    });

    it('a Mega with the look draws what the Mega rule draws while Original_Mega has no art', () => {
        expect(drawnVariantId(manifest(MAGEARNA), { look: '0001', mega: 'Mega' })).toBe('0000');
        expect(drawnVariantId(manifest(MAGEARNA), { look: '0001', mega: 'Mega', shiny: true })).toBe('0000/0001');
    });

    it('lights up Original_Mega once the CDN carries it, in its own coat', () => {
        const withMega = manifest(MAGEARNA_WITH_MEGA);
        expect(drawnVariantId(withMega, { look: '0001', mega: 'Mega' })).toBe('0003');
        expect(drawnVariantId(withMega, { look: '0001', mega: 'Mega', shiny: true })).toBe('0003/0001');
        // No look: the Mega itself; no Mega: the look itself.
        expect(drawnVariantId(withMega, { mega: 'Mega' })).toBe('0002');
        expect(drawnVariantId(withMega, { look: '0001' })).toBe('0001');
    });

    it('a shiny Mega with the look never draws the plain Mega recolor', () => {
        const plainOnly = manifest([...MAGEARNA, v('0002', 'Mega'), v('0002/0001', 'Mega_Shiny'), v('0003', 'Original_Mega')]);
        expect(drawnVariantId(plainOnly, { look: '0001', mega: 'Mega', shiny: true })).toBe('0002/0001');
    });
});

describe('a Mega in an altcolor look', () => {
    /** Chimecho (0358) as sprite-sets.json lists it: Mega_Altcolor in both coats. */
    const CHIMECHO = [
        v('0000', '0000'),
        v('0000/0001', 'Shiny'),
        v('0001', 'Mega'),
        v('0001/0001', 'Mega_Shiny'),
        v('0002', 'Altcolor'),
        v('0003', 'Mega_Altcolor'),
        v('0003/0001', 'Mega_Altcolor_Shiny'),
        v('0004', 'Cutscene'),
    ];

    it('draws the Mega_Altcolor, whichever order SpriteCollab writes the words in', () => {
        expect(pickSpriteVariant(CHIMECHO, { look: '0002', mega: 'Mega' })?.id).toBe('0003');
        const swapped = CHIMECHO.map(variant => (variant.id === '0003' ? v('0003', 'Altcolor_Mega') : variant));
        expect(pickSpriteVariant(swapped, { look: '0002', mega: 'Mega' })?.id).toBe('0003');
    });

    it('takes no Mega in another letter, and no recolor of another kind', () => {
        expect(pickSpriteVariant(CHIMECHO, { look: '0002', mega: 'Mega-X' })).toBeUndefined();
        const original = CHIMECHO.map(variant => (variant.id === '0003' ? v('0003', 'Original_Mega') : variant));
        expect(pickSpriteVariant(original, { look: '0002', mega: 'Mega' })?.id).toBe('0001');
    });
});
