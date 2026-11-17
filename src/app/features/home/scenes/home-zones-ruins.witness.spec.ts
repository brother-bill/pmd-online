import { describe, expect, it } from 'vitest';
import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { zoneObstacles } from '../../../../testing/home-zone-maps';
import { mapReach } from '../../../../testing/station-reach';
import { rosterBodies } from '../../../../testing/sprite-frames';
import type { SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { RUINS } from '../../../shared/config/home-zone-rows/ruins';
import type { MapPoint } from '../../../core/scenes/district-kit/district-map';

/**
 * The ruins batch's painted-hazard witnesses (#2613).
 *
 * `home-map-acceptance.spec.ts` asks every home map the same questions; what
 * it cannot know is what each PAINTING shows. These are those facts, one
 * table per chamber: scenery a walker must never stand in (`solid`), and
 * painted floor the collision must not have sealed off (`open`). Each point
 * is a sprite position, as `mapReach` takes it, so the body it stands for is
 * the 16px box from (x - 8, y) to (x + 8, y + 16).
 *
 * The coordinates were read off the paintings at native size; the overlays
 * that show them are in `docs/handoffs/home-zones-ruins.md`.
 */

interface Witnesses {
    readonly solid: Readonly<Record<string, MapPoint>>;
    readonly open: Readonly<Record<string, MapPoint>>;
}

const WITNESSES: Readonly<Record<(typeof RUINS.offered)[number]['id'], Witnesses>> = {
    'ancient-ruins': {
        solid: {
            'the facade above the ledge': { x: 240, y: 48 },
            'the west gate': { x: 132, y: 224 },
            'the east gate': { x: 348, y: 224 },
            'the west stair': { x: 136, y: 152 },
            'the east stair': { x: 344, y: 152 },
            'the south-west boulder': { x: 64, y: 264 },
            'the south-east boulder': { x: 416, y: 264 },
            'the west colonnade': { x: 24, y: 160 },
            'the east colonnade': { x: 456, y: 160 },
            'the vines below the south-west floor': { x: 120, y: 296 },
        },
        open: {
            'the ledge under the facade': { x: 240, y: 96 },
            'the west brick walk': { x: 76, y: 160 },
            'the plaza': { x: 240, y: 184 },
        },
    },
    'aged-chamber-an': {
        solid: {
            'the altar slab': { x: 240, y: 56 },
            'the west side stair': { x: 104, y: 144 },
            'the east side stair': { x: 376, y: 144 },
            'the dais wall west of the stair': { x: 176, y: 208 },
            'the dais wall east of the stair': { x: 304, y: 208 },
            'the rubble on the west wall': { x: 24, y: 120 },
            'the rubble on the east wall': { x: 456, y: 120 },
        },
        open: {
            'the glyph on the dais': { x: 240, y: 152 },
            'the central stair': { x: 240, y: 224 },
            'the west side floor': { x: 64, y: 160 },
            // A chipped tile, not a hole: ten pixels of floor damage stays walkable.
            'the chipped tile by the road home': { x: 400, y: 216 },
        },
    },
    'aged-chamber-o': {
        solid: {
            'the altar slab': { x: 240, y: 56 },
            'the west side stair': { x: 104, y: 144 },
            'the east side stair': { x: 376, y: 144 },
            'the dais wall west of the stair': { x: 176, y: 208 },
            'the dais wall east of the stair': { x: 304, y: 208 },
            'the rubble on the west wall': { x: 24, y: 120 },
            'the rubble on the east wall': { x: 456, y: 120 },
        },
        open: {
            'the glyph on the dais': { x: 240, y: 152 },
            'the central stair': { x: 240, y: 224 },
            'the west side floor': { x: 64, y: 160 },
            // A chipped tile, not a hole: ten pixels of floor damage stays walkable.
            'the chipped tile by the road home': { x: 400, y: 216 },
        },
    },
    'decrepit-lab': {
        solid: {
            'the red machine': { x: 240, y: 192 },
            'the desk': { x: 240, y: 88 },
            'the west tank': { x: 32, y: 80 },
            'the east tank': { x: 448, y: 80 },
            'the west cylinders': { x: 120, y: 88 },
            'the east cylinders': { x: 360, y: 88 },
            'the west pillar': { x: 12, y: 192 },
            'the east pillar': { x: 468, y: 192 },
            'the south-west crate': { x: 32, y: 280 },
            'the south-east crate': { x: 448, y: 280 },
        },
        open: {
            'the concrete below the desk': { x: 240, y: 128 },
            'the west tiles': { x: 96, y: 176 },
            'the concrete below the machine': { x: 208, y: 288 },
        },
    },
    'power-plant': {
        solid: {
            'the turbine': { x: 240, y: 96 },
            'the north-west generator': { x: 60, y: 120 },
            'the south-west generator': { x: 60, y: 240 },
            'the north-east generator': { x: 420, y: 120 },
            'the south-east generator': { x: 420, y: 240 },
            'the gauge panel': { x: 344, y: 80 },
            'the barrel by the panel': { x: 316, y: 92 },
            'the south-west barrel': { x: 132, y: 256 },
            'the south-east barrels': { x: 348, y: 272 },
        },
        open: {
            'the plates west of the turbine': { x: 148, y: 120 },
            'the hall floor': { x: 240, y: 200 },
        },
    },
};

const BODIES = rosterBodies(FRAMES as SpriteFrameSizes);

describe('the ruins batch keeps each painting\'s hazards solid (#2613)', () => {
    it('witnesses every offered ruin', () => {
        expect(Object.keys(WITNESSES).sort()).toEqual(RUINS.offered.map(row => row.id).sort());
    });

    describe.each(RUINS.offered.map(row => [row.id, row] as const))('%s', (id, row) => {
        describe.each(BODIES)('a walker with the $label', body => {
            const reach = mapReach(zoneObstacles(id), row.spawn, body.box);

            it.each(Object.entries(WITNESSES[id].solid))('does not stand in %s', (_name, point) => {
                expect(reach.standable(point)).toBe(false);
            });

            it.each(Object.entries(WITNESSES[id].open))('reaches %s', (_name, point) => {
                expect(reach.standable(point)).toBe(true);
            });
        });
    });
});
