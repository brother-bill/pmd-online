import { describe, expect, it, vi } from 'vitest';
import SOUTH_MAP from '../../../../../../public/maps/south.json';
import SOUTH_OBSTACLES from '../../../../../testing/fixtures/south-obstacles.json';
import FRAMES from '../../../../../testing/fixtures/sprite-frame-sizes.json';
import { rosterBodies, type SpriteFrameSizes } from '../../../../../testing/sprite-frames';
import { mapReach, type ObstacleFixture } from '../../../../../testing/station-reach';
import { readDistrictMap, type MapPoint, type MapRect, type TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { DISTRICT_LIGHTING_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ACT2_FESTIVAL_MARKS } from './act2-festival-cutscene';
import { ACT4_FESTIVAL_MARKS } from './act4-festival-cutscene';
import { poiSolidRects } from './district-poi';
import { LANTERN_WALL_POINT, lanternWallFootprint } from './landing-lantern-wall';
import { LANDING_LAMP_LAYOUTS, LANDING_LIGHTS, LANDING_SHINE_DEPTH, landingLampSolids } from './landing-lights';
import { landingLampLights } from './landing-night';
import { LANDING_POIS } from './landing-pois';
import { PIER_DECK, SOUTH_DESCRIPTOR, SOUTH_STATIONS } from './landing-stations';

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

/** Where the Landing's lights stand (`landing-lights.ts`): on the map, off its paths, and in nobody's way. */

const FIXTURE = SOUTH_OBSTACLES as ObstacleFixture;
const MAP = readDistrictMap(SOUTH_MAP as unknown as TiledMapJson);
const ANCHORS = new Map((FIXTURE.stations ?? []).map(station => [station.name, { x: station.x, y: station.y }]));
const ROAD = ANCHORS.get(SOUTH_DESCRIPTOR.spawns!['hub'])!;
const POND = ANCHORS.get('ferry')!;
const LAMPS = landingLampSolids(LANDING_LAMP_LAYOUTS);
const REST = [...poiSolidRects(LANDING_POIS, ANCHORS), lanternWallFootprint()];
const SEA_Y = 432;

const overlaps = (a: MapRect, b: MapRect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("the Landing's lights: where they are", () => {
    it('keeps every light off the edge of the map, where its mirrored margin starts', () => {
        const all = [
            ...landingLampLights(LANDING_LAMP_LAYOUTS, [], []),
            ...LANDING_LIGHTS.moonlight,
        ];
        expect(new Set(all.map(light => light.id)).size).toBe(all.length);
        for (const { id, x, y, radius } of all) {
            // The falloff is nothing over its last few px.
            const reach = radius * 0.95;
            expect(x - reach, id).toBeGreaterThanOrEqual(0);
            expect(x + reach, id).toBeLessThanOrEqual(MAP.widthPx);
            expect(y - reach, id).toBeGreaterThanOrEqual(0);
            expect(y + reach, id).toBeLessThanOrEqual(MAP.heightPx);
        }
    });

    it('lays the moon on the water, not on the bank', () => {
        for (const { id, y, radius } of LANDING_LIGHTS.moonlight) {
            expect(y, id).toBeGreaterThan(SEA_Y);
            expect(y - radius, id).toBeGreaterThan(SEA_Y - 16);
        }
    });

    it("shines a lamp down the water only beside the pier, over the sea and clear of the boards", () => {
        const { deck } = PIER_DECK;
        const shining = LANDING_LAMP_LAYOUTS.filter(lamp => lamp.spot.shineY !== undefined);
        expect(shining).toHaveLength(2);
        const half = BALANCE.landingNight.shine.width / 2;
        for (const { light, spot } of shining) {
            expect(spot.shineY).toBeGreaterThanOrEqual(SEA_Y);
            expect(light.light.x + half <= deck.x || light.light.x - half >= deck.x + deck.w, spot.id).toBe(true);
        }
        expect(LANDING_SHINE_DEPTH).toBeGreaterThan(DISTRICT_LIGHTING_DEPTHS.lightMap);
        expect(LANDING_SHINE_DEPTH).toBeLessThan(DISTRICT_LIGHTING_DEPTHS.emissive);
    });

    it('stands no lamp on a station, a townsfolk, a spot, the lantern wall or a festival guest', () => {
        // Jirachi and Celebi float: a post under them is under them.
        const marks = [...Object.entries(ACT2_FESTIVAL_MARKS), ...Object.entries(ACT4_FESTIVAL_MARKS)]
            .filter(([id]) => id !== 'jirachi' && id !== 'celebi')
            .map(([, at]) => ({ x: POND.x + at.x, y: POND.y + at.y }));
        const taken: MapPoint[] = [
            ...SOUTH_STATIONS.map(station => ANCHORS.get(station.anchor)!),
            ...MAP.npcs,
            ...marks,
            LANTERN_WALL_POINT,
        ];
        for (const lamp of LANDING_LAMP_LAYOUTS) {
            for (const at of taken) {
                expect(Math.hypot(at.x - lamp.spot.x, at.y - lamp.spot.y), `${lamp.spot.id} vs ${at.x},${at.y}`).toBeGreaterThan(18);
            }
            for (const rect of REST) expect(overlaps(lamp.solid, rect), lamp.spot.id).toBe(false);
        }
    });

    it('stands a post without a collider only where the map is solid under it', () => {
        const solid = (at: MapPoint) => FIXTURE.colliders.some(rect => rect.kind === 'rect' && at.x >= rect.x && at.x < rect.x + rect.w && at.y >= rect.y && at.y < rect.y + rect.h);
        for (const { spot } of LANDING_LAMP_LAYOUTS.filter(lamp => lamp.spot.onSolid)) expect(solid({ x: spot.x, y: spot.y - 1 }), spot.id).toBe(true);
    });
});

describe.each(rosterBodies(FRAMES as SpriteFrameSizes).map(body => [body.label, body] as const))(
    'the Landing with its lamps standing, on the %s',
    (_label, body) => {
        const without = mapReach(FIXTURE, ROAD, body.box, REST);
        const reach = mapReach(FIXTURE, ROAD, body.box, [...REST, ...LAMPS]);

        it("takes no station's approach away", () => {
            for (const station of SOUTH_STATIONS) {
                const at = ANCHORS.get(station.anchor)!;
                expect(reach.approach(at).octants, station.key).toEqual(without.approach(at).octants);
            }
        });

        it('walks the road down, the way west and east, the shore and the pier in a straight hold', () => {
            const legs: [string, MapPoint, MapPoint][] = [
                ['down the road', { x: 252, y: 30 }, { x: 252, y: 250 }],
                ['back up it', { x: 252, y: 250 }, { x: 252, y: 30 }],
                ['west', { x: 252, y: 254 }, { x: 40, y: 254 }],
                ['east', { x: 252, y: 254 }, { x: 460, y: 254 }],
                ['along the shore', { x: 180, y: 398 }, { x: 310, y: 398 }],
                ['onto the pier', { x: 252, y: 390 }, { x: 252, y: 440 }],
                ['back off it', { x: 252, y: 440 }, { x: 252, y: 390 }],
            ];
            for (const [label, from, to] of legs) {
                if (!without.standable(from) || !without.walk(from, to).arrived) continue; // A body this map never let through.
                expect(reach.standable(from), label).toBe(true);
                expect(reach.walk(from, to).reason, label).toBe('arrives');
            }
        });
    },
);
