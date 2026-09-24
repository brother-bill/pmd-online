import { describe, expect, it } from 'vitest';

import { FISHING_3D } from '../../shared/config/fishing-3d.config';
import { COUNTER_PULL_3D } from '../../shared/lib/fishing/fishing-machine-3d';
import {
    LAKE_PHASE_SCENE_KEYS,
    LAKE_PULL_KEYS,
    addedLines,
    arcPoint,
    lakeActionFor,
    lakeActionIdle,
    rodPullFromVector,
    stepFishOffset,
} from './lake-reel';

const R = FISHING_3D.reel;

describe('lake-reel: the Lakeside reel presentation rules (doc 44 F3D-5)', () => {
    describe('the rod, from the camera pull (§1.5, §2.2)', () => {
        it('the dominant axis past the threshold is the pull; y is DOWN, so down is back', () => {
            expect(rodPullFromVector({ x: 1, y: 0 })).toBe('right');
            expect(rodPullFromVector({ x: -0.8, y: 0.3 })).toBe('left');
            expect(rodPullFromVector({ x: 0.1, y: 0.9 })).toBe('back');
            expect(rodPullFromVector({ x: 0.2, y: -0.7 })).toBe('forward');
        });

        it('a resting thumb is slack, never a pull', () => {
            expect(rodPullFromVector({ x: 0, y: 0 })).toBeNull();
            expect(rodPullFromVector({ x: R.pullThreshold * 0.9, y: 0 })).toBeNull();
        });

        it('the HUD says the pull that fights the fish — the machine’s own counter-pull', () => {
            for (const swim of ['left', 'right', 'away'] as const) {
                expect(LAKE_PULL_KEYS[swim]).toBe(`story.fishing.ui.lake.pull.${COUNTER_PULL_3D[swim]}`);
            }
        });
    });

    describe('arcs: the cast and the leap (§2.5)', () => {
        const from = { x: 0, y: 0, z: -10 };
        const to = { x: 0.5, y: 0.45, z: -2.3 };

        it('starts and ends exactly on its endpoints, and clamps outside [0, 1]', () => {
            expect(arcPoint(from, to, 0, 2)).toEqual(from);
            expect(arcPoint(from, to, 1, 2)).toEqual(to);
            expect(arcPoint(from, to, 3, 2)).toEqual(to);
        });

        it('peaks `height` over the straight line at the midpoint', () => {
            const mid = arcPoint(from, to, 0.5, 2);
            expect(mid.y).toBeCloseTo((from.y + to.y) / 2 + 2, 9);
        });
    });

    describe('the fish drifts the way the machine says it swims', () => {
        it('left and right move it along x; away moves it out (-z)', () => {
            expect(stepFishOffset({ x: 0, z: 0 }, 'left', 0.5).x).toBeLessThan(0);
            expect(stepFishOffset({ x: 0, z: 0 }, 'right', 0.5).x).toBeGreaterThan(0);
            expect(stepFishOffset({ x: 0, z: 0 }, 'away', 0.5).z).toBeLessThan(0);
        });

        it('stays inside its box, however long it swims', () => {
            let at = { x: 0, z: 0 };
            for (let i = 0; i < 200; i++) at = stepFishOffset(at, 'right', 0.1);
            expect(at.x).toBe(R.fishRangeX);
            for (let i = 0; i < 200; i++) at = stepFishOffset(at, 'away', 0.1);
            expect(at.z).toBe(-R.fishRangeAway);
            // …and drifts back to the line on the axis it is not swimming.
            expect(Math.abs(at.x)).toBeLessThan(0.01);
        });
    });

    describe('the action button (§1.5)', () => {
        it('casts from idle, strikes through the wait and the bite, stops in the timing bar, recasts after', () => {
            expect(lakeActionFor('idle')).toBe('cast');
            expect(lakeActionFor('wait')).toBe('strike');
            expect(lakeActionFor('bite')).toBe('strike');
            expect(lakeActionFor('wrangle')).toBe('reeling');
            expect(lakeActionFor('timing')).toBe('stop');
            for (const end of ['landed', 'escaped', 'missed'] as const) expect(lakeActionFor(end)).toBe('again');
        });

        it('is inert only while there is nothing to press for', () => {
            expect(lakeActionIdle('starting')).toBe(true);
            expect(lakeActionIdle('wrangle')).toBe(true);
            expect(lakeActionIdle('bite')).toBe(false);
            expect(lakeActionIdle('timing')).toBe(false);
        });
    });

    it('every reel phase adds a line to the canvas name (§3.4)', () => {
        for (const phase of ['starting', 'wait', 'bite', 'wrangle', 'timing', 'landed', 'escaped', 'missed'] as const) {
            expect(LAKE_PHASE_SCENE_KEYS[phase], phase).toMatch(/^story\.fishing\.ui\.lake\.phase\./);
        }
    });

    describe('addedLines: only new log lines are announced', () => {
        it('a growing log adds its tail', () => {
            expect(addedLines(['a', 'b'], ['a', 'b', 'c'])).toEqual(['c']);
        });

        it('a full log that shifted by one adds only the newest line', () => {
            expect(addedLines(['a', 'b', 'c'], ['b', 'c', 'd'])).toEqual(['d']);
        });

        it('a repeated line ("Hit." twice) is still new', () => {
            expect(addedLines(['Hit.', 'stop 2'], ['Hit.', 'stop 2', 'Hit.', 'stop 3'])).toEqual(['Hit.', 'stop 3']);
        });

        it('a fresh log after a reset is all new', () => {
            expect(addedLines([], ['cast'])).toEqual(['cast']);
            expect(addedLines(['x', 'y'], ['cast'])).toEqual(['cast']);
        });
    });
});
