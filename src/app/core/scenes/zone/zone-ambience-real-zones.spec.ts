import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { BOSS_ARENAS } from '../../../shared/config/boss-arenas.config';
import { BOSS_ARENA_AMBIENCE } from '../../../shared/config/boss-arena-ambience.config';
import { ZONE_REGISTRY } from '../../../shared/config/zone-registry';
import { selectBiome } from '../district/ambience/biome/biome-selection';
import { parseZoneAmbienceSpec } from '../../../shared/lib/zones/zone-ambience-contract';

const manifest = JSON.parse(readFileSync('docs/reference/zone-paintings/staging/feature/zone/manifest.json', 'utf8')) as {
    zones: { slug: string; width: number; height: number; sha256: string; source: string }[];
};

describe('real boss-zone ambience sidecars', () => {
    it('strictly parses each shipped sidecar against its unchanged native painting provenance and selects its authored biome', () => {
        const expected: Record<string, string> = {
            'mt-thunder': 'sky', 'mt-blaze': 'volcano', 'mt-faraway': 'cave', 'northern-range': 'cave',
            'stormy-sea': 'relic', 'magma-cavern': 'volcano', 'sky-tower': 'sky', 'mt-steel': 'cave',
        };
        expect(Object.keys(BOSS_ARENA_AMBIENCE).sort()).toEqual(Object.keys(expected).sort());
        for (const [slug, biome] of Object.entries(expected)) {
            const record = manifest.zones.find(row => row.slug === slug)!;
            const path = `docs/reference/zone-paintings/staging/feature/zone/${slug}.png`;
            const image = readFileSync(path);
            expect(createHash('sha256').update(image).digest('hex')).toBe(record.sha256);
            expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([record.width, record.height]);

            const input: unknown = JSON.parse(readFileSync(`public/zone-ambience/${slug}.json`, 'utf8'));
            const row = ZONE_REGISTRY.find(candidate => candidate.slug === slug)!;
            expect(row.sourceId).toBe(record.source);
            const parsed = parseZoneAmbienceSpec(input, slug, { width: record.width, height: record.height });
            expect(parsed).toMatchObject({ version: 1, slug, painting: { width: record.width, height: record.height }, water: [], biome });
            expect(selectBiome(row, parsed?.biome)).toMatchObject({ effect: biome });
        }
    });

    it('keeps missing or malformed sidecars from inferring a boss biome and preserves all arena variants', () => {
        expect(BOSS_ARENAS).toEqual({
            'mt-thunder': 'mt-thunder', 'mt-blaze': 'mt-blaze', 'mt-faraway': 'mt-faraway',
            'northern-range': 'northern-range', 'stormy-sea': 'stormy-sea', 'magma-cavern': 'magma-cavern',
            'sky-tower': 'sky-tower', 'mt-steel': 'mt-steel', 'magma-cavern-pit': 'magma-cavern',
            'mt-steel-depths': 'mt-steel', 'northern-range-peak': 'northern-range',
        });
        expect(Object.keys(BOSS_ARENAS)).toHaveLength(11);
        expect(BOSS_ARENAS['magma-cavern-pit']).toBe(BOSS_ARENAS['magma-cavern']);
        expect(BOSS_ARENAS['mt-steel-depths']).toBe(BOSS_ARENAS['mt-steel']);
        expect(BOSS_ARENAS['northern-range-peak']).toBe(BOSS_ARENAS['northern-range']);
        for (const slug of Object.values(BOSS_ARENAS)) {
            if (!slug) continue;
            const row = ZONE_REGISTRY.find(candidate => candidate.slug === slug)!;
            expect(selectBiome(row)).toBeNull();
            expect(parseZoneAmbienceSpec({ version: 1, slug, painting: { width: 1, height: 1 }, water: [], biome: 'volcano' }, slug,
                BOSS_ARENA_AMBIENCE[slug!]?.painting)).toBeNull();
            expect(selectBiome(row, undefined)).toBeNull();
        }
    });
});
