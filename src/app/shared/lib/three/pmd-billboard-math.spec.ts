import { describe, expect, it } from 'vitest';

import { timingHit, timingMarker, timingWindowMs, timingZoneHalf } from '../fishing/fishing-machine-3d';
import {
    feetFromLowestOpaqueRow,
    feetFromShadow,
    handTexel,
    integerTexelScale,
    pmdDirectionForView,
    pmdFrameAt,
    PMD_DIRECTIONS,
    snappedFrameOrigin,
    texelToScreenPx,
    type RgbaBlock,
} from './pmd-billboard-math';

/**
 * The spike's `spike-logic.spec.ts`, moved with its subject (F3D-2), every
 * case kept. The timing-bar cases now exercise the functions F3D-4 promoted
 * into `fishing-machine-3d.ts` — same maths, one home.
 */

const NORTH = { x: 0, z: -1 };
const dir = (row: number) => PMD_DIRECTIONS[row];

describe('pmdDirectionForView', () => {
    it('shows the back of a leader facing the water to a camera behind them', () => {
        // Camera at +z looking towards -z, the same way the leader faces.
        expect(dir(pmdDirectionForView(NORTH, { x: 0, z: -1 }))).toBe('up');
    });

    it('shows the front to a camera across the water looking back', () => {
        expect(dir(pmdDirectionForView(NORTH, { x: 0, z: 1 }))).toBe('down');
    });

    it('shows a side profile to a camera orbited a quarter turn', () => {
        // Camera to the east looking west: its right hand is north.
        expect(dir(pmdDirectionForView(NORTH, { x: -1, z: 0 }))).toBe('right');
        // Camera to the west looking east: north is on its left.
        expect(dir(pmdDirectionForView(NORTH, { x: 1, z: 0 }))).toBe('left');
    });

    it('walks all eight rows, in PMD order, as the camera orbits', () => {
        const seen: string[] = [];
        for (let i = 0; i < 8; i++) {
            // Camera azimuth steps -45 degrees around the leader each time.
            const az = (-i * Math.PI) / 4;
            const camPos = { x: Math.sin(az), z: Math.cos(az) };
            seen.push(dir(pmdDirectionForView(NORTH, { x: -camPos.x, z: -camPos.z })));
        }
        expect(seen).toEqual(['up', 'up-left', 'left', 'down-left', 'down', 'down-right', 'right', 'up-right']);
    });

    it('keeps the current row across a sector edge until the hysteresis is spent', () => {
        // 22.5 degrees off "behind" is exactly the up / up-right edge.
        const justPast = (Math.PI / 8) + 0.05;
        const cam = { x: -Math.sin(-justPast), z: -Math.cos(-justPast) };
        const fresh = pmdDirectionForView(NORTH, cam);
        const held = pmdDirectionForView(NORTH, cam, PMD_DIRECTIONS.indexOf('up'));
        expect(dir(held)).toBe('up');
        expect(fresh).not.toBe(held);

        const wellPast = (Math.PI / 8) + 0.2;
        const cam2 = { x: -Math.sin(-wellPast), z: -Math.cos(-wellPast) };
        expect(pmdDirectionForView(NORTH, cam2, PMD_DIRECTIONS.indexOf('up'))).toBe(fresh);
    });
});

describe('pmdFrameAt', () => {
    // Pikachu's Idle, from the CDN manifest: 40 + 2 + 3 + 3 + 3 + 2 ticks.
    const idle = [40, 2, 3, 3, 3, 2];
    const tick = 1000 / 60;

    it('holds each frame for its tick count and loops', () => {
        expect(pmdFrameAt(idle, 0)).toBe(0);
        expect(pmdFrameAt(idle, 39.5 * tick)).toBe(0);
        expect(pmdFrameAt(idle, 40.5 * tick)).toBe(1);
        expect(pmdFrameAt(idle, 52.5 * tick)).toBe(5);
        expect(pmdFrameAt(idle, 53.5 * tick)).toBe(0);
    });

    it('survives empty and negative input', () => {
        expect(pmdFrameAt([], 1234)).toBe(0);
        expect(pmdFrameAt(idle, -tick / 2)).toBe(5);
    });
});

describe('integerTexelScale', () => {
    const fov = (45 * Math.PI) / 180;

    it('rounds to whole pixels per texel and grows as the camera closes in', () => {
        const far = integerTexelScale(1 / 24, 16, fov, 1080);
        const near = integerTexelScale(1 / 24, 4, fov, 1080);
        expect(Number.isInteger(far)).toBe(true);
        expect(Number.isInteger(near)).toBe(true);
        expect(near).toBeGreaterThan(far);
    });

    it('never drops below one pixel per texel', () => {
        expect(integerTexelScale(1 / 24, 500, fov, 320)).toBe(1);
    });
});

describe('timing bar', () => {
    it('sweeps 0 → 1 → 0 linearly', () => {
        expect(timingMarker(0, 1000)).toBe(0);
        expect(timingMarker(500, 1000)).toBeCloseTo(0.5);
        expect(timingMarker(1000, 1000)).toBeCloseTo(1);
        expect(timingMarker(1500, 1000)).toBeCloseTo(0.5);
        expect(timingMarker(2000, 1000)).toBeCloseTo(0);
    });

    it('widens the time window by exactly the accessibility scale', () => {
        const base = timingWindowMs(1100, timingZoneHalf(0.18, 1));
        const wide = timingWindowMs(1100, timingZoneHalf(0.18, 1.5));
        expect(wide / base).toBeCloseTo(1.5);
        expect(timingZoneHalf(0.8, 2)).toBe(0.5);
    });

    it('hits inside the centred zone and misses outside it', () => {
        const half = timingZoneHalf(0.2, 1);
        expect(timingHit(0.5, half)).toBe(true);
        expect(timingHit(0.6, half)).toBe(true);
        expect(timingHit(0.61, half)).toBe(false);
        expect(timingHit(0.05, half)).toBe(false);
    });
});
