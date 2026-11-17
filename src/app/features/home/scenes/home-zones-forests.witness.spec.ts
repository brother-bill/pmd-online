import { describe, expect, it } from 'vitest';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { zoneObstacles } from '../../../../testing/home-zone-maps';
import { mapReach } from '../../../../testing/station-reach';
import { rosterBodies } from '../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { getHouse } from '../../../shared/config/home/house-registry';
import { FORESTS } from '../../../shared/config/home-zone-rows/forests';
import type { MapPoint } from '../../../core/scenes/district-kit/district-map';
import { houseSolidBox } from './base-ground';

/**
 * The forest batch's painted witnesses (#2613).
 *
 * `home-map-acceptance.spec.ts` asks every home map the same list — door,
 * porch, prompts, yard, road home — and none of that notices a collision
 * mask that went soft: a mask with the great tree or the pond left walkable
 * passes it as happily as the reviewed one. What a painting HAS is a fact
 * about that one painting, so it is pinned here, point by point:
 *
 * - `hazards`: painted scenery that must stay solid — trunks, stumps, the
 *   fallen log, ponds, cliffs and bank rock. Each point lies inside one of
 *   the map's colliders, and no roster body can stand on it or walk to it
 *   from the arrival.
 * - `ground`: painted ground the walker must keep, so a re-cut cannot
 *   "fix" a hazard by walling off the clearing around it either. Each is
 *   standable from the arrival with the tent and with the house standing.
 *
 * Coordinates are the native painting's px (the review captures and the
 * `--overlay` SVGs are in `docs/handoffs/home-zones-forests/`). A re-cut map
 * that moves a hazard re-picks its point here, with the painting open.
 */

interface Witness extends MapPoint {
    readonly what: string;
}

interface Witnesses {
    readonly hazards: readonly Witness[];
    readonly ground: readonly Witness[];
}

const WITNESSES: Readonly<Record<string, Witnesses>> = {
    'healing-forest': {
        hazards: [
            { x: 240, y: 120, what: 'the great tree\'s root fan' },
            { x: 144, y: 264, what: 'the west pool' },
            { x: 336, y: 264, what: 'the east pool' },
            { x: 176, y: 248, what: 'the west pool\'s bank rock' },
            { x: 88, y: 160, what: 'the west canopy' },
            { x: 400, y: 208, what: 'the east canopy, beyond the road home' },
        ],
        ground: [
            { x: 136, y: 196, what: 'the west wing of the clearing' },
            { x: 296, y: 160, what: 'the grass east of the trunk' },
            { x: 240, y: 312, what: 'the south path between the pools' },
        ],
    },
    'mushroom-forest': {
        hazards: [
            { x: 224, y: 212, what: 'the fallen log' },
            { x: 228, y: 60, what: 'the giant mushroom' },
            { x: 180, y: 300, what: 'a white mushroom of the south ring' },
            { x: 348, y: 274, what: 'a red mushroom of the south ring' },
            { x: 72, y: 216, what: 'the west blue mushroom' },
            { x: 392, y: 216, what: 'the east blue mushroom' },
        ],
        ground: [
            { x: 288, y: 200, what: 'the glade east of the log' },
            { x: 160, y: 176, what: 'the glade north-west of the log' },
            { x: 228, y: 252, what: 'the glade south of the log' },
        ],
    },
    'secretive-forest': {
        hazards: [
            { x: 228, y: 150, what: 'the three stumps' },
            { x: 76, y: 264, what: 'the south-west glowing stump' },
            { x: 380, y: 264, what: 'the south-east glowing stump' },
            { x: 120, y: 296, what: 'the purple undergrowth' },
            { x: 60, y: 104, what: 'the west bough' },
            { x: 228, y: 32, what: 'the web-hung canopy' },
        ],
        ground: [
            { x: 228, y: 200, what: 'the bright ring below the stumps' },
            { x: 300, y: 116, what: 'the north-east ring' },
            { x: 336, y: 232, what: 'the south-east of the clearing' },
            { x: 228, y: 288, what: 'the south of the clearing' },
        ],
    },
    jungle: {
        hazards: [
            { x: 100, y: 104, what: 'the root pool' },
            { x: 228, y: 40, what: 'the great tree' },
            { x: 180, y: 168, what: 'the tall leaf plant below the pool' },
            { x: 132, y: 204, what: 'a fern clump' },
            { x: 96, y: 136, what: 'the west bush' },
            { x: 64, y: 300, what: 'the red jungle flower' },
        ],
        ground: [
            { x: 228, y: 196, what: 'the lawn below the pool' },
            { x: 40, y: 140, what: 'the west lawn' },
            { x: 360, y: 228, what: 'the east lawn' },
        ],
    },
    'mist-rise-forest': {
        hazards: [
            { x: 228, y: 120, what: 'the great stump' },
            { x: 240, y: 208, what: 'its root mass' },
            { x: 80, y: 256, what: 'the west pond' },
            { x: 376, y: 256, what: 'the east pond' },
            { x: 52, y: 148, what: 'the west cut stump' },
            { x: 228, y: 300, what: 'the mist mound' },
        ],
        ground: [
            { x: 80, y: 196, what: 'the west meadow' },
            { x: 360, y: 150, what: 'the north-east meadow' },
            { x: 176, y: 236, what: 'the meadow between the ponds' },
        ],
    },
};

const BODIES = rosterBodies(FRAMES as SpriteFrameSizes);
const STRUCTURES = ['tent', 'house'].map(id => getHouse(id)!);

function station(slug: string, name: string): MapPoint {
    const found = zoneObstacles(slug).stations?.find(point => point.name === name);
    if (!found) throw new Error(`zone-${slug}.json has no '${name}' point`);
    return { x: found.x, y: found.y };
}

describe('the forest homes keep their painted hazards (#2613)', () => {
    it('witnesses every offered forest home with 3–6 hazards and some ground', () => {
        expect(Object.keys(WITNESSES).sort()).toEqual(FORESTS.offered.map(row => row.id as string).sort());
        for (const [slug, { hazards, ground }] of Object.entries(WITNESSES)) {
            expect(hazards.length, slug).toBeGreaterThanOrEqual(3);
            expect(hazards.length, slug).toBeLessThanOrEqual(6);
            expect(ground.length, slug).toBeGreaterThan(0);
        }
    });

    describe.each(Object.keys(WITNESSES))('%s', slug => {
        const { hazards, ground } = WITNESSES[slug];
        const fixture = zoneObstacles(slug);

        it.each(hazards)('$what is inside a collider', hazard => {
            const inside = fixture.colliders.some(collider => collider.kind === 'rect' &&
                hazard.x >= collider.x && hazard.x < collider.x + collider.w &&
                hazard.y >= collider.y && hazard.y < collider.y + collider.h);
            expect(inside, `(${hazard.x},${hazard.y})`).toBe(true);
        });

        describe.each(BODIES)('a walker with the $label', body => {
            const spawn = station(slug, 'spawn');
            const reach = mapReach(fixture, spawn, body.box);

            it.each(hazards)('never stands on or walks into $what', hazard => {
                expect(reach.standable(hazard)).toBe(false);
                expect(reach.walk(spawn, hazard).arrived).toBe(false);
            });

            it.each(STRUCTURES.map(structure => [structure.id, structure] as const))(
                'keeps the painted ground with the %s standing',
                (_, structure) => {
                    const occupied = mapReach(fixture, spawn, body.box, [houseSolidBox(station(slug, 'house'), structure)]);
                    for (const probe of ground) {
                        expect(occupied.standable(probe), `${probe.what} (${probe.x},${probe.y})`).toBe(true);
                    }
                },
            );
        });
    });
});
