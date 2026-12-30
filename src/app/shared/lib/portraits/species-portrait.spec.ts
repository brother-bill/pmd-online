import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AssetService } from '../../../core/services/asset.service';
import type { PortraitManifest } from './portrait-loader.service';
import { PortraitLoaderService } from './portrait-loader.service';
import { loadSpeciesArt, loadSpeciesPortraitUrl, portraitOf, speciesArtStatus, speciesPortrait } from './species-portrait';

/**
 * A species' portrait, through the real loader against a fake CDN (owner
 * report 2026-10-20: a Squawkabilly-Blue from Minecraft showed Bulbasaur).
 * The URL is the asserted thing, because the URL is what was wrong: the
 * lookup went through the SPRITE id, which is the Substitute's 0000 for
 * every species SpriteCollab has not animated, and 0000's portrait is
 * SpriteCollab's placeholder Bulbasaur labelled NORMAL.
 */

const variant = (path: string) => ({ id: path, path, traits: ['Normal'] });

/** portraits/0931/manifest.json as the CDN served it on 2026-10-20. */
const SQUAWKABILLY: PortraitManifest = {
    id: '0931',
    default_variant: '0000',
    variants: {
        '0000': variant('0000'),
        '0000/0001': variant('0000_0001'),
        '0001': variant('0001'),
        '0001/0001': variant('0001_0001'),
        '0002': variant('0002'),
        '0002/0001': variant('0002_0001'),
        '0003': variant('0003'),
        '0003/0001': variant('0003_0001'),
    },
};

const PIKACHU: PortraitManifest = {
    id: '0025',
    default_variant: '0000',
    variants: { '0000': variant('0000') },
};

/** portraits/0201/manifest.json, trimmed to A, B and !. */
const UNOWN: PortraitManifest = {
    id: '0201',
    default_variant: '0000',
    variants: {
        '0000': variant('0000'),
        '0000/0001': variant('0000_0001'),
        '0001': variant('0001'),
        '0001/0001': variant('0001_0001'),
        '0026': variant('0026'),
    },
};

/** portraits/0669/manifest.json as the CDN serves it (2026-11-05): no colour has a portrait. */
const FLABEBE: PortraitManifest = {
    id: '0669',
    default_variant: '0000',
    variants: { '0000': variant('0000'), '0000/0001': variant('0000_0001') },
};

describe('a species portrait', () => {
    let loader: PortraitLoaderService;
    let manifests: Record<string, PortraitManifest>;
    let requested: string[];

    beforeEach(() => {
        requested = [];
        manifests = { '0931': SQUAWKABILLY, '0025': PIKACHU, '0201': UNOWN, '0669': FLABEBE };
        vi.spyOn(globalThis, 'fetch').mockImplementation((async (input: RequestInfo | URL) => {
            const url = String(input);
            requested.push(url);
            const manifest = /portraits\/(\d{4})\/manifest\.json$/.exec(url);
            if (manifest) {
                const found = manifests[manifest[1]];
                return found
                    ? ({ ok: true, json: async () => found } as Response)
                    : ({ ok: false, status: 404 } as Response);
            }
            // No image bytes: the loader keeps the CDN URL, which is the
            // path this spec reads.
            return { ok: false, status: 404 } as Response;
        }) as typeof fetch);

        TestBed.configureTestingModule({
            providers: [
                {
                    provide: AssetService,
                    useValue: { getAssetUrl: (rel: string) => `https://cdn.test/${rel}` },
                },
            ],
        });
        loader = TestBed.inject(PortraitLoaderService);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    it("draws Squawkabilly-Blue with its own portrait, not the Substitute's", async () => {
        expect(await loadSpeciesPortraitUrl(loader, speciesPortrait('Squawkabilly-Blue'))).toBe(
            'https://cdn.test/portraits/0931/0001/Normal.png',
        );
        expect(requested.some(url => url.includes('/portraits/0000/'))).toBe(false);
    });

    it('draws a shiny with the forme recolour when the CDN has it', async () => {
        expect(await loadSpeciesPortraitUrl(loader, portraitOf({ species: 'Squawkabilly-Blue', shiny: true }))).toBe(
            'https://cdn.test/portraits/0931/0001_0001/Normal.png',
        );
    });

    it('falls back to the plain forme when the recolour is missing', async () => {
        const { '0001/0001': _gone, ...rest } = SQUAWKABILLY.variants;
        manifests['0931'] = { ...SQUAWKABILLY, variants: rest };
        expect(await loadSpeciesPortraitUrl(loader, portraitOf({ species: 'Squawkabilly-Blue', shiny: true }))).toBe(
            'https://cdn.test/portraits/0931/0001/Normal.png',
        );
    });

    it('draws a forme SpriteCollab has no portrait for as its species', async () => {
        manifests['0931'] = { ...SQUAWKABILLY, variants: { '0000': variant('0000') } };
        expect(await loadSpeciesPortraitUrl(loader, speciesPortrait('Squawkabilly-Blue'))).toBe(
            'https://cdn.test/portraits/0931/0000/Normal.png',
        );
    });

    it('is null with no manifest, so the pane shows its "?"', async () => {
        delete manifests['0931'];
        expect(await loadSpeciesPortraitUrl(loader, speciesPortrait('Squawkabilly-Blue'))).toBeNull();
        expect(requested.some(url => url.includes('/portraits/0000/'))).toBe(false);
    });

    it('is null when neither the forme nor the base variant exists', async () => {
        manifests['0931'] = { ...SQUAWKABILLY, variants: { '0002': variant('0002') } };
        expect(await loadSpeciesPortraitUrl(loader, speciesPortrait('Squawkabilly-Blue'))).toBeNull();
    });

    it('is null for a species the dex does not know, without asking the CDN', async () => {
        expect(await loadSpeciesPortraitUrl(loader, speciesPortrait('Missingno'))).toBeNull();
        expect(requested).toEqual([]);
    });

    describe('a Pokémon that arrived as another form (arrivedAs)', () => {
        it('draws an Unown that arrived as Unown-B with B, and a shiny with its recolour', async () => {
            expect(await loadSpeciesPortraitUrl(loader, portraitOf({ species: 'Unown', arrivedAs: { name: 'Unown-B' } }))).toBe(
                'https://cdn.test/portraits/0201/0001/Normal.png',
            );
            expect(
                await loadSpeciesPortraitUrl(loader, portraitOf({ species: 'Unown', shiny: true, arrivedAs: { name: 'Unown-B' } })),
            ).toBe('https://cdn.test/portraits/0201/0001_0001/Normal.png');
            expect(await loadSpeciesPortraitUrl(loader, portraitOf({ species: 'Unown', arrivedAs: { name: 'Unown-!' } }))).toBe(
                'https://cdn.test/portraits/0201/0026/Normal.png',
            );
        });

        it("draws a form with no portrait as its species — the nearest art, from its own dex", async () => {
            expect(await loadSpeciesPortraitUrl(loader, portraitOf({ species: 'Flabébé', arrivedAs: { name: 'Flabébé-Blue' } }))).toBe(
                'https://cdn.test/portraits/0669/0000/Normal.png',
            );
            expect(
                await loadSpeciesPortraitUrl(loader, portraitOf({ species: 'Flabébé', shiny: true, arrivedAs: { name: 'Flabébé-Blue' } })),
            ).toBe('https://cdn.test/portraits/0669/0000_0001/Normal.png');
        });

        it("never asks another species' directory, nor the Substitute's placeholder", async () => {
            // An arrivedAs left over from before it evolved names another species.
            expect(await loadSpeciesPortraitUrl(loader, portraitOf({ species: 'Pikachu', arrivedAs: { name: 'Unown-B' } }))).toBe(
                'https://cdn.test/portraits/0025/0000/Normal.png',
            );
            delete manifests['0201'];
            expect(await loadSpeciesPortraitUrl(loader, portraitOf({ species: 'Unown', arrivedAs: { name: 'Unown-B' } }))).toBeNull();
            const dirs = requested.map(url => /portraits\/(\d{4})\//.exec(url)?.[1]);
            expect(dirs).not.toContain('0000');
            expect(new Set(dirs)).toEqual(new Set(['0201', '0025']));
        });
    });

    describe('its art status', () => {
        it('is portrait-only for a species with a portrait but no sprites', async () => {
            expect(await loadSpeciesArt(loader, speciesPortrait('Squawkabilly-Blue'))).toEqual({
                url: 'https://cdn.test/portraits/0931/0001/Normal.png',
                status: 'portrait-only',
            });
        });

        it('is full for a species with both', async () => {
            expect((await loadSpeciesArt(loader, speciesPortrait('Pikachu'))).status).toBe('full');
        });

        it('is none with neither', async () => {
            delete manifests['0931'];
            expect(await loadSpeciesArt(loader, speciesPortrait('Squawkabilly-Blue'))).toEqual({
                url: null,
                status: 'none',
            });
            expect((await loadSpeciesArt(loader, speciesPortrait('Missingno'))).status).toBe('none');
        });

        it('says nothing when a sprited species has no portrait (a failed fetch, not missing art)', () => {
            expect(speciesArtStatus(true, false)).toBeNull();
        });
    });
});

describe('portraitOf / speciesPortrait', () => {
    it("reads a Pokémon's coat however its source spells it, and a species as the base coat", () => {
        expect(portraitOf({ species: 'Groudon', shiny: true })).toEqual({ species: 'Groudon', shiny: true, arrivedAs: null, look: null, spotSeed: null, female: false });
        // A peer's presence says 1, not true.
        expect(portraitOf({ species: 'Groudon', shiny: 1 })).toEqual({ species: 'Groudon', shiny: true, arrivedAs: null, look: null, spotSeed: null, female: false });
        expect(portraitOf({ species: 'Groudon', shiny: 0 })).toEqual({ species: 'Groudon', shiny: false, arrivedAs: null, look: null, spotSeed: null, female: false });
        expect(portraitOf({ species: 'Unown', shiny: null, arrivedAs: { name: 'Unown-B' } })).toEqual({
            species: 'Unown',
            shiny: false,
            arrivedAs: { name: 'Unown-B' },
            look: null,
            spotSeed: null,
            female: false,
        });
        expect(speciesPortrait('Groudon')).toEqual({ species: 'Groudon', shiny: false, arrivedAs: null, look: null, spotSeed: null, female: false });
    });
});
