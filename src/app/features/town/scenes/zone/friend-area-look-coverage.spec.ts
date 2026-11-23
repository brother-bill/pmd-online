import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ZONE_REGISTRY, type ZoneTag } from '../../../../shared/config/zones/zone-registry';
import { FRIEND_AREA_SLUGS } from '../../../../shared/lib/camp-housing/camps.config';
import { parseZoneAmbienceSpec, ZONE_MOODS } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import ZONE_MANIFEST from '../../../../../testing/fixtures/zone-manifest.json';
import { RESCUE_ZONE_COUNT } from '../../../../../testing/zone-pixels/zone-art-pins';

/**
 * Every Friend Area has a look (parent #4613): all 57 `FRIEND_AREA_SLUGS`
 * (the audit's old `CAMP_SLUGS`) ship a sidecar in `public/zone-ambience/`
 * that the strict v1 parser takes as written, against the painting's size in
 * the zone manifest, with an AUTHORED mood (never `zoneMoodFor`'s guess from
 * the tags) and at least one light the night lays: a painted light, a lamp
 * or a lava glow. A volcano area has lava; a water area has water regions.
 *
 * The per-group specs hold what each sidecar draws against its decoded
 * painting (`zone-night-real-zones.spec.ts`, `zone-water-real-zones.spec.ts`,
 * `zone-ambience-budget.spec.ts` and the rest); this one only says that no
 * area was left out. A new Friend Area fails it until it has its sidecar.
 *
 * "Water" is the tags whose painting has open water at its surface: pond,
 * lake, river, swamp and beach. Not `sea`: the five sea areas stand on the
 * seabed, their lagoons and hollows painted as seabed in shade (doc 61, the
 * sea sidecars), so the water is all around and none of it is a region.
 * Not `island`: Final Island floats in a void.
 */

/** The Rescue Team rows of the zone manifest (the staged painting manifest, row for row). */
const PAINTINGS = new Map(ZONE_MANIFEST.zones.slice(0, RESCUE_ZONE_COUNT).map(zone => [zone.slug, { width: zone.width, height: zone.height }]));
const WATER_TAGS: readonly ZoneTag[] = ['pond', 'lake', 'river', 'swamp', 'beach'];

interface Area {
    slug: string;
    tags: readonly ZoneTag[];
    raw: Record<string, unknown> | null;
}

const AREAS: readonly Area[] = FRIEND_AREA_SLUGS.map(slug => {
    const path = `public/zone-ambience/${slug}.json`;
    return {
        slug,
        tags: ZONE_REGISTRY.find(row => row.slug === slug)?.tags ?? [],
        raw: existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown> : null,
    };
});
const volcano = AREAS.filter(area => area.tags.includes('volcano'));
const water = AREAS.filter(area => area.tags.some(tag => WATER_TAGS.includes(tag)));

describe('Friend Area look coverage', () => {
    it('covers the 57 Friend Areas, each a registry friend area with a painting in the manifest', () => {
        expect(FRIEND_AREA_SLUGS).toHaveLength(57);
        for (const slug of FRIEND_AREA_SLUGS) {
            expect(ZONE_REGISTRY.find(row => row.slug === slug)?.kind, slug).toBe('friend-area');
            expect(PAINTINGS.has(slug), `${slug} painting in the zone manifest`).toBe(true);
        }
        // The two rules below are not empty.
        expect(volcano.map(area => area.slug).sort()).toEqual(['crater', 'scorched-plains', 'volcanic-pit']);
        expect(water.map(area => area.slug).sort()).toEqual([
            'ice-floe-beach', 'mystic-lake', 'peanut-swamp', 'poison-swamp', 'rub-a-dub-river',
            'shallow-beach', 'tadpole-pond', 'turtleshell-pond', 'waterfall-lake',
        ]);
    });

    describe.each(AREAS)('$slug', area => {
        it('ships a sidecar the strict parser takes as written, on its own painting', () => {
            expect(area.raw, `public/zone-ambience/${area.slug}.json`).not.toBeNull();
            const spec = parseZoneAmbienceSpec(area.raw, area.slug, PAINTINGS.get(area.slug));
            expect(spec, `${area.slug} parses strictly against its painting`).not.toBeNull();
            expect(spec).toStrictEqual(area.raw);
        });

        it('authors its mood and lays at least one night light', () => {
            const spec = parseZoneAmbienceSpec(area.raw, area.slug, PAINTINGS.get(area.slug))!;
            expect(area.raw && 'mood' in area.raw, `${area.slug} has an explicit mood`).toBe(true);
            expect(ZONE_MOODS).toContain(spec.mood);
            const sources = (spec.lights?.length ?? 0) + (spec.lamps?.length ?? 0) + (spec.lava?.length ?? 0);
            expect(sources, `${area.slug}: lights + lamps + lava`).toBeGreaterThan(0);
        });

        if (volcano.includes(area)) {
            it('has lava', () => {
                expect(parseZoneAmbienceSpec(area.raw, area.slug, PAINTINGS.get(area.slug))!.lava?.length ?? 0).toBeGreaterThan(0);
            });
        }

        if (water.includes(area)) {
            it('has water regions', () => {
                expect(parseZoneAmbienceSpec(area.raw, area.slug, PAINTINGS.get(area.slug))!.water.length).toBeGreaterThan(0);
            });
        }
    });
});
