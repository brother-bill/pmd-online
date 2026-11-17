import { describe, expect, it } from 'vitest';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { zoneMapJson, zoneObstacles } from '../../../../testing/home-zone-maps';
import { mapReach } from '../../../../testing/station-reach';
import { rosterBodies } from '../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { PLAINS_BADLANDS } from '../../../shared/config/home-zone-rows/plains-badlands';
import { readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import type { MapPoint } from '../../../core/scenes/district-kit/district-map';

/**
 * The plains and badlands homes' painted hazards (#2613).
 *
 * `home-map-acceptance.spec.ts` holds these five maps to the list every home
 * passes; what it cannot know is what each painting SHOWS. These are those
 * facts, one painting at a time, read off the reviewed collision
 * (`docs/handoffs/home-zones-plains-badlands.md`): each `solid` point is a
 * stone, a tree, a cliff or a quicksand pit that no roster body may stand
 * on, and each `ground` point is painted ground beside them that stays
 * walkable — on Ravaged Field and Thunder Meadow, ground the hue seed lost
 * (a track the colour of the rock shelves, grass darker than its band) and
 * the review gave back. None of the five paints water, so none has a pond.
 */
interface Witnesses {
    readonly solid: Readonly<Record<string, MapPoint>>;
    readonly ground: Readonly<Record<string, MapPoint>>;
}

const WITNESSES: Readonly<Record<(typeof PLAINS_BADLANDS.offered)[number]['id'], Witnesses>> = {
    'sacred-field': {
        solid: {
            'the tall rock at the head of the ring': { x: 240, y: 92 },
            'the west standing stone': { x: 164, y: 92 },
            'the south-west stone of the ring': { x: 208, y: 136 },
            'the south-east stone of the ring': { x: 272, y: 136 },
            'the foreground boulder': { x: 240, y: 292 },
            'the west cliff': { x: 16, y: 128 },
            'the horizon': { x: 120, y: 64 },
        },
        ground: {
            'the grass in front of the stone ring': { x: 240, y: 168 },
        },
    },
    'wild-plains': {
        solid: {
            'the rock heap': { x: 228, y: 228 },
            'the top of the rock heap': { x: 228, y: 210 },
            'the green hills': { x: 100, y: 88 },
            'the west tree clump': { x: 20, y: 112 },
        },
        ground: {
            'the meadow in front of the heap': { x: 228, y: 288 },
        },
    },
    'ravaged-field': {
        solid: {
            'the cracked boulder at the foot of the track': { x: 224, y: 292 },
            'the west tree stump': { x: 112, y: 100 },
            'the east tree stump': { x: 368, y: 60 },
            'the east dead tree': { x: 440, y: 140 },
            'the west dead tree': { x: 24, y: 180 },
            'the south-west rock shelf': { x: 48, y: 264 },
            'the south-east rock shelf': { x: 420, y: 260 },
            'the north rock shelf': { x: 160, y: 16 },
        },
        ground: {
            'the dusty track': { x: 240, y: 120 },
            'the track beside the boulder': { x: 280, y: 288 },
            'the bare patch in the west grass': { x: 148, y: 136 },
        },
    },
    'thunder-meadow': {
        solid: {
            'the dead tree': { x: 228, y: 244 },
            'the crack across the north path': { x: 228, y: 132 },
            'the west boulder': { x: 48, y: 200 },
            'the east boulder': { x: 407, y: 200 },
            'a west mesa pillar': { x: 88, y: 136 },
            'the west cliff mound': { x: 80, y: 304 },
            'the east cliff mound': { x: 376, y: 304 },
            'the storm sky': { x: 228, y: 64 },
        },
        ground: {
            'the plateau below the west boulder': { x: 56, y: 236 },
            'the path south of the tree': { x: 228, y: 300 },
        },
    },
    'furnace-desert': {
        solid: {
            'the glowing sinkhole': { x: 228, y: 192 },
            'the ripple pit behind it': { x: 276, y: 124 },
            'the west rock wall': { x: 40, y: 160 },
            'the east rock wall': { x: 416, y: 160 },
            'the west spire': { x: 170, y: 304 },
            'the east spire': { x: 286, y: 304 },
            'the south-west boulder': { x: 60, y: 312 },
            'the sky': { x: 228, y: 48 },
        },
        ground: {
            'the sand south of the sinkhole': { x: 228, y: 248 },
        },
    },
};

const BODIES = rosterBodies(FRAMES as SpriteFrameSizes);

describe('plains and badlands home witnesses (#2613)', () => {
    it('witnesses every home the batch offers, and only those', () => {
        expect(Object.keys(WITNESSES).sort()).toEqual(PLAINS_BADLANDS.offered.map(row => row.id).sort());
    });

    describe.each(PLAINS_BADLANDS.offered.map(row => row.id))('%s', slug => {
        it('paints no water, so authors no pond', () => {
            const row = PLAINS_BADLANDS.offered.find(home => home.id === slug)!;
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
