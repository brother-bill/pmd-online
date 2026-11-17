import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AssetService } from '../../../../core/services/asset.service';
import type { PortraitManifest } from '../../../../shared/lib/portraits/portrait-loader.service';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';

/**
 * The other half of "nothing here may blink" (see
 * `story-box-continuity.spec.ts`): the story box can only take its
 * synchronous path — face on screen in the same tick the line changed — if
 * the emotion it is about to ask for is ALREADY decoded. Nothing in a
 * cutscene declares its emotions line by line; what it declares is its CAST
 * (`runStoryScene(script, [hero.dexNo, partner.dexNo], …)`), and the warm
 * that turns that into "every emotion, decoded, before the first line" is
 * `preloadPortraitsFor`.
 *
 * So this pins the warm, not a call site: every trait the manifest offers is
 * fetched and reported cached, because the emotion a script asks for is
 * chosen at the call site (`script.partner(key, 'Angry')`) and resolved
 * against that same trait list at render time. A warm that covered only some
 * of them would leave exactly the emotions nobody thought about to pop in a
 * frame late.
 */

const BIDOOF: PortraitManifest = {
    id: '0399',
    default_variant: '0000',
    variants: {
        '0000': {
            id: '0000',
            path: '0000',
            // The awakening scene asks for Angry; the others are what any
            // other line of the same cutscene may ask for.
            traits: ['Normal', 'Happy', 'Angry', 'Determined', 'Worried'],
        },
    },
};

const HERO: PortraitManifest = {
    id: '0001',
    default_variant: '0000',
    variants: {
        '0000': { id: '0000', path: '0000', traits: ['Normal', 'Sad'] },
    },
};

describe('a cutscene cast is fully warm before its first line', () => {
    let loader: PortraitLoaderService;
    let requested: string[];
    const realCreate = URL.createObjectURL;
    const realRevoke = URL.revokeObjectURL;

    beforeEach(() => {
        requested = [];
        // jsdom has no blob URLs, and `loadImage` builds one for every file
        // it caches. Restored in afterEach: this is process-wide state and
        // the worker is shared with every other spec file.
        URL.createObjectURL = ((blob: Blob) => `blob:${requested.length}:${blob.size}`) as never;
        URL.revokeObjectURL = (() => undefined) as never;
        vi.spyOn(globalThis, 'fetch').mockImplementation((async (input: RequestInfo | URL) => {
            const url = String(input);
            requested.push(url);
            if (url.endsWith('manifest.json')) {
                const manifest = url.includes('/0399/') ? BIDOOF : HERO;
                return { ok: true, json: async () => manifest } as Response;
            }
            return { ok: true, blob: async () => new Blob(['png']) } as unknown as Response;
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
        URL.createObjectURL = realCreate;
        URL.revokeObjectURL = realRevoke;
        TestBed.resetTestingModule();
    });

    it('caches every declared emotion of every cast member', async () => {
        await loader.preloadPortraitsFor([399, 1]);

        for (const [dexNo, manifest] of [
            ['0399', BIDOOF],
            ['0001', HERO],
        ] as const) {
            const { variant } = await loader.getTraitsForVariant(dexNo);
            expect(variant).not.toBeNull();
            const missing = manifest.variants['0000'].traits.filter(
                trait => !loader.isImageCached(dexNo, variant!, trait),
            );
            expect(missing).toEqual([]);
        }
    });

    it('leaves the memo the box reads synchronously', async () => {
        // `applyPortraitSync` gives up the moment `peekTraitsForVariant`
        // returns null, and an emotion swap that gives up is a blank frame.
        expect(loader.peekTraitsForVariant('0399')).toBeNull();
        await loader.preloadPortraitsFor([399]);
        expect(loader.peekTraitsForVariant('0399')?.variant?.traits).toContain('Angry');
    });

    it('fetches each file once, however many times the cast is warmed', async () => {
        await loader.preloadPortraitsFor([399]);
        const first = requested.length;
        // Two cutscenes in one hub visit, same cast: the second warm is the
        // caches answering, not ten more round trips to the CDN.
        await loader.preloadPortraitsFor([399, 399]);
        expect(requested).toHaveLength(first);
        // manifest + one file per emotion, and nothing else.
        expect(first).toBe(1 + BIDOOF.variants['0000'].traits.length);
    });

    it('survives a cast member with no portraits at all', async () => {
        vi.mocked(globalThis.fetch).mockImplementation((async () =>
            ({ ok: false }) as Response) as typeof fetch);
        // A missing manifest is a face-less dialog, never a broken cutscene.
        await expect(loader.preloadPortraitsFor([9999])).resolves.toBeUndefined();
    });
});
