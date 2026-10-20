import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AssetService } from '../../../../core/services/asset.service';
import type { PortraitManifest } from './portrait-loader.service';
import { PortraitLoaderService } from './portrait-loader.service';
import { loadSpeciesArt, loadSpeciesPortraitUrl, speciesArtStatus } from './species-portrait';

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

describe('a species portrait', () => {
    let loader: PortraitLoaderService;
    let manifests: Record<string, PortraitManifest>;
    let requested: string[];

    beforeEach(() => {
        requested = [];
        manifests = { '0931': SQUAWKABILLY, '0025': PIKACHU };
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
        expect(await loadSpeciesPortraitUrl(loader, 'Squawkabilly-Blue')).toBe(
            'https://cdn.test/portraits/0931/0001/Normal.png',
        );
        expect(requested.some(url => url.includes('/portraits/0000/'))).toBe(false);
    });

    it('draws a shiny with the forme recolour when the CDN has it', async () => {
        expect(await loadSpeciesPortraitUrl(loader, 'Squawkabilly-Blue', { shiny: true })).toBe(
            'https://cdn.test/portraits/0931/0001_0001/Normal.png',
        );
    });

    it('falls back to the plain forme when the recolour is missing', async () => {
        const { '0001/0001': _gone, ...rest } = SQUAWKABILLY.variants;
        manifests['0931'] = { ...SQUAWKABILLY, variants: rest };
        expect(await loadSpeciesPortraitUrl(loader, 'Squawkabilly-Blue', { shiny: true })).toBe(
            'https://cdn.test/portraits/0931/0001/Normal.png',
        );
    });

    it('draws a forme SpriteCollab has no portrait for as its species', async () => {
        manifests['0931'] = { ...SQUAWKABILLY, variants: { '0000': variant('0000') } };
        expect(await loadSpeciesPortraitUrl(loader, 'Squawkabilly-Blue')).toBe(
            'https://cdn.test/portraits/0931/0000/Normal.png',
        );
    });

    it('is null with no manifest, so the pane shows its "?"', async () => {
        delete manifests['0931'];
        expect(await loadSpeciesPortraitUrl(loader, 'Squawkabilly-Blue')).toBeNull();
        expect(requested.some(url => url.includes('/portraits/0000/'))).toBe(false);
    });

    it('is null when neither the forme nor the base variant exists', async () => {
        manifests['0931'] = { ...SQUAWKABILLY, variants: { '0002': variant('0002') } };
        expect(await loadSpeciesPortraitUrl(loader, 'Squawkabilly-Blue')).toBeNull();
    });

    it('is null for a species the dex does not know, without asking the CDN', async () => {
        expect(await loadSpeciesPortraitUrl(loader, 'Missingno')).toBeNull();
        expect(requested).toEqual([]);
    });

    describe('its art status', () => {
        it('is portrait-only for a species with a portrait but no sprites', async () => {
            expect(await loadSpeciesArt(loader, 'Squawkabilly-Blue')).toEqual({
                url: 'https://cdn.test/portraits/0931/0001/Normal.png',
                status: 'portrait-only',
            });
        });

        it('is full for a species with both', async () => {
            expect((await loadSpeciesArt(loader, 'Pikachu')).status).toBe('full');
        });

        it('is none with neither', async () => {
            delete manifests['0931'];
            expect(await loadSpeciesArt(loader, 'Squawkabilly-Blue')).toEqual({
                url: null,
                status: 'none',
            });
            expect((await loadSpeciesArt(loader, 'Missingno')).status).toBe('none');
        });

        it('says nothing when a sprited species has no portrait (a failed fetch, not missing art)', () => {
            expect(speciesArtStatus(true, false)).toBeNull();
        });
    });
});
