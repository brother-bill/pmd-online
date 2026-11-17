import { describe, expect, it } from 'vitest';
import { parseZoneManifest, type ZoneManifest } from '../../../../shared/config/zones/zone-manifest';
import { registryEntryFor } from '../../../../shared/config/zones/zone-contract';

/**
 * The zone manifest's reader and the registry row it converts to: what the
 * pipeline writes is accepted, every malformed field rejects the whole file.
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
