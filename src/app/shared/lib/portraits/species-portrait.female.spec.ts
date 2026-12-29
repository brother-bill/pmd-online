import { describe, expect, it } from 'vitest';
import { femaleVariantOf, portraitVariantsFor } from '../pokemon-data';
import { spriteVariantFor } from '../sprites/sprite-variant';
import { pickPortraitFace, portraitCoatOf } from './portrait-face';
import type { PortraitManifest } from './portrait-manifest';
import { pickStaticPortrait } from './portrait-pick';
import { portraitLooksOf, portraitOf, portraitSubjectKey, speciesPortrait } from './species-portrait';

/** A female shows her own face where SpriteCollab draws one (docs/variant-scan-2026-12.md, defect B). */
function manifest(id: string, variants: Record<string, string[]>): PortraitManifest {
    return {
        id,
        default_variant: '0000',
        variants: Object.fromEntries(
            Object.entries(variants).map(([key, traits]) => [key, { id: key, path: key.split('/').join('_'), traits }]),
        ),
    } as unknown as PortraitManifest;
}

/** 0521 as the CDN serves it (2026-12-29): one female face, the male's in every mood. */
const UNFEZANT = manifest('0521', {
    '0000': ['Normal', 'Happy'],
    '0000/0001': ['Normal', 'Happy'],
    '0000/0000/0002': ['Normal'],
    '0000/0001/0002': ['Normal'],
});
/** 0025: no female portrait, though it has a female sprite. */
const PIKACHU = manifest('0025', { '0000': ['Normal', 'Happy'], '0000/0001': ['Normal', 'Happy'] });

describe('a static portrait', () => {
    it("asks for each drawing's female first, and the coat outranks her gender", () => {
        expect(portraitVariantsFor('Unfezant', { female: true })?.variants).toEqual(['0000/0000/0002', '0000']);
        expect(portraitVariantsFor('Unfezant', { female: true, shiny: true })?.variants).toEqual([
            '0000/0001/0002',
            '0000/0001',
            '0000/0000/0002',
            '0000',
        ]);
        expect(portraitVariantsFor('Meowstic-F', { female: true })?.variants).toEqual(['0000/0000/0002', '0000']);
        expect(femaleVariantOf('0000/0000/0002')).toBeNull();
    });

    it('shows the female face, and the usual one where there is none', () => {
        const shown = (art: PortraitManifest, species: string) =>
            pickStaticPortrait(art, portraitVariantsFor(species, { female: true })?.variants ?? [])?.variant.path;
        expect(shown(UNFEZANT, 'Unfezant')).toBe('0000_0000_0002');
        expect(shown(PIKACHU, 'Pikachu')).toBe('0000');
    });

    it('reads a roster row and a presence row alike', () => {
        expect(portraitOf({ species: 'Unfezant', gender: 'F' }).female).toBe(true);
        expect(portraitOf({ species: 'Unfezant', gd: 2 }).female).toBe(true);
        for (const one of [{ gender: 'M' }, { gender: null }, { gd: 1 }, { gd: 0 }, {}]) {
            expect(portraitOf({ species: 'Unfezant', ...one }).female).toBe(false);
        }
        expect(speciesPortrait('Unfezant').female).toBe(false);
        expect(portraitLooksOf({ species: 'Unfezant', gd: 2 })).toEqual({ gender: 'F' });
        expect(portraitLooksOf({ species: 'Unfezant', gender: 'M' })).toBeUndefined();
        expect(portraitSubjectKey(portraitOf({ species: 'Unfezant', gender: 'F' }))).toBe('Unfezant:female');
    });
});

describe('a speaker', () => {
    const face = (art: PortraitManifest, species: string, gender: string, shiny = false) =>
        pickPortraitFace(art, portraitCoatOf(spriteVariantFor({ species, gender, shiny })), 'Happy');

    it('speaks with the face of the body it is drawn as', () => {
        // One female face: her own calm look, never the male's happy one.
        expect(face(UNFEZANT, 'Unfezant', 'F')).toMatchObject({ variantId: '0000/0000/0002', trait: 'Normal' });
        expect(face(UNFEZANT, 'Unfezant', 'F', true)).toMatchObject({ variantId: '0000/0001/0002' });
        expect(face(UNFEZANT, 'Unfezant', 'M')).toMatchObject({ variantId: '0000', trait: 'Happy' });
    });

    it('keeps every mood of a species with no female face', () => {
        expect(face(PIKACHU, 'Pikachu', 'F')).toMatchObject({ variantId: '0000', trait: 'Happy' });
        expect(face(PIKACHU, 'Pikachu', 'F', true)).toMatchObject({ variantId: '0000/0001', trait: 'Happy' });
    });
});
