import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AssetService } from '../../../core/services/asset.service';
import { ZONE_MANIFEST_PATH, parseZoneManifest, type ZoneManifest } from './zone-manifest';
import { registryEntryFor } from './zone-contract';
import { ZoneManifestService } from './zone-manifest.service';

/**
 * The zone manifest loader, against a stubbed `fetch`: one request however
 * many callers, keys read from the manifest (never built from a slug), and
 * null — not a throw — for every way the file can be missing or wrong.
 */

function manifest(): ZoneManifest {
    return {
        version: '1.0',
        category: 'zone',
        count: 3,
        source: 'test',
        zones: [
            {
                slug: 'wild-plains',
                name: 'Wild Plains',
                group: 'Plains',
                kind: 'friend-area',
                image: 'feature/zone/wild-plains.png',
                width: 480,
                height: 320,
                sha256: 'a'.repeat(64),
                source: 'abc1234',
            },
            {
                slug: 'mist-rise-forest',
                name: 'Mist-Rise Forest',
                group: 'Western Forest',
                kind: 'friend-area',
                image: 'feature/district/forest.png',
                width: 504,
                height: 552,
                sha256: 'b'.repeat(64),
                source: 'def5678',
                reuses: 'feature/district/forest.png',
            },
            {
                slug: 'mt-blaze',
                name: 'Mt. Blaze',
                group: 'Unique Areas',
                kind: 'boss-arena',
                image: 'feature/zone/mt-blaze.png',
                width: 456,
                height: 300,
                sha256: 'c'.repeat(64),
                source: null,
            },
        ],
    };
}

function answer(body: unknown, status = 200): Response {
    return { ok: status < 400, status, json: async () => body } as Response;
}

function build() {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [{ provide: AssetService, useValue: { getAssetUrl: (p: string) => `https://cdn.test/${p}` } }],
    });
    return { service: TestBed.inject(ZoneManifestService), fetch: fetchMock };
}

describe('ZoneManifestService', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('fetches the manifest once through AssetService, however many callers ask', async () => {
        const { service, fetch } = build();
        fetch.mockResolvedValue(answer(manifest()));

        const [a, b] = await Promise.all([service.entry('wild-plains'), service.imageKey('mt-blaze')]);

        expect(a?.name).toBe('Wild Plains');
        expect(b).toBe('feature/zone/mt-blaze.png');
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(fetch.mock.calls[0][0]).toBe(`https://cdn.test/${ZONE_MANIFEST_PATH}`);
    });

    it('answers the key the manifest states — a district reuse is not a feature/zone key', async () => {
        const { service, fetch } = build();
        fetch.mockResolvedValue(answer(manifest()));

        expect(await service.imageKey('mist-rise-forest')).toBe('feature/district/forest.png');
        expect(await service.imageUrl('mist-rise-forest')).toBe('https://cdn.test/feature/district/forest.png');
    });

    it('answers null for an unknown slug, a 404, a network failure and a malformed file', async () => {
        let { service, fetch } = build();
        fetch.mockResolvedValue(answer(manifest()));
        expect(await service.entry('nowhere')).toBeNull();

        ({ service, fetch } = build());
        fetch.mockResolvedValue(answer(null, 404));
        expect(await service.imageUrl('wild-plains')).toBeNull();

        ({ service, fetch } = build());
        fetch.mockRejectedValue(new Error('offline'));
        expect(await service.load()).toBeNull();

        ({ service, fetch } = build());
        fetch.mockResolvedValue(answer({ ...manifest(), zones: [{ slug: 'x' }] }));
        expect(await service.load()).toBeNull();
    });
});

describe('parseZoneManifest', () => {
    it('accepts what the pipeline writes', () => {
        expect(parseZoneManifest(manifest())?.zones).toHaveLength(3);
    });

    it('rejects a wrong category, a count that disagrees, a duplicate slug and an unknown kind', () => {
        expect(parseZoneManifest({ ...manifest(), category: 'objects' })).toBeNull();
        expect(parseZoneManifest({ ...manifest(), count: 4 })).toBeNull();
        const m = manifest();
        expect(parseZoneManifest({ ...m, zones: [m.zones[0], m.zones[0], m.zones[2]] })).toBeNull();
        expect(parseZoneManifest({ ...m, zones: [{ ...m.zones[0], kind: 'dungeon' }, m.zones[1], m.zones[2]] })).toBeNull();
        expect(parseZoneManifest({ ...m, zones: [{ ...m.zones[0], width: 0 }, m.zones[1], m.zones[2]] })).toBeNull();
    });
});


describe('source-independent zone metadata', () => {
    const metadata = {
        sourceGame: 'explorers', sourceId: 'D01P11A', placeId: 'beach',
        tags: ['beach', 'night'], nameKey: 'zone.beach-night',
        frames: { sheet: 'feature/zone/beach-night-sheet.png', frameW: 256, frameH: 192, count: 4, fps: 8 },
    } as const;

    it('preserves and converts valid metadata without changing legacy capture identity', () => {
        const m = manifest();
        m.zones[0] = { ...m.zones[0], ...metadata };
        const parsed = parseZoneManifest(m)!;
        expect(parsed.zones[0]).toEqual(m.zones[0]);
        expect(registryEntryFor(parsed.zones[0])).toMatchObject({
            source: 'explorers', sourceId: 'D01P11A', placeId: 'beach',
            tags: ['beach', 'night'], nameKey: 'zone.beach-night', frames: metadata.frames,
        });
        expect(parsed.zones[0].source).toBe('abc1234');
    });

    it('keeps reused district keys and explicitly unknown source ids in legacy rows', () => {
        const parsed = parseZoneManifest(manifest())!;
        expect(registryEntryFor(parsed.zones[1]).image).toBe('feature/district/forest.png');
        expect(registryEntryFor(parsed.zones[2]).sourceId).toBeNull();
    });

    it.each([
        { sourceGame: 'unknown' }, { sourceId: '' }, { placeId: '../beach' },
        { tags: ['unknown'] }, { tags: ['beach', 'beach'] }, { tags: 'beach' },
        { nameKey: 5 }, { frames: null },
        { frames: { ...metadata.frames, sheet: 'https://other.test/strip.png' } },
        { frames: { ...metadata.frames, sheet: 'feature/zone/../strip.png' } },
        { frames: { ...metadata.frames, frameW: 0 } },
        { frames: { ...metadata.frames, frameH: 1.5 } },
        { frames: { ...metadata.frames, count: -1 } },
        { frames: { ...metadata.frames, fps: Infinity } },
        { frames: { ...metadata.frames, fps: 0 } },
        { image: 'feature/zone/../strip.png' }, { slug: 'x'.repeat(33) },
        { sha256: 'invalid' },
    ])('rejects invalid metadata for the whole manifest: %j', bad => {
        const m = manifest();
        const raw = { ...m, zones: [{ ...m.zones[0], ...bad }, ...m.zones.slice(1)] };
        expect(parseZoneManifest(raw)).toBeNull();
    });
});
