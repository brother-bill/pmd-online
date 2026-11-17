import { describe, expect, it } from 'vitest';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { zoneMapJson, zoneObstacles } from '../../../../testing/home-zone-maps';
import { mapReach } from '../../../../testing/station-reach';
import { rosterBodies } from '../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { SEA } from '../../../shared/config/home-zone-rows/sea';
import { readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import type { MapPoint } from '../../../core/scenes/district-kit/district-map';

/**
 * The sea homes' painted hazards (#2613).
 *
 * `home-map-acceptance.spec.ts` holds these six maps to the list every home
 * passes; what it cannot know is what each painting SHOWS. These are those
 * facts, one painting at a time, read off the reviewed collision
 * (`docs/handoffs/home-zones-sea.md`): each `solid` point is coral, a rock,
 * a ruin, a wreck or a crystal that no roster body may stand on, and each
 * `ground` point is painted seabed beside them that stays walkable — on
 * Serene Sea, a pebble the hue seed made solid and the review gave back.
 *
 * Every one of these paintings is a seabed, and the seabed is the ground, so
 * there is no surface for Whiscash's pier: none of the six has a pond.
 */
interface Witnesses {
    readonly solid: Readonly<Record<string, MapPoint>>;
    readonly ground: Readonly<Record<string, MapPoint>>;
}

const WITNESSES: Readonly<Record<(typeof SEA.offered)[number]['id'], Witnesses>> = {
    'treasure-sea': {
        solid: {
            "the wreck's hull": { x: 120, y: 120 },
            'the hole in the hull': { x: 160, y: 140 },
            'the planks below the hull': { x: 228, y: 184 },
            'the west barrel': { x: 76, y: 280 },
            'the east barrel': { x: 408, y: 104 },
            'the east coral': { x: 456, y: 256 },
            'the south-west coral': { x: 136, y: 292 },
            'the open water above the seabed': { x: 400, y: 24 },
        },
        ground: {
            'the sand': { x: 340, y: 200 },
            "the wreck's shadow on the sand": { x: 120, y: 228 },
        },
    },
    'deep-sea-floor': {
        solid: {
            'the glowing flower': { x: 240, y: 160 },
            'the north-west rock': { x: 60, y: 60 },
            'the north-east rock': { x: 420, y: 60 },
            'the south-west sea plants': { x: 40, y: 310 },
            'the south-east sea plants': { x: 440, y: 310 },
        },
        ground: {
            'the rings of light below the flower': { x: 240, y: 240 },
            'the floor between the rocks': { x: 232, y: 64 },
        },
    },
    'bountiful-sea': {
        solid: {
            'the middle shell house': { x: 228, y: 50 },
            'the west shell house': { x: 16, y: 104 },
            'the west rock pile': { x: 90, y: 80 },
            'the east rock pile': { x: 366, y: 80 },
            'the west boulder': { x: 145, y: 128 },
            'the east boulder': { x: 311, y: 128 },
            'the south-west slab': { x: 40, y: 216 },
            'the south-east slab': { x: 416, y: 216 },
        },
        ground: {
            'the spiral floor': { x: 228, y: 200 },
            'the west lagoon': { x: 60, y: 148 },
        },
    },
    'serene-sea': {
        solid: {
            'the temple stairs': { x: 264, y: 40 },
            'the north-west coral mound': { x: 100, y: 40 },
            'the west coral mound': { x: 40, y: 230 },
            'the east coral mound': { x: 490, y: 230 },
            'the middle coral bed': { x: 330, y: 180 },
            'the south coral bed': { x: 205, y: 300 },
            'the west anemone': { x: 156, y: 184 },
            'the fallen column by the road home': { x: 412, y: 140 },
            'the fallen column in the south-east': { x: 400, y: 336 },
        },
        ground: {
            'the open seabed': { x: 300, y: 120 },
            'a pebble below the coral bed': { x: 296, y: 219 },
        },
    },
    'deep-sea-current': {
        solid: {
            'the pedestal': { x: 229, y: 130 },
            "the pedestal's neck": { x: 229, y: 180 },
            'the north-west lamp': { x: 132, y: 128 },
            'the north-east lamp': { x: 324, y: 128 },
            'the south-west lamp': { x: 84, y: 224 },
            'the south-east lamp': { x: 372, y: 224 },
            'the dark water outside the ring': { x: 228, y: 20 },
            'the south-west current band': { x: 16, y: 290 },
        },
        ground: {
            'the current below the pedestal': { x: 229, y: 250 },
            'a current line across the floor': { x: 119, y: 192 },
        },
    },
    'seafloor-cave': {
        solid: {
            'the west crystal wall': { x: 50, y: 150 },
            'the east crystal wall': { x: 310, y: 150 },
            'the crystal crown': { x: 180, y: 30 },
            'the small west crystal': { x: 109, y: 200 },
            'the small east crystal': { x: 251, y: 200 },
        },
        ground: {
            'the seal': { x: 180, y: 104 },
            'the brick floor': { x: 180, y: 272 },
        },
    },
};

const BODIES = rosterBodies(FRAMES as SpriteFrameSizes);

describe('sea home witnesses (#2613)', () => {
    it('witnesses every home the batch offers, and only those', () => {
        expect(Object.keys(WITNESSES).sort()).toEqual(SEA.offered.map(row => row.id).sort());
    });

    describe.each(SEA.offered.map(row => row.id))('%s', slug => {
        it('is a seabed, so authors no pond', () => {
            const row = SEA.offered.find(home => home.id === slug)!;
            expect(row.water).toBe(false);
            expect(readDistrictMap(zoneMapJson(slug)).anchors.has('pond')).toBe(false);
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
        });
    });
});
