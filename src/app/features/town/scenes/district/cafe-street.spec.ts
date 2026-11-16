import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@singularity/pmd-contracts';
import NORTH_OBSTACLES from '../../../../../testing/fixtures/north-obstacles.json';
import { DEFAULT_BODY, reachGrid } from '../../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../../testing/station-reach';
import { BALANCE } from '../../../../shared/config/balance.config';
import { RESTAURANT_FACADE } from './restaurant-facade';
import { colosseumBuildingLayout } from './colosseum-building';
import { CAFE_STREET_LANE, CafeStreet, laneLength, pointAlong, streetCap, strollerAt, streetLane } from './cafe-street';

/**
 * The street outside Spinda's Café (owner 2026-11-06): one lane, flooded
 * against the Guild Grounds' REAL colliders with the game's own walker body,
 * and a schedule that stays sparse.
 */

const fixture = NORTH_OBSTACLES as unknown as ObstacleFixture;
const marker = (name: string) => {
    const found = fixture.stations?.find(station => station.name === name);
    if (!found) throw new Error(`no ${name} on north.json`);
    return found;
};
const spawn = fixture.entrances!.find(entrance => entrance.name === 'spawn-south')!;
const lane = streetLane(marker('restaurant'));

describe('the café street', () => {
    it('walks a lane the walker could walk: never inside a collider, every step reachable from the town', () => {
        const grid = reachGrid(fixture, spawn);
        const length = laneLength(lane);
        for (let s = 0; s <= length; s += 1) {
            const at = pointAlong(lane, s);
            // `blocked` takes the BODY centre; the lane is sprite positions.
            expect(grid.blocked(at.x + DEFAULT_BODY.dx, at.y + DEFAULT_BODY.dy), `${s}px (${at.x},${at.y})`).toBe(false);
            // The flood is cell-centred at 8px, coarser than the door leaf's
            // fit, so "reachable" is: an open cell right beside this point.
            const cell = grid.cellAt(at);
            const near = [-grid.cols - 1, -grid.cols, -grid.cols + 1, -1, 0, 1, grid.cols - 1, grid.cols, grid.cols + 1];
            expect(near.some(d => grid.open[cell + d] === 1), `${s}px reachable`).toBe(true);
        }
    });

    it('stays clear of the Colosseum, which stands on this lawn while the arena is open', () => {
        const { image } = colosseumBuildingLayout(marker('colosseum'));
        const length = laneLength(lane);
        for (let s = 0; s <= length; s += 1) {
            const at = pointAlong(lane, s);
            // The feet box (16 wide, 16 down from the sprite) never meets the painting.
            const inside = at.x + 8 > image.x && at.x - 8 < image.x + image.w && at.y + 16 > image.y && at.y < image.y + image.h;
            expect(inside, `${s}px (${at.x},${at.y})`).toBe(false);
        }
    });

    it('starts on the doorstep beside Spinda, under the painting’s one door, and passes the walk-out marker', () => {
        // On the step's right end: past the door's edge, so it steps out beside Spinda, not through her.
        expect(CAFE_STREET_LANE[0].x).toBeGreaterThan(RESTAURANT_FACADE.doorWidth / 2);
        expect(CAFE_STREET_LANE[0].x).toBeLessThanOrEqual(10);
        const post = marker('restaurant');
        expect(Math.abs(lane[0].x - post.x)).toBeGreaterThanOrEqual(8);
        const door = marker('restaurant-door');
        expect(lane.some(p => p.x === door.x && p.y === door.y)).toBe(true);
    });

    it('fades in and out at the ends and walks the right way', () => {
        const length = laneLength(lane);
        const out = strollerAt(lane, { id: 1, species: 'Bidoof', way: 'out', walked: 0 });
        expect(out.alpha).toBe(0);
        expect({ x: out.x, y: out.y }).toEqual({ x: lane[0].x, y: lane[0].y });
        const middle = strollerAt(lane, { id: 1, species: 'Bidoof', way: 'out', walked: length / 2 });
        expect(middle.alpha).toBe(1);
        expect(middle.dy).toBeGreaterThan(0);
        const coming = strollerAt(lane, { id: 2, species: 'Bidoof', way: 'in', walked: length / 2 });
        expect(coming.dy).toBeLessThan(0);
        const inside = strollerAt(lane, { id: 2, species: 'Bidoof', way: 'in', walked: length });
        expect(inside.alpha).toBe(0);
        expect({ x: inside.x, y: inside.y }).toEqual({ x: lane[0].x, y: lane[0].y });
    });

    it('stays sparse — two at most by day, one at night — and nobody new while the café is shut', () => {
        const run = (phase: 'day' | 'night', open: boolean) => {
            const street = new CafeStreet(lane, ['Bidoof', 'Marill'], mulberry32(45_1106));
            let most = 0;
            let seen = 0;
            let last = 0;
            for (let t = 0; t < 10 * 60 * 60; t++) {
                street.step(1000 / 60, phase, open);
                most = Math.max(most, street.strollers.length);
                for (const s of street.strollers) if (s.id > last) { last = s.id; seen++; }
            }
            return { most, seen };
        };
        const day = run('day', true);
        expect(day.most).toBeLessThanOrEqual(streetCap('day'));
        expect(day.seen).toBeGreaterThan(10);
        const night = run('night', true);
        expect(night.most).toBeLessThanOrEqual(streetCap('night'));
        expect(night.seen).toBeLessThan(day.seen);
        expect(run('day', false).seen).toBe(0);
    });

    it('takes the lane at the street pace', () => {
        const street = new CafeStreet(lane, ['Bidoof'], mulberry32(1));
        while (street.strollers.length === 0) street.step(100, 'day', true);
        const before = street.strollers[0].walked;
        street.step(1000, 'day', true);
        expect(street.strollers[0].walked - before).toBeCloseTo(BALANCE.restaurant.ambience.street.walkPxPerSecond);
    });
});
