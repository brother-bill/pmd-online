import { describe, expect, it } from 'vitest';

import { AudioClockFilter, heardMs, normalizeCalibration, summarizeDrift, type DriftSample } from './rhythm-clock';

const CFG = { smoothingGain: 0.12, resyncMs: 80 };

describe('AudioClockFilter (doc 72 section 4)', () => {
    it('takes its first reading as-is, then runs at the rate between readings', () => {
        const clock = new AudioClockFilter(CFG);
        expect(clock.ready).toBe(false);
        expect(clock.at(0)).toBeNaN();
        expect(clock.sample(1_000, 50_000)).toBe(1_000);
        expect(clock.ready).toBe(true);
        expect(clock.at(50_016)).toBeCloseTo(1_016, 6);
        expect(clock.snaps).toBe(1);
    });

    it('smooths a stepped currentTime into a steady line', () => {
        const clock = new AudioClockFilter(CFG);
        // The element reports in 20 ms steps while frames come every 16.7 ms.
        const outputs: number[] = [];
        for (let frame = 0; frame < 600; frame++) {
            const perf = frame * (1000 / 60);
            const raw = Math.floor(perf / 20) * 20;
            outputs.push(clock.sample(raw, perf));
        }
        // After settling, every frame advances by about one frame, never a 20 ms jump or a stall.
        const steps = outputs.slice(300).map((value, i, all) => (i === 0 ? null : value - all[i - 1]!)).slice(1);
        for (const step of steps) {
            expect(step).toBeGreaterThan(10);
            expect(step).toBeLessThan(24);
        }
        // …and it stays within a step of the truth (the raw lags by ~10 ms on average).
        const last = outputs.at(-1)!;
        expect(Math.abs(last - 599 * (1000 / 60))).toBeLessThan(20);
        expect(clock.snaps).toBe(1);
    });

    it('never runs backwards between snaps', () => {
        const clock = new AudioClockFilter(CFG);
        clock.sample(1_000, 0);
        let last = 1_000;
        for (let i = 1; i < 100; i++) {
            // A jittery reading, up to 30 ms early.
            const raw = 1_000 + i * 16 - (i % 3) * 30;
            const out = clock.sample(raw, i * 16);
            expect(out).toBeGreaterThanOrEqual(last);
            last = out;
        }
    });

    it('snaps on a seek or a stall bigger than resyncMs', () => {
        const clock = new AudioClockFilter(CFG);
        clock.sample(1_000, 0);
        clock.sample(1_016, 16);
        expect(clock.sample(9_000, 32)).toBe(9_000);
        expect(clock.snaps).toBe(2);
        // A seek backwards is also a snap, and it is allowed to go back.
        expect(clock.sample(2_000, 48)).toBe(2_000);
        expect(clock.snaps).toBe(3);
    });

    it('changes its slope, not its position, when the playback rate is nudged', () => {
        const clock = new AudioClockFilter(CFG);
        clock.sample(1_000, 0, 1);
        const before = clock.at(100);
        clock.sample(1_100, 100, 1.02);
        expect(Math.abs(clock.at(100) - before)).toBeLessThan(1);
        expect(clock.at(1_100) - clock.at(100)).toBeCloseTo(1_020, 0);
    });

    it('answers for an input stamp between frames', () => {
        const clock = new AudioClockFilter(CFG);
        clock.sample(5_000, 10_000);
        expect(clock.at(10_007.5)).toBeCloseTo(5_007.5, 6);
    });

    it('reset forgets everything', () => {
        const clock = new AudioClockFilter(CFG);
        clock.sample(5_000, 10_000);
        clock.reset();
        expect(clock.ready).toBe(false);
        expect(clock.snaps).toBe(0);
    });
});

describe('heardMs', () => {
    it('takes away the output latency and the calibration', () => {
        expect(heardMs(1_000, 40, 0, 300)).toBe(960);
        expect(heardMs(1_000, 40, 100, 300)).toBe(860);
        expect(heardMs(1_000, 0, -50, 300)).toBe(1_050);
    });

    it('caps a latency that cannot be real, and ignores one that is not a number', () => {
        expect(heardMs(1_000, 5_000, 0, 300)).toBe(700);
        expect(heardMs(1_000, Number.NaN, 0, 300)).toBe(1_000);
        expect(heardMs(1_000, -20, 0, 300)).toBe(1_000);
        expect(heardMs(1_000, 0, Number.NaN, 300)).toBe(1_000);
    });
});

describe('normalizeCalibration', () => {
    const cfg = { calibrationMinMs: -250, calibrationMaxMs: 250, calibrationStepMs: 5 };

    it('rounds to whole steps and clamps to the range', () => {
        expect(normalizeCalibration(12, cfg)).toBe(10);
        expect(normalizeCalibration(13, cfg)).toBe(15);
        expect(normalizeCalibration(900, cfg)).toBe(250);
        expect(normalizeCalibration(-900, cfg)).toBe(-250);
    });

    it('is 0 for anything that is not a finite number', () => {
        expect(normalizeCalibration('40', cfg)).toBe(0);
        expect(normalizeCalibration(Number.NaN, cfg)).toBe(0);
        expect(normalizeCalibration(undefined, cfg)).toBe(0);
    });
});

describe('summarizeDrift', () => {
    const sample = (beat: number, error: number, raw = 0): DriftSample => ({
        beat,
        expectedMs: beat * 500,
        clockMs: beat * 500 + error,
        rawMs: beat * 500 + error + raw,
        contextMs: null,
    });

    it('is all zeros for no samples', () => {
        expect(summarizeDrift([])).toEqual({ count: 0, medianMs: 0, maxAbsMs: 0, trendMsPerMin: 0, rawVsClockMaxMs: 0 });
    });

    it('reports the median, the worst, and the step between raw and smoothed', () => {
        const report = summarizeDrift([sample(0, 4), sample(16, 8, 3), sample(32, 6, -5)]);
        expect(report.count).toBe(3);
        expect(report.medianMs).toBe(6);
        expect(report.maxAbsMs).toBe(8);
        expect(report.rawVsClockMaxMs).toBe(5);
    });

    it('finds a trend in ms per minute — a clock that slowly walks off', () => {
        // +1 ms every 16 beats at 500 ms a beat = +1 ms per 8 s = 7.5 ms/min.
        const walking = Array.from({ length: 20 }, (_, i) => sample(i * 16, i));
        expect(summarizeDrift(walking).trendMsPerMin).toBeCloseTo(7.5, 6);
        const flat = Array.from({ length: 20 }, (_, i) => sample(i * 16, 5));
        expect(summarizeDrift(flat).trendMsPerMin).toBeCloseTo(0, 9);
    });
});
