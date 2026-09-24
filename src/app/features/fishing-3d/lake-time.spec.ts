import { describe, expect, it } from 'vitest';
import {
    clockNightWeight,
    lakeLightingPhase,
    lakeNightTarget,
    lakePhaseAt,
    stepNightBlend,
} from './lake-time';

/** Local time today at `h:m` — the lake reads the device's own clock. */
const at = (h: number, m = 0) => {
    const d = new Date(2026, 8, 24);
    d.setHours(h, m, 0, 0);
    return d;
};

describe('lake time of day (doc 44 §1.3, D3)', () => {
    it('follows the D3 clock: dawn 06-08, day 08-18, dusk 18-20, night 20-06', () => {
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

    it('the override pins the sky whatever the clock says', () => {
        expect(lakeNightTarget('day', at(23))).toBe(0);
        expect(lakeNightTarget('night', at(12))).toBe(1);
        expect(lakeNightTarget('clock', at(23))).toBe(1);
        expect(lakeNightTarget('clock', at(12))).toBe(0);
    });

    it('cross-fades over the blend time, and cuts under reduced motion (§3.1)', () => {
        expect(stepNightBlend(0, 1, 600, 1200, false)).toBeCloseTo(0.5);
        expect(stepNightBlend(0.9, 1, 600, 1200, false)).toBe(1);
        expect(stepNightBlend(1, 0, 300, 1200, false)).toBeCloseTo(0.75);
        expect(stepNightBlend(0, 1, 16, 1200, true)).toBe(1);
    });

    it('names the light for the canvas description', () => {
        expect(lakeLightingPhase(0)).toBe('day');
        expect(lakeLightingPhase(0.5)).toBe('twilight');
        expect(lakeLightingPhase(1)).toBe('night');
    });
});
