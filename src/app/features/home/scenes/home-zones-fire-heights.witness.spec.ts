import { describe, expect, it } from 'vitest';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { zoneObstacles } from '../../../../testing/home-zone-maps';
import { mapReach } from '../../../../testing/station-reach';
import { rosterBodies } from '../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../testing/sprite-frames';
import type { MapPoint } from '../../../core/scenes/district-kit/district-map';

/**
 * The painted hazards of the volcano and high-ground friend areas (#2613),
 * held solid (`records/handoffs/home-zones-fire-heights.md`). Authored in
 * 2026-10 for a base to stand on; since 2026-11-05 Friend Areas only (doc
 * 65), walked by the zone scene. Each map names here the
 * places a walker must never stand — lava, a vent, a cliff edge, a boulder,
 * a standing stone — and a few it must, so a re-cut collision layer that
 * opens a hazard, or seals the ground it was cut around, fails by name.
 *
 * A hazard witness must be INSIDE an authored collider, not merely cut off
 * from the spawn: an unreachable lava pool with no collider over it would
 * pass a flood and still be a hole the moment a route reached it.
 */

interface Witness {
    readonly what: string;
    readonly at: MapPoint;
}

interface ZoneWitnesses {
    readonly solid: readonly Witness[];
    readonly ground: readonly Witness[];
}

const WITNESSES: Readonly<Record<string, ZoneWitnesses>> = {
    crater: {
        solid: [
            { what: 'the glowing vent at the crater\'s heart', at: { x: 228, y: 164 } },
            { what: 'the west lava pool', at: { x: 16, y: 212 } },
            { what: 'the east lava pool', at: { x: 440, y: 212 } },
            { what: 'the south-west lava spill', at: { x: 184, y: 300 } },
            { what: 'the south-east lava spill', at: { x: 272, y: 300 } },
            { what: 'the vent under the north rim', at: { x: 192, y: 62 } },
            { what: 'the north-west boulders', at: { x: 40, y: 100 } },
            { what: 'the south-east boulders', at: { x: 420, y: 264 } },
            { what: 'the spires on the crater wall', at: { x: 228, y: 24 } },
        ],
        ground: [
            { what: 'the crater floor by the road', at: { x: 400, y: 160 } },
            { what: 'the red-hot rings', at: { x: 300, y: 232 } },
            { what: 'the west floor', at: { x: 40, y: 168 } },
        ],
    },
    'mt-moonview': {
        solid: [
            { what: 'the hollow in the hilltop', at: { x: 232, y: 200 } },
            { what: 'the hollow\'s lip', at: { x: 264, y: 168 } },
            { what: 'the cliff edge above the dark range', at: { x: 336, y: 152 } },
            { what: 'the south-east slope', at: { x: 392, y: 296 } },
            { what: 'the west slope under the pines', at: { x: 40, y: 272 } },
            { what: 'the pine by the west terrace', at: { x: 136, y: 240 } },
            { what: 'the T-shaped standing stone', at: { x: 118, y: 64 } },
            { what: 'the stone table', at: { x: 124, y: 100 } },
            { what: 'the night sky', at: { x: 400, y: 40 } },
        ],
        ground: [
            { what: 'the stone slab by the road', at: { x: 336, y: 256 } },
            { what: 'the terraces', at: { x: 160, y: 168 } },
            { what: 'the upper meadow', at: { x: 216, y: 104 } },
            { what: 'the slope below the house', at: { x: 256, y: 312 } },
        ],
    },
};

const BODIES = rosterBodies(FRAMES as SpriteFrameSizes);

function inCollider(slug: string, at: MapPoint): boolean {
    return zoneObstacles(slug).colliders.some(collider => collider.kind === 'rect'
        ? at.x >= collider.x && at.x < collider.x + collider.w && at.y >= collider.y && at.y < collider.y + collider.h
        : Math.hypot(at.x - collider.cx, at.y - collider.cy) < collider.r);
}

describe('fire-heights friend areas keep their painted hazards solid (#2613)', () => {
    describe.each(Object.keys(WITNESSES))('%s', slug => {
        const witnesses = WITNESSES[slug];
        const spawn = zoneObstacles(slug).stations!.find(station => station.name === 'spawn')!;

        it.each(witnesses.solid.map(witness => [witness.what, witness.at] as const))('%s is inside the collision', (_what, at) => {
            expect(inCollider(slug, at)).toBe(true);
        });

        describe.each(BODIES)('a walker with the $label', body => {
            const reach = mapReach(zoneObstacles(slug), spawn, body.box);

            it.each(witnesses.solid.map(witness => [witness.what, witness.at] as const))('never stands on %s', (_what, at) => {
                expect(reach.standable(at)).toBe(false);
            });

            it.each(witnesses.ground.map(witness => [witness.what, witness.at] as const))('walks onto %s', (_what, at) => {
                expect(reach.standable(at)).toBe(true);
            });
        });
    });
});
