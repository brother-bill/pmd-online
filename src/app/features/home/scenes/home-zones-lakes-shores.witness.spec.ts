import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { zoneMapJson, zoneObstacles, zonePainting } from '../../../../testing/home-zone-maps';
import { mapReach } from '../../../../testing/station-reach';
import type { PromptTarget } from '../../../../testing/station-reach';
import { rosterBodies } from '../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { LAKES_SHORES } from '../../../shared/config/home-zone-rows/lakes-shores';
import { decodePng } from '../../../shared/lib/wardrobe/wardrobe-art';
import { isWaterPixel } from '../../../core/scenes/district-kit/district-water-mask';
import type { WaterMaskSpec } from '../../../core/scenes/district-kit/district-water-mask';
import { readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import type { MapPoint } from '../../../core/scenes/district-kit/district-map';

/**
 * The lake and shore homes' painted-hazard witnesses (#2613).
 *
 * `home-map-acceptance.spec.ts` asks every home map the same list (spawn,
 * road home, prompts, porch, a tier-one yard with the tent and the house).
 * What it cannot know is what each painting SHOWS, so this file names, per
 * map, points read off the native painting (`docs/reference/zone-paintings/
 * staging/feature/zone/<slug>.png`, pinned by hash):
 *
 * - `water`: painted water. The pixel is water by the zone's own colour
 *   rule, the point is inside a collider (water is always solid) and no
 *   walker can stand there. The `pond` point is the first of them: a home
 *   has a pond only where it looks out over real water.
 * - `scenery`: a painted obstacle (a rock, a pineapple hut, an ice face or a
 *   floe with no way onto it) that must stay unreachable.
 * - `ground`: dry ground the walker reaches from the arrival.
 *
 * The collision is `author:zone-collision`'s seed reviewed by hand; the
 * handoff (`docs/handoffs/home-zones-lakes-shores.md`) lists every cell the
 * review changed and why.
 */

interface Witnesses {
    readonly slug: string;
    readonly sha256: string;
    /** What painted water looks like on this painting, for `isWaterPixel`. */
    readonly paintedWater: WaterMaskSpec;
    readonly water: readonly MapPoint[];
    readonly scenery: readonly MapPoint[];
    readonly ground: readonly MapPoint[];
}

const WITNESSES: readonly Witnesses[] = [
    {
        slug: 'shallow-beach',
        sha256: '3d6711e8ca9c0c847fd304b1f058cc41c1d7583eac76f660a40418df8aa7fc9c',
        // The surf's first pale band through the open sea; the sand is hue 60.
        paintedWater: { hue: [125, 170], minSaturation: 0.4, minLightness: 0.55, maxLightness: 0.9, erode: 0, minRegionPx: 1 },
        water: [{ x: 216, y: 232 }, { x: 100, y: 250 }, { x: 440, y: 240 }, { x: 276, y: 270 }],
        scenery: [
            // three of the four pineapple huts
            { x: 70, y: 120 }, { x: 150, y: 40 }, { x: 410, y: 40 },
            // the dark rocks on the sand
            { x: 130, y: 104 }, { x: 300, y: 80 }, { x: 104, y: 172 },
        ],
        ground: [{ x: 276, y: 150 }, { x: 150, y: 170 }, { x: 420, y: 170 }, { x: 520, y: 150 }],
    },
    {
        slug: 'ice-floe-beach',
        sha256: 'c8f57bd264da6842f55363fb72d99ef4a98d2f00610494cd5b0848bf7406f28b',
        // The open sea between the floes; the ice is the same hue but pale and grey.
        paintedWater: { hue: [195, 220], minSaturation: 0.6, minLightness: 0.2, maxLightness: 0.5, erode: 0, minRegionPx: 1 },
        water: [{ x: 312, y: 176 }, { x: 360, y: 200 }, { x: 100, y: 40 }, { x: 60, y: 120 }],
        scenery: [
            // floes with open water all round them
            { x: 30, y: 240 }, { x: 400, y: 280 }, { x: 345, y: 140 },
            // the raised spur on the home floe's west side, and the berg's face
            { x: 120, y: 160 }, { x: 300, y: 20 },
        ],
        ground: [{ x: 220, y: 150 }, { x: 236, y: 256 }, { x: 300, y: 76 }],
    },
];

const BODIES = rosterBodies(FRAMES as SpriteFrameSizes);

function painting(slug: string): { bytes: Buffer; image: ReturnType<typeof decodePng> } {
    const relative = `docs/reference/zone-paintings/staging/feature/zone/${slug}.png`;
    const path = ['.', 'apps/pmd-online'].map(base => join(process.cwd(), base, relative)).find(existsSync);
    if (!path) throw new Error(`${relative} not found from ${process.cwd()}`);
    const bytes = readFileSync(path);
    return { bytes, image: decodePng(bytes, input => new Uint8Array(inflateSync(input))) };
}

function station(slug: string, name: string): MapPoint {
    const found = readDistrictMap(zoneMapJson(slug)).anchors.get(name);
    if (!found) throw new Error(`zone-${slug}.json has no '${name}' point`);
    return found;
}

describe('the lake and shore homes stand on what their paintings show (#2613)', () => {
    it('offers exactly the witnessed maps, each with a pond', () => {
        expect(LAKES_SHORES.offered.map(row => row.id).sort()).toEqual(WITNESSES.map(zone => zone.slug).sort());
        for (const row of LAKES_SHORES.offered) expect(row.water, row.id).toBe(true);
    });

    describe.each(WITNESSES)('$slug', zone => {
        const { bytes, image } = painting(zone.slug);
        const map = readDistrictMap(zoneMapJson(zone.slug));
        const fixture = zoneObstacles(zone.slug);
        const spawn = station(zone.slug, 'spawn');
        const water = (point: MapPoint): boolean => {
            const i = (point.y * image.width + point.x) * 4;
            return isWaterPixel(image.data[i], image.data[i + 1], image.data[i + 2], zone.paintedWater);
        };
        const solid = (point: MapPoint): boolean => fixture.colliders.some(collider => collider.kind === 'rect' &&
            point.x >= collider.x && point.x < collider.x + collider.w &&
            point.y >= collider.y && point.y < collider.y + collider.h);

        it('reads the pinned native painting', () => {
            expect(createHash('sha256').update(bytes).digest('hex')).toBe(zone.sha256);
            expect(zonePainting(zone.slug)?.sha256).toBe(zone.sha256);
            expect([image.width, image.height]).toEqual([map.widthPx, map.heightPx]);
        });

        it('authors the home points, one road east, and a pond on painted water', () => {
            expect(map.stations.map(point => point.name).sort()).toEqual(['house', 'pond', 'sign', 'spawn']);
            // A zone visit leaves by `square`; it is the home's road, rect for rect.
            expect([...map.exits.keys()].sort()).toEqual(['hub', 'square']);
            const exit = map.exits.get('hub')!;
            expect(map.exits.get('square')).toEqual(exit);
            expect(spawn.x + 8, 'the arrival stands west of the road').toBeLessThan(exit.x);
            expect(station(zone.slug, 'pond')).toEqual(zone.water[0]);
        });

        it('names water the painting paints, and keeps every cell of it solid', () => {
            for (const point of zone.water) {
                expect(water(point), `${JSON.stringify(point)} painted water`).toBe(true);
                expect(solid(point), `${JSON.stringify(point)} collider`).toBe(true);
            }
            for (const point of [...zone.scenery, ...zone.ground]) {
                expect(water(point), `${JSON.stringify(point)} is not water`).toBe(false);
            }
        });

        describe.each(BODIES)('a walker with the $label', body => {
            const reach = mapReach(fixture, spawn, body.box);

            it('reaches the witnessed ground and none of the water or scenery', () => {
                for (const point of zone.ground) expect(reach.standable(point), JSON.stringify(point)).toBe(true);
                for (const point of [...zone.water, ...zone.scenery]) {
                    expect(reach.standable(point), JSON.stringify(point)).toBe(false);
                }
            });

            it('looks out over the pond from the shore', () => {
                const targets: PromptTarget[] = ['house', 'sign', 'pond'].map(key => ({ key, ...station(zone.slug, key) }));
                const spot = reach.promptSpot('pond', targets);
                expect(spot).not.toBeNull();
                expect(reach.standable(spot!)).toBe(true);
                expect(water(station(zone.slug, 'pond'))).toBe(true);
            });
        });
    });
});
