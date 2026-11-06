import { describe, expect, it } from 'vitest';
import type { Direction8 } from './dungeon-player/pmd-animation-driver';
import { DIR_ORDER, angleToDir8 } from './grid-util';
import {
    DIR8_HEADINGS,
    dir8ToHeading,
    headingFromVelocity,
    headingToDir8,
    headingToQuarterTurn,
    isDirection8,
    normalizeHeading,
    quantizeHeading,
} from './heading';

/** Doc 73 §2.2's table, written out rather than derived, so a swapped row is red. */
const TABLE: [Direction8, number][] = [
    ['down', 0],
    ['down-left', 45],
    ['left', 90],
    ['up-left', 135],
    ['up', 180],
    ['up-right', 225],
    ['right', 270],
    ['down-right', 315],
];

describe('heading (doc 73 §2.2)', () => {
    it('names every Direction8 by the doc table, and back', () => {
        expect(Object.keys(DIR8_HEADINGS).sort()).toEqual([...DIR_ORDER].sort());
        for (const [dir, heading] of TABLE) {
            expect(dir8ToHeading(dir), dir).toBe(heading);
            expect(headingToDir8(heading), String(heading)).toBe(dir);
        }
    });

    it('reads a screen-space velocity (y down) as degrees clockwise from facing down', () => {
        const unit = Math.SQRT1_2;
        const cases: [number, number, number][] = [
            [0, 1, 0],
            [-unit, unit, 45],
            [-1, 0, 90],
            [-unit, -unit, 135],
            [0, -1, 180],
            [unit, -unit, 225],
            [1, 0, 270],
            [unit, unit, 315],
        ];
        for (const [vx, vy, heading] of cases) {
            expect(headingFromVelocity(vx, vy), `(${vx},${vy})`).toBeCloseTo(heading, 9);
        }
        // A half tilt has the same heading as a full one.
        expect(headingFromVelocity(0.25, 0.25)).toBeCloseTo(315, 9);
        // Standing still has no heading: the walker keeps the one it had.
        expect(headingFromVelocity(0, 0)).toBeNull();
    });

    it('snaps a heading to the walker’s own octant, boundaries included', () => {
        // The walker faces `angleToDir8(atan2(vy, vx))`; a heading made from
        // the same velocity must draw the same row, every 0.1° round the circle.
        // An exact boundary (22.5° + k·45°) is left to the literal cases below:
        // the two routes round it the same way, but each through its own
        // float arithmetic, so one ulp either side decides it.
        for (let tenth = 0; tenth < 3600; tenth++) {
            if ((tenth + 225) % 450 === 0) continue;
            const radians = ((tenth / 10 - 180) * Math.PI) / 180;
            const vx = Math.cos(radians);
            const vy = Math.sin(radians);
            expect(headingToDir8(headingFromVelocity(vx, vy)!), `${tenth / 10 - 180}°`).toBe(angleToDir8(Math.atan2(vy, vx)));
        }
        // Exactly on a boundary it rounds the way angleToDir8 does (toward +∞):
        // 22.5° past `down` toward `left` is down-left, as +22.5° past `right` is down-right.
        expect(angleToDir8(Math.PI / 8)).toBe('down-right');
        expect(headingToDir8(22.5)).toBe('down-left');
        expect(headingToDir8(337.5)).toBe('down');
        expect(headingToDir8(-22.5)).toBe('down');
        expect(headingToDir8(360)).toBe('down');
    });

    it('keeps the whole-degree wire heading on the same octant as the walker', () => {
        // The sender quantizes to 1° and derives `dir` from the quantized value;
        // octant edges sit on half degrees, so rounding never crosses one.
        for (let hundredth = 0; hundredth < 36000; hundredth += 7) {
            const heading = hundredth / 100;
            expect(headingToDir8(quantizeHeading(heading)), String(heading)).toBe(headingToDir8(heading));
        }
    });

    it('wraps into [0, 360), and quantizes to whole degrees without ever writing 360', () => {
        expect(normalizeHeading(-90)).toBe(270);
        expect(normalizeHeading(720)).toBe(0);
        expect(Object.is(normalizeHeading(-360), 0)).toBe(true);
        expect(normalizeHeading(359.75)).toBe(359.75);
        expect(quantizeHeading(359.6)).toBe(0);
        expect(quantizeHeading(44.5)).toBe(45);
        expect(quantizeHeading(-0.4)).toBe(0);
        expect(Object.is(quantizeHeading(-0.4), 0)).toBe(true);
        expect(quantizeHeading(-1)).toBe(359);
    });

    it('gives the nearest quarter-turn a placement still writes: rot = round(heading / 90) mod 4', () => {
        for (let rot = 0; rot < 4; rot++) expect(headingToQuarterTurn(rot * 90)).toBe(rot);
        expect(headingToQuarterTurn(44)).toBe(0);
        expect(headingToQuarterTurn(46)).toBe(1);
        expect(headingToQuarterTurn(316)).toBe(0);
        expect(headingToQuarterTurn(359)).toBe(0);
        expect(headingToQuarterTurn(-90)).toBe(3);
    });

    it('recognises a Direction8 on the wire and nothing else', () => {
        for (const dir of DIR_ORDER) expect(isDirection8(dir)).toBe(true);
        for (const value of ['', 'sideways', 'Down', 'toString', '__proto__']) {
            expect(isDirection8(value), value).toBe(false);
        }
    });
});
