import { describe, expect, it, vi } from 'vitest';
import SOUTH_OBSTACLES from '../../../../../testing/fixtures/south-obstacles.json';
import { LANDING_PIER } from '../../../../../testing/landing-pier';
import type { ObstacleFixture } from '../../../../../testing/station-reach';
import { DISTRICT_LIGHTING_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { ACT2_FESTIVAL_MARKS } from './act2-festival-cutscene';
import { ACT4_FESTIVAL_MARKS } from './act4-festival-cutscene';
import { LANTERN_WALL_POINT } from './landing-lantern-wall';
import { LANDING_LAMPS, LANDING_SHINE_DEPTH, LANDING_SPRING_LIGHT, LANDING_STREAKS, LANDING_STREAK_LAMPS } from './landing-lights';
import { landingLampLights } from './landing-night';
import { LANDING_FESTIVAL_POINT, SOUTH_STATIONS, landingWaterlineAt } from './landing-stations';

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

/** Where the Landing's lights are (`landing-lights.ts`): on their posts, over the water they shine on, and in nobody's way. */

const FIXTURE = SOUTH_OBSTACLES as ObstacleFixture;
const solidAt = (x: number, y: number): boolean => FIXTURE.colliders.some(rect =>
    rect.kind === 'rect' && x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h);

describe("the Landing's lights: where they are", () => {
    it('are the eight posts of the pier and the stone lantern of the spring', () => {
        expect(LANDING_LAMPS.filter(lamp => lamp.kind === 'post')).toHaveLength(8);
        expect(LANDING_LAMPS.filter(lamp => lamp.kind === 'stone')).toHaveLength(1);
        expect(LANDING_STREAK_LAMPS.map(lamp => lamp.kind)).toEqual(Array(8).fill('post'));
    });

    it('light a pool and a head each, with ids of their own, all on the map', () => {
        const lights = landingLampLights(LANDING_LAMPS, [], []);
        expect(lights).toHaveLength(LANDING_LAMPS.length * 2);
        expect(new Set(lights.map(light => light.id)).size).toBe(lights.length);
        for (const { x, y } of [...lights, LANDING_SPRING_LIGHT]) {
            expect(x).toBeGreaterThan(0);
            expect(x).toBeLessThan(FIXTURE.mapWidth);
            expect(y).toBeGreaterThan(0);
            expect(y).toBeLessThan(FIXTURE.mapHeight);
        }
    });

    it('hang each flame on its own post', () => {
        for (const { light, object } of LANDING_LAMPS) {
            expect(Math.abs(light.light.x - light.x), object.id).toBeLessThanOrEqual(12);
            expect(light.light.y, object.id).toBeLessThan(object.footY);
            expect(light.light.y, object.id).toBeGreaterThan(object.y);
        }
    });

    it('run down the water beside the pier, never on its boards or the beach', () => {
        expect(LANDING_STREAKS).toHaveLength(9);
        const { walkway } = LANDING_PIER;
        for (const { x, waterY } of LANDING_STREAKS) {
            expect(waterY, `${x}`).toBeGreaterThanOrEqual(landingWaterlineAt(x) - 12);
            expect(x < walkway.x || x > walkway.x + walkway.w, `${x}`).toBe(true);
        }
        expect(LANDING_STREAKS.filter(row => row.moon)).toEqual([expect.objectContaining({ x: LANTERN_WALL_POINT.x })]);
        expect(LANDING_SHINE_DEPTH).toBeGreaterThan(DISTRICT_LIGHTING_DEPTHS.lightMap);
        expect(LANDING_SHINE_DEPTH).toBeLessThan(DISTRICT_LIGHTING_DEPTHS.emissive);
    });

    it('stand every post on solid ground, clear of the stations, the lantern wall and the festival guests', () => {
        // Jirachi and Celebi float: a post under them is under them.
        const marks = [...Object.entries(ACT2_FESTIVAL_MARKS), ...Object.entries(ACT4_FESTIVAL_MARKS)]
            .filter(([id]) => id !== 'jirachi' && id !== 'celebi')
            .map(([, at]) => ({ x: LANDING_FESTIVAL_POINT.x + at.x, y: LANDING_FESTIVAL_POINT.y + at.y }));
        for (const { light, object } of LANDING_LAMPS) {
            expect(solidAt(light.x, object.footY - 2), object.id).toBe(true);
            for (const at of [...SOUTH_STATIONS, ...marks, LANTERN_WALL_POINT]) {
                expect(Math.hypot(at.x - light.x, at.y - object.footY), `${object.id} vs ${at.x},${at.y}`).toBeGreaterThan(14);
            }
        }
    });
});
