import { describe, expect, it } from 'vitest';
import SETS from '../../../../testing/fixtures/sprite-sets.json';
import type { SpriteSetEntry, SpriteSets } from '../../../../testing/sprite-sets';
import {
    PRESENCE_GENDER,
    drawnVariantId,
    drawsFemaleArt,
    drawsShinyArt,
    peerSpriteIdentity,
    peerSpriteVariant,
    presenceGenderOf,
    spriteVariantFor,
    spriteVariantKey,
} from './sprite-variant';
import type { SpriteVariant, SpriteVariantManifest } from './sprite-variant';

/**
 * A female is drawn from her own SpriteCollab art where there is any, by the
 * gender on her roster row or in a peer's presence, else from the usual art
 * (docs/variant-scan-2026-12.md, defect B). The manifests are the CDN's, as
 * `emit:sprite-sets` froze them.
 */
const sprites = (SETS as SpriteSets).sprites;

function manifestOf(entry: SpriteSetEntry): SpriteVariantManifest {
    return {
        default_variant: entry.default,
        variants: Object.fromEntries(
            Object.entries(entry.variants).map(([id, name]) => [id, { animations: {}, metadata: { id, name, path: id } }]),
        ),
    } as unknown as SpriteVariantManifest;
}

const drawn = (dex: string, want: SpriteVariant) => drawnVariantId(manifestOf(sprites[dex]), want);

describe('a roster female', () => {
    it('Pikachu draws 0000/0000/0002, and her shiny 0000/0001/0002', () => {
        expect(drawn('0025', spriteVariantFor({ species: 'Pikachu', gender: 'F' }))).toBe('0000/0000/0002');
        expect(drawn('0025', spriteVariantFor({ species: 'Pikachu', gender: 'F', shiny: true }))).toBe('0000/0001/0002');
    });

    it('a male, and one whose gender nobody knows, draw the usual art', () => {
        for (const gender of ['M', null, undefined]) {
            expect(spriteVariantFor({ species: 'Pikachu', gender })).toEqual({});
            expect(drawn('0025', spriteVariantFor({ species: 'Pikachu', gender }))).toBe('0000');
        }
    });

    it('a species without female art is unchanged, in every coat', () => {
        for (const [dex, entry] of Object.entries(sprites)) {
            const manifest = manifestOf(entry);
            if (entry.variants['0000/0000/0002']) continue;
            for (const coat of [{}, { shiny: true }]) {
                expect(drawnVariantId(manifest, { ...coat, female: true }), dex).toBe(drawnVariantId(manifest, coat));
            }
        }
    });

    it('the species drawn apart are the ones with a female base sheet, and a female of one lacks nothing the male has', () => {
        const apart = Object.entries(sprites).filter(([, entry]) => drawsFemaleArt(manifestOf(entry)));
        // Pyroar's only art is the female's, so everybody draws it.
        const female = Object.keys(sprites).filter(dex => sprites[dex].variants['0000/0000/0002'] && dex !== '0668');
        expect(apart.map(([dex]) => dex)).toEqual(female);
        expect(apart.length).toBeGreaterThan(50);
        for (const [dex, entry] of apart) {
            const usual = entry.gaps?.['0000'] ?? [];
            const gaps = entry.gaps?.['0000/0000/0002'] ?? [];
            expect(gaps.filter(gap => !usual.includes(gap)), dex).toEqual([]);
        }
    });

    it('her coat comes first: with no shiny female sheet she wears the usual shiny', () => {
        // Rhyhorn, the one female the CDN has no shiny of.
        expect(sprites['0111'].variants['0000/0001/0002']).toBeUndefined();
        expect(drawn('0111', { female: true, shiny: true })).toBe('0000/0001');
        expect(drawn('0111', { female: true })).toBe('0000/0000/0002');
    });

    it('a shiny female Pyroar is drawn shiny, from the only art there is', () => {
        expect(drawn('0668', { female: true, shiny: true })).toBe('0000/0001/0002');
        expect(drawsShinyArt(manifestOf(sprites['0668']), { female: true })).toBe(true);
        expect(drawsShinyArt(manifestOf(sprites['0668']))).toBe(false);
    });

    it('a look, a form and a Mega keep winning; a look with a female drawing uses it', () => {
        // Butterfree's alternate colors have a female sheet, plain and shiny.
        expect(drawn('0012', { female: true, look: '0002' })).toBe('0002/0000/0002');
        expect(drawn('0012', { female: true, look: '0002', shiny: true })).toBe('0002/0001/0002');
        // Pikachu Libre has none.
        expect(drawn('0025', { female: true, form: '0006' })).toBe('0006');
        // Gyarados has no Mega art: its female, not the male.
        expect(drawn('0130', { female: true, mega: 'Mega' })).toBe('0000/0000/0002');
    });

    it('a female forme is one drawing, asked for by its form or by her gender', () => {
        const meowstic = spriteVariantFor({ species: 'Meowstic-F', gender: 'F' });
        expect(meowstic.form).toBe('0000/0000/0002');
        expect(drawn('0678', meowstic)).toBe('0000/0000/0002');
        expect(drawn('0678', { ...meowstic, shiny: true })).toBe('0000/0001/0002');
    });

    it('never shares a manager with a male', () => {
        expect(spriteVariantKey({ female: true })).toBe(':female');
        expect(spriteVariantKey({ shiny: true, female: true, spots: 7 })).toBe(':shiny:female:spots:7');
    });
});

describe("a peer's gender", () => {
    it('gd 2 draws the female in town and in a dungeon; 1, 0 and an older peer the usual art', () => {
        for (const where of ['town', 'dungeon'] as const) {
            const want = peerSpriteVariant({ species: 'Pikachu', gd: PRESENCE_GENDER.F }, where);
            expect(drawn('0025', want), where).toBe('0000/0000/0002');
            for (const gd of [PRESENCE_GENDER.M, 0, undefined]) {
                expect(peerSpriteVariant({ species: 'Pikachu', gd }, where)).toEqual({});
            }
        }
    });

    it('rebuilds the ghost when it changes', () => {
        expect(peerSpriteIdentity({ species: 'Pikachu', gd: 2 }, 'town')).not.toBe(
            peerSpriteIdentity({ species: 'Pikachu', gd: 1 }, 'town'),
        );
    });

    it('is written from a stored gender', () => {
        expect(['F', 'M', null, undefined, 'N'].map(presenceGenderOf)).toEqual([2, 1, 0, 0, 0]);
    });
});
