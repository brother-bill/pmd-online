import { describe, expect, it } from 'vitest';
import { inProcessTimezone } from '../../../../testing/civil-time';
import {
    clockNightWeight,
    lakeLightingPhase,
    lakeNightTarget,
    lakePaletteLeg,
    lakePhaseAt,
    lakeStarWeight,
    lakeTwilightAt,
    stepNightBlend,
} from './lake-time';

/** The instant at `h:m` New York civil time on 2026-09-24, under EDT (UTC-4). */
const at = (h: number, m = 0) => new Date(Date.UTC(2026, 8, 24, h + 4, m));

describe('lake time of day (doc 44 §1.3, D3)', () => {
    it('follows New York civil time: dawn 06-08, day 08-18, dusk 18-20, night 20-06', () => {
        expect(lakePhaseAt(at(5, 59))).toBe('night');
        expect(lakePhaseAt(at(6))).toBe('dawn');
        expect(lakePhaseAt(at(8))).toBe('day');
        expect(lakePhaseAt(at(12))).toBe('day');
        expect(lakePhaseAt(at(18))).toBe('dusk');
        expect(lakePhaseAt(at(20))).toBe('night');
        expect(lakePhaseAt(at(0))).toBe('night');
    });

    it('ramps through dusk and dawn instead of switching on the hour', () => {
        expect(clockNightWeight(at(13))).toBe(0);
        expect(clockNightWeight(at(18))).toBe(0);
        expect(clockNightWeight(at(19))).toBeCloseTo(0.5);
        expect(clockNightWeight(at(23))).toBe(1);
        expect(clockNightWeight(at(6))).toBe(1);
        expect(clockNightWeight(at(7, 30))).toBeCloseTo(0.25);
        expect(clockNightWeight(at(8))).toBe(0);
    });

    it('uses the same clock for the day/night blend', () => {
        expect(lakeNightTarget(at(23))).toBe(1);
        expect(lakeNightTarget(at(12))).toBe(0);
        expect(lakeNightTarget(at(19))).toBeCloseTo(0.5);
    });

    it('reads one UTC instant differently either side of a DST change', () => {
        // Spring forward, Sunday 2026-03-08: 12:30Z is 07:30 EST the day
        // before (dawn, a quarter of the way to day) and 08:30 EDT the day
        // after (day).
        const beforeSpring = new Date('2026-03-07T12:30:00Z');
        const afterSpring = new Date('2026-03-09T12:30:00Z');
        expect(lakePhaseAt(beforeSpring)).toBe('dawn');
        expect(clockNightWeight(beforeSpring)).toBeCloseTo(0.25);
        expect(lakePhaseAt(afterSpring)).toBe('day');
        expect(clockNightWeight(afterSpring)).toBe(0);
        // Fall back, Sunday 2026-11-01: 22:30Z is 18:30 EDT the day before
        // (dusk) and 17:30 EST the day after (still day).
        const beforeFall = new Date('2026-10-31T22:30:00Z');
        const afterFall = new Date('2026-11-01T22:30:00Z');
        expect(lakePhaseAt(beforeFall)).toBe('dusk');
        expect(clockNightWeight(beforeFall)).toBeCloseTo(0.25);
        expect(lakePhaseAt(afterFall)).toBe('day');
        // On the change itself: 05:30Z is 01:30 EDT, and 06:30Z is 01:30
        // EST — the repeated hour, night both times.
        expect(lakePhaseAt(new Date('2026-11-01T05:30:00Z'))).toBe('night');
        expect(lakePhaseAt(new Date('2026-11-01T06:30:00Z'))).toBe('night');
    });

    it("gives one instant the same lake whatever this device's zone", () => {
        const instant = at(19, 15);
        const read = () => [lakePhaseAt(instant), clockNightWeight(instant), lakeTwilightAt(instant)];
        const expected = read();
        expect(expected).toEqual(['dusk', 0.625, 'dusk']);
        for (const [zone, offset] of [['Asia/Tokyo', -540], ['America/Los_Angeles', 420], ['UTC', 0]] as const) {
            inProcessTimezone(zone, instant, actual => {
                expect(actual, zone).toBe(offset);
                expect(read(), zone).toEqual(expected);
            });
        }
    });

    it('cross-fades over the blend time, and cuts under reduced motion (§3.1)', () => {
        expect(stepNightBlend(0, 1, 600, 1200, false)).toBeCloseTo(0.5);
        expect(stepNightBlend(0.9, 1, 600, 1200, false)).toBe(1);
        expect(stepNightBlend(1, 0, 300, 1200, false)).toBeCloseTo(0.75);
        expect(stepNightBlend(0, 1, 16, 1200, true)).toBe(1);
    });

    it('names the light for the canvas description', () => {
        expect(lakeLightingPhase(0, 'dusk')).toBe('day');
        expect(lakeLightingPhase(0.5, 'dusk')).toBe('dusk');
        expect(lakeLightingPhase(0.5, 'dawn')).toBe('dawn');
        expect(lakeLightingPhase(1, 'dawn')).toBe('night');
    });

    it('passes through dawn in the morning and dusk after noon', () => {
        expect(lakeTwilightAt(at(7))).toBe('dawn');
        expect(lakeTwilightAt(at(11, 59))).toBe('dawn');
        expect(lakeTwilightAt(at(12))).toBe('dusk');
        expect(lakeTwilightAt(at(19))).toBe('dusk');
        expect(lakeTwilightAt(at(2))).toBe('dawn');
    });

    it('dusk and dawn are the third and fourth stops of one lerp (§7)', () => {
        expect(lakePaletteLeg(0, 'dusk')).toEqual({ from: 'day', to: 'dusk', t: 0 });
        expect(lakePaletteLeg(0.25, 'dusk')).toEqual({ from: 'day', to: 'dusk', t: 0.5 });
        expect(lakePaletteLeg(0.5, 'dawn')).toEqual({ from: 'day', to: 'dawn', t: 1 });
        expect(lakePaletteLeg(0.75, 'dawn')).toEqual({ from: 'dawn', to: 'night', t: 0.5 });
        expect(lakePaletteLeg(1, 'dusk')).toEqual({ from: 'dusk', to: 'night', t: 1 });
        // The clock peaks each twilight at its midpoint: 19:00 is full dusk, 07:00 full dawn.
        expect(lakePaletteLeg(clockNightWeight(at(19)), lakeTwilightAt(at(19)))).toMatchObject({ to: 'dusk', t: 1 });
        expect(lakePaletteLeg(clockNightWeight(at(7)), lakeTwilightAt(at(7))).t).toBeCloseTo(1);
    });

    it('keeps the stars out of the twilight', () => {
        expect(lakeStarWeight(0)).toBe(0);
        expect(lakeStarWeight(0.5)).toBe(0);
        expect(lakeStarWeight(0.75)).toBeCloseTo(0.5);
        expect(lakeStarWeight(1)).toBe(1);
    });
});
