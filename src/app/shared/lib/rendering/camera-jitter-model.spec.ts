import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import {
    deltaSpread,
    projectToScreenPx,
    signFlips,
    simulateWalk,
    snapScroll,
    type ScrollGrid,
} from './camera-jitter-model';

/**
 * The third ally-jitter report's measurement, as a spec.
 *
 * `pnpm run measure:camera-jitter` prints the same series for a human; this
 * locks the verdicts so a camera change that re-coarsens the scroll goes red
 * here instead of arriving as a fourth report. Read camera-pixel-grid.ts for
 * what the numbers mean.
 */
const walk = (grid: ScrollGrid, lerp: number = BALANCE.dungeonCameraLerp, frameJitter = 0) =>
    simulateWalk({
        zoom: BALANCE.dungeonZoom.base,
        speedPxPerSec: BALANCE.dungeonWalkSpeedPxPerSec,
        lerp,
        grid,
        frameJitter,
    });

describe('snapScroll', () => {
    it('floors to a whole world pixel on the world grid (Phaser roundPixels)', () => {
        expect(snapScroll(120.9, 5, 'world-pixel')).toBe(120);
        expect(snapScroll(-0.2, 5, 'world-pixel')).toBe(-1);
    });

    it('rounds to a whole screen pixel on the screen grid', () => {
        expect(snapScroll(120.83, 5, 'screen-pixel')).toBe(120.8);
        expect(snapScroll(120.9, 5, 'screen-pixel')).toBe(121); // 604.5 rounds up
        expect(snapScroll(120.97, 5, 'screen-pixel')).toBe(121);
    });

    it('leaves the scroll alone when there is no grid', () => {
        expect(snapScroll(120.83, 5, 'none')).toBe(120.83);
    });

    it('keeps a world texel on a whole screen pixel', () => {
        // The property the world-pixel floor was buying: scroll * zoom whole.
        for (const raw of [0.1, 7.77, -3.33, 1024.5]) {
            const snapped = snapScroll(raw, 5, 'screen-pixel');
            expect(Number.isInteger(Math.round(snapped * 5 * 1e6) / 1e6)).toBe(true);
        }
    });
});

describe('projectToScreenPx', () => {
    it('mirrors TransformMatrix.setQuad — floor(x + 0.5)', () => {
        expect(projectToScreenPx(10.5, 0, 5, true)).toBe(53); // 52.5 → 53
        expect(projectToScreenPx(10.4, 0, 5, true)).toBe(52);
    });

    it('passes the subpixel position through when rounding is off', () => {
        expect(projectToScreenPx(10.5, 0, 5, false)).toBe(52.5);
    });
});

describe('signFlips', () => {
    it('counts direction reversals and ignores stalled frames', () => {
        expect(signFlips([8, 8, 8])).toBe(0);
        expect(signFlips([8, 0, 8])).toBe(0);
        expect(signFlips([3, -2, 3, -2])).toBe(3);
    });
});

describe('a walk under the shipped camera numbers', () => {
    it('reverses direction on the world-pixel grid — the reported jitter', () => {
        const series = walk('world-pixel');
        expect(signFlips(series.ally)).toBeGreaterThan(20);
        // Every frame the camera moves it moves a whole world pixel, which at
        // zoom 5 is five screen pixels; a walker covers eight.
        for (const delta of series.camera) expect(delta % 5).toBe(0);
    });

    it('hits the LEADER exactly as hard as the ally', () => {
        // The standing theory was that the follow target's error cancels.
        // It does not: the camera is one translation applied to the whole
        // frame, so the two series are the same series.
        const series = walk('world-pixel');
        expect(series.leader).toEqual(series.ally);
    });

    it('gets WORSE at lerp 1.0, not better', () => {
        const lerped = walk('world-pixel');
        const pinned = walk('world-pixel', 1);
        expect(signFlips(pinned.ally)).toBeGreaterThan(signFlips(lerped.ally));
    });

    it('is smooth on the screen-pixel grid, leader and ally alike', () => {
        const series = walk('screen-pixel');
        expect(signFlips(series.ally)).toBe(0);
        expect(signFlips(series.leader)).toBe(0);
        const [min, max] = deltaSpread(series.ally);
        expect(min).toBeGreaterThanOrEqual(0);
        // A walker covers 8 screen px a frame; the camera never overshoots it.
        expect(max).toBeLessThanOrEqual(8);
    });

    it('bounds a reversal to one screen pixel under an uneven clock', () => {
        // A real browser does not hand out 16.667ms forever, and with a
        // wobbling clock BOTH grids reverse sometimes — a sprite's own
        // subpixel position crosses a rounding boundary either way. What
        // changes is how big a reversal can be, and that is the thing the eye
        // reads: one screen pixel on the fix, five on the world grid, because
        // that is the size of the step each camera is allowed to take.
        const world = walk('world-pixel', undefined, 0.2);
        const screen = walk('screen-pixel', undefined, 0.2);
        expect(Math.min(...screen.ally)).toBeGreaterThanOrEqual(-1);
        expect(Math.min(...world.ally)).toBeLessThanOrEqual(-3);
        expect(signFlips(screen.ally)).toBeLessThan(signFlips(world.ally));
    });

    it('Phaser 4 alone (no scroll floor, sprites on the pixel grid) is no worse than the grid', () => {
        // doc 47 P4-3: the row camera-pixel-grid.ts keeps as its before/after
        // for retiring the grid. Equal on a steady clock; on an uneven one,
        // still bounded to one screen pixel, and fewer reversals.
        const phaser4 = (frameJitter: number) =>
            simulateWalk({
                zoom: BALANCE.dungeonZoom.base,
                speedPxPerSec: BALANCE.dungeonWalkSpeedPxPerSec,
                lerp: BALANCE.dungeonCameraLerp,
                grid: 'none',
                roundSprites: true,
                frameJitter,
            });
        expect(signFlips(phaser4(0).ally)).toBe(0);
        const uneven = phaser4(0.2);
        expect(Math.min(...uneven.ally)).toBeGreaterThanOrEqual(-1);
        expect(signFlips(uneven.ally)).toBeLessThanOrEqual(signFlips(walk('screen-pixel', undefined, 0.2).ally));
    });
});
