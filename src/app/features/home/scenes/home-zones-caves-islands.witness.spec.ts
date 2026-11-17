import { describe, expect, it } from 'vitest';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { zoneMapJson, zoneObstacles } from '../../../../testing/home-zone-maps';
import { STATION_RADIUS, mapReach } from '../../../../testing/station-reach';
import { rosterBodies } from '../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { CAVES_ISLANDS } from '../../../shared/config/home-zone-rows/caves-islands';
import { readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import type { MapPoint } from '../../../core/scenes/district-kit/district-map';

/**
 * The cave and island homes' painted hazards (#2613).
 *
 * `home-map-acceptance.spec.ts` holds these six maps to the list every home
 * passes; what it cannot know is what each painting SHOWS. These are those
 * facts, one painting at a time, read off the reviewed collision
 * (`docs/handoffs/home-zones-caves-islands.md`): each `solid` point is a
 * crystal, a pillar, a shrine, a chasm or open water that no roster body may
 * stand on, and each `ground` point is painted ground beside them that stays
 * walkable — stairs, a tile bridge, a walkway the hue seed lost and the
 * review gave back.
 *
 * The islands carry sea, but only Southern Island has a standable shore: its
 * beach. That is the one `pond`, and `SHORES` names the water it faces.
 */
interface Witnesses {
    readonly solid: Readonly<Record<string, MapPoint>>;
    readonly ground: Readonly<Record<string, MapPoint>>;
}

type Slug = (typeof CAVES_ISLANDS.offered)[number]['id'];

const WITNESSES: Readonly<Record<Slug, Witnesses>> = {
    'echo-cave': {
        solid: {
            'the teal pool in the west crevice': { x: 112, y: 220 },
            'the teal pool in the east crevice': { x: 392, y: 220 },
            'the west foreground mound': { x: 24, y: 320 },
            'the east foreground mound': { x: 480, y: 320 },
            'the stalactites': { x: 250, y: 40 },
            'the pool below the west arm': { x: 88, y: 300 },
        },
        ground: {
            'the glowing ring': { x: 248, y: 240 },
            'the west steps': { x: 160, y: 264 },
            'the east steps': { x: 344, y: 264 },
            'the west arm': { x: 96, y: 250 },
            'the raised dais': { x: 248, y: 104 },
        },
    },
    'cryptic-cave': {
        solid: {
            'the chasm west of the path': { x: 120, y: 200 },
            'the chasm east of the path': { x: 240, y: 200 },
            'the crystal cluster behind the platform': { x: 140, y: 60 },
            'the east crystal spur': { x: 236, y: 240 },
            'the west crystal shard': { x: 136, y: 288 },
        },
        ground: {
            'the path': { x: 184, y: 200 },
            'the lower slab': { x: 184, y: 288 },
        },
    },
    'legendary-island': {
        solid: {
            'the lava on the volcano': { x: 40, y: 64 },
            'the summit shrine': { x: 240, y: 100 },
            'the west shrine': { x: 56, y: 144 },
            'the east shrine': { x: 430, y: 140 },
            'the sea under the bridge': { x: 200, y: 240 },
            'the cliff below the summit plaza': { x: 200, y: 170 },
        },
        ground: {
            'the bridge': { x: 160, y: 196 },
            'the south tiles of the cross': { x: 240, y: 236 },
            'the east meadow': { x: 392, y: 172 },
            'the west ledge': { x: 80, y: 176 },
        },
    },
    'southern-island': {
        solid: {
            'the standing column': { x: 140, y: 150 },
            'the fallen column': { x: 208, y: 164 },
            'the boulder': { x: 336, y: 156 },
            'the beach rock': { x: 128, y: 248 },
            'the open sea': { x: 40, y: 40 },
            'the shallows west of the beach': { x: 64, y: 236 },
        },
        ground: {
            'the beach': { x: 176, y: 236 },
            'the grass steps': { x: 228, y: 216 },
            'the plateau': { x: 272, y: 176 },
        },
    },
    'final-island': {
        solid: {
            'the stone dais': { x: 212, y: 88 },
            'a west spire': { x: 150, y: 164 },
            'an east spire': { x: 284, y: 164 },
            'the rock rim': { x: 330, y: 40 },
            'the void': { x: 420, y: 280 },
            'a floating islet': { x: 40, y: 180 },
        },
        ground: {
            'the meadow': { x: 260, y: 112 },
            'the path south': { x: 212, y: 240 },
        },
    },
    'enclosed-island': {
        solid: {
            'the whirlpool': { x: 100, y: 150 },
            'the ice ring': { x: 40, y: 200 },
            'the west pillars': { x: 128, y: 200 },
            'the east pillars': { x: 260, y: 200 },
            'the back crags': { x: 200, y: 72 },
        },
        ground: {
            'the plateau': { x: 200, y: 136 },
            'the walkway': { x: 192, y: 248 },
        },
    },
};

/** The painted water each pond faces: open, unstandable, and within walk-up reach of the pond. */
const SHORES: Readonly<Partial<Record<Slug, MapPoint>>> = {
    'southern-island': { x: 88, y: 236 },
};

const BODIES = rosterBodies(FRAMES as SpriteFrameSizes);

describe('cave and island home witnesses (#2613)', () => {
    it('witnesses every home the batch offers, and only those', () => {
        expect(Object.keys(WITNESSES).sort()).toEqual(CAVES_ISLANDS.offered.map(row => row.id).sort());
    });

    describe.each(CAVES_ISLANDS.offered.map(row => row.id))('%s', slug => {
        const row = CAVES_ISLANDS.offered.find(home => home.id === slug)!;
        const pond = readDistrictMap(zoneMapJson(slug)).anchors.get('pond');

        it('authors a pond only where it says it has water, on a shore facing painted water', () => {
            expect(!!pond, 'a pond point').toBe(row.water);
            expect(!!SHORES[slug], 'a named shore').toBe(row.water);
            if (!pond) return;
            const water = SHORES[slug]!;
            expect(Math.hypot(water.x - pond.x, water.y - pond.y)).toBeLessThan(STATION_RADIUS);
        });

        describe.each(BODIES)('a walker with the $label', body => {
            const fixture = zoneObstacles(slug);
            const spawn = fixture.stations!.find(station => station.name === 'spawn')!;
            const reach = mapReach(fixture, spawn, body.box);

            it.each(Object.entries(WITNESSES[slug].solid))('never stands on %s', (_, point) => {
                expect(reach.standable(point)).toBe(false);
            });

            it.each(Object.entries(WITNESSES[slug].ground))('walks to %s', (_, point) => {
                expect(reach.standable(point)).toBe(true);
            });

            it.runIf(row.water)('never stands in the water the pond faces', () => {
                expect(reach.standable(SHORES[slug]!)).toBe(false);
            });
        });
    });
});
