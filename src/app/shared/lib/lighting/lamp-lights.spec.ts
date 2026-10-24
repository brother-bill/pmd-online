import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { lightingAtMinute } from './lighting-clock';
import {
    LampSchedule,
    bandedGlowAlpha,
    smoothGlowAlpha,
    igniteDurationMs,
    igniteLevel,
    lampEase,
    lampFlame,
    lampFlicker,
    lampNoise,
    lampSeed,
    lampThreshold,
} from './lamp-lights';
import type { LampLightDef } from './lamp-lights';

/**
 * Lamp lights (owner 2026-10-22, square v4): lamps that come on one by one
 * at dusk, ease up as they light (no sputter since 2026-10-24), breathe
 * gently once lit (level and reach together), and under reduced motion are
 * simply on or off. Every rule is a function of (lamp id, dusk, time),
 * so the same lamp lights first, and flickers the same way, for everyone.
 */

const lamp = (id: string): LampLightDef => ({ id, x: 0, y: 0, light: { x: 0, y: -27 } });
const LAMPS = Array.from({ length: 12 }, (_, i) => lamp(`lamp-${i + 1}`));
const tuning = BALANCE.lampLights;

describe('when each lamp comes on', () => {
    it('a seeded threshold inside the dusk window, the same on every call', () => {
        for (const { id } of LAMPS) {
            const threshold = lampThreshold(id);
            expect(threshold).toBeGreaterThanOrEqual(tuning.onDusk.from);
            expect(threshold).toBeLessThan(tuning.onDusk.to);
            expect(lampThreshold(id)).toBe(threshold);
        }
    });

    it('staggered: twelve lamps light at (nearly) twelve different moments, not all at once', () => {
        const thresholds = LAMPS.map(({ id }) => lampThreshold(id));
        expect(new Set(thresholds.map(t => t.toFixed(3))).size).toBe(thresholds.length);
        expect(Math.max(...thresholds) - Math.min(...thresholds)).toBeGreaterThan((tuning.onDusk.to - tuning.onDusk.from) / 2);
    });

    it('nothing lit by day; all lit by full dusk — on the town clock\'s own curve', () => {
        const schedule = new LampSchedule(LAMPS);
        const noon = lightingAtMinute(12 * 60).duskMix;
        const night = lightingAtMinute(22 * 60).duskMix;
        expect(schedule.update(noon, 0, false).every(state => !state.lit && state.level === 0)).toBe(true);
        expect(schedule.update(night, 1000, false).every(state => state.lit)).toBe(true);
    });
});

describe('lighting up', () => {
    it('arriving after dark finds the lamps already burning, not lighting', () => {
        const states = new LampSchedule(LAMPS).update(1, 50_000, false);
        expect(states.every(state => state.lit && !state.igniting)).toBe(true);
        expect(states.every(state => state.level > 0.9)).toBe(true);
    });

    it('a lamp whose threshold dusk crosses eases up once, no strobe, and settles at full', () => {
        const [first] = LAMPS;
        const schedule = new LampSchedule([first]);
        const threshold = lampThreshold(first.id);
        schedule.update(threshold - 0.01, 0, false);
        const [caught] = schedule.update(threshold + 0.001, 1000, false);
        expect(caught).toMatchObject({ lit: true, igniting: true });
        const seed = lampSeed(first.id);
        const total = igniteDurationMs(seed);
        // Monotone from dark to full: it never drops back down.
        const levels = Array.from({ length: 101 }, (_, i) => igniteLevel((total * i) / 100, seed));
        expect(levels[0]).toBe(0);
        expect(levels[100]).toBe(1);
        for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeGreaterThanOrEqual(levels[i - 1]);
        // Soft at both ends (a smoothstep): the first and last 5% of the ramp move it under 1%.
        expect(lampEase(0.05)).toBeLessThan(0.01);
        expect(1 - lampEase(0.95)).toBeLessThan(0.01);
        const settled = schedule.update(threshold + 0.001, 1000 + total + 1, false)[0];
        expect(settled.igniting).toBe(false);
        expect(settled.level).toBeGreaterThan(1 - tuning.flickerAmount - 1e-9);
    });

    it('the rise takes 0.3-0.6 s, after a stagger of its own, and its reach grows in with it', () => {
        expect(tuning.ignite).toHaveLength(0);
        const rises = LAMPS.map(({ id }) => {
            const seed = lampSeed(id);
            let start = 0;
            while (igniteLevel(start, seed) === 0) start += 5;
            return { start, rise: igniteDurationMs(seed) - start };
        });
        for (const { start, rise } of rises) {
            expect(start).toBeLessThanOrEqual(tuning.igniteDelayMs + 5);
            expect(rise).toBeGreaterThanOrEqual(300 - 5);
            expect(rise).toBeLessThanOrEqual(600);
        }
        // Lamps crossing together come on at different moments.
        expect(new Set(rises.map(row => Math.round(row.start / 50))).size).toBeGreaterThan(LAMPS.length / 2);
        const [first] = LAMPS;
        const schedule = new LampSchedule([first]);
        schedule.update(0, 0, false);
        const at = (ms: number) => schedule.update(1, ms, false)[0];
        // It starts at igniteReachFrom of its radius (give or take its breath)…
        expect(Math.abs(at(1).reach / tuning.igniteReachFrom - 1)).toBeLessThanOrEqual(tuning.flickerReach + 1e-9);
        let last = 0;
        for (let ms = 1; ms <= igniteDurationMs(lampSeed(first.id)); ms += 20) {
            const { reach } = at(ms);
            expect(reach).toBeGreaterThanOrEqual(last - 0.01);
            last = reach;
        }
        // …and ends at all of it.
        expect(Math.abs(at(igniteDurationMs(lampSeed(first.id)) + 1).reach - 1)).toBeLessThanOrEqual(tuning.flickerReach + 1e-9);
    });

    it('the ignition is the same every time for the same lamp, and differs between lamps', () => {
        const curve = (id: string) => Array.from({ length: 30 }, (_, i) => igniteLevel(i * 40, lampSeed(id)));
        expect(curve('lamp-1')).toEqual(curve('lamp-1'));
        const shapes = new Set(LAMPS.map(({ id }) => JSON.stringify(curve(id))));
        expect(shapes.size).toBeGreaterThan(1);
    });

    it('goes out below its threshold less the hysteresis, fading rather than cutting', () => {
        const [first] = LAMPS;
        const schedule = new LampSchedule([first]);
        const threshold = lampThreshold(first.id);
        schedule.update(1, 0, false);
        // Just under the threshold: still lit (no chatter at the edge).
        expect(schedule.update(threshold - tuning.offHysteresis / 2, 100, false)[0].lit).toBe(true);
        const out = schedule.update(threshold - tuning.offHysteresis - 0.01, 200, false)[0];
        expect(out.lit).toBe(false);
        expect(out.level).toBeGreaterThan(0);
        expect(schedule.update(0, 200 + tuning.fadeOutMs / 2, false)[0].level).toBeGreaterThan(0);
        expect(schedule.update(0, 200 + tuning.fadeOutMs, false)[0].level).toBe(0);
    });
});

describe('the flame', () => {
    it('is deterministic: the same lamp, the same instant, the same light', () => {
        for (const t of [0, 1234, 98_765]) {
            expect(lampFlame(t, lampSeed('lamp-3'))).toBe(lampFlame(t, lampSeed('lamp-3')));
        }
    });

    it('is subtle: within ±flickerAmount, and it does move', () => {
        let min = Infinity;
        let max = -Infinity;
        for (let t = 0; t < 120_000; t += 7) {
            const value = lampFlame(t, lampSeed('lamp-5'));
            min = Math.min(min, value);
            max = Math.max(max, value);
        }
        expect(tuning.flickerAmount).toBeLessThanOrEqual(0.05);
        expect(max).toBeLessThanOrEqual(1 + tuning.flickerAmount + 1e-9);
        expect(min).toBeGreaterThanOrEqual(1 - tuning.flickerAmount - 1e-9);
        expect(max - min).toBeGreaterThan(tuning.flickerAmount);
    });

    it('is slow and smooth: no jumps, even frame to frame at 60 fps', () => {
        // The steepest the noise can move is 1.5 × its range per unit, at
        // the lamp's rate (≤ flickerHz.high) and the octave's 2.17×; at 60 fps
        // a frame moves the level well under a tenth of a percent.
        const seed = lampSeed('lamp-8');
        let steepest = 0;
        for (let t = 0; t < 60_000; t += 1000 / 60) {
            steepest = Math.max(steepest, Math.abs(lampFlame(t + 1000 / 60, seed) - lampFlame(t, seed)));
        }
        expect(steepest).toBeLessThan(0.003);
        // Continuous across the noise's whole-number knots.
        expect(Math.abs(lampNoise(3 - 1e-9, 7) - lampNoise(3, 7))).toBeLessThan(1e-6);
    });

    it('each lamp has its own phase and rate', () => {
        const at = (id: string) => Array.from({ length: 20 }, (_, i) => lampFlicker(i * 500, lampSeed(id)).toFixed(4)).join();
        expect(new Set(LAMPS.map(({ id }) => at(id))).size).toBe(LAMPS.length);
    });

    it('its reach breathes with its level, a few percent', () => {
        const [first] = LAMPS;
        const schedule = new LampSchedule([first]);
        schedule.update(1, 0, false);
        let lo = Infinity;
        let hi = -Infinity;
        for (let t = 0; t < 60_000; t += 50) {
            const { level, reach } = schedule.update(1, t, false)[0];
            // Together: both are the same drift, scaled.
            expect((reach - 1) / tuning.flickerReach).toBeCloseTo((level - 1) / tuning.flickerAmount, 6);
            lo = Math.min(lo, reach);
            hi = Math.max(hi, reach);
        }
        expect(hi).toBeLessThanOrEqual(1 + tuning.flickerReach + 1e-9);
        expect(lo).toBeGreaterThanOrEqual(1 - tuning.flickerReach - 1e-9);
        expect(hi - lo).toBeGreaterThan(tuning.flickerReach);
        expect(tuning.flickerReach).toBeLessThanOrEqual(0.05);
    });
});

describe('reduced motion', () => {
    it('no ignition, no flicker, no fade: on at exactly 1, off at exactly 0, full reach', () => {
        const [first] = LAMPS;
        const schedule = new LampSchedule([first]);
        const threshold = lampThreshold(first.id);
        schedule.update(0, 0, true);
        const on = schedule.update(threshold + 0.01, 10, true)[0];
        expect(on).toMatchObject({ lit: true, igniting: false, level: 1, reach: 1 });
        for (const t of [20, 500, 7000]) expect(schedule.update(1, t, true)[0].level).toBe(1);
        expect(schedule.update(0, 8000, true)[0].level).toBe(0);
    });
});

describe('the glow is pixel art', () => {
    it('banded: a handful of flat steps from the centre out, zero at the rim', () => {
        const levels = new Set<number>();
        for (let x = -20; x <= 20; x++) levels.add(bandedGlowAlpha(x, 0, 20, 10, tuning.bands));
        expect(levels.size).toBeLessThanOrEqual(tuning.bands + 1);
        expect(bandedGlowAlpha(0, 0, 20, 10, tuning.bands)).toBe(1);
        expect(bandedGlowAlpha(20, 0, 20, 10, tuning.bands)).toBe(0);
        expect(bandedGlowAlpha(0, 10, 20, 10, tuning.bands)).toBe(0);
        // Monotone outward.
        let last = 1;
        for (let x = 0; x <= 20; x++) {
            const value = bandedGlowAlpha(x, 0, 20, 10, tuning.bands);
            expect(value).toBeLessThanOrEqual(last);
            last = value;
        }
    });
});

describe('the smooth glow (square v5)', () => {
    it('one gradient: 1 at the centre, 0 at the rim, falling by small steps all the way', () => {
        expect(smoothGlowAlpha(0, 0, 10, 10)).toBe(1);
        expect(smoothGlowAlpha(10, 0, 10, 10)).toBe(0);
        expect(smoothGlowAlpha(0, 5, 20, 5)).toBe(0);
        const values = new Set<number>();
        let last = smoothGlowAlpha(0.5, 0, 10, 10);
        for (let x = 1.5; x < 10; x += 1) {
            const value = smoothGlowAlpha(x, 0, 10, 10);
            expect(value).toBeLessThan(last);
            expect(last - value).toBeLessThan(0.2);
            values.add(value);
            last = value;
        }
        expect(values.size).toBe(9);
        // No edge at the rim: the last texel in is nearly nothing.
        expect(smoothGlowAlpha(9.5, 0, 10, 10)).toBeLessThan(0.02);
    });

    it('carries the banded glow\'s light (area integral within 2%)', () => {
        let banded = 0;
        let smooth = 0;
        for (let y = -20; y < 20; y += 0.25) {
            for (let x = -20; x < 20; x += 0.25) {
                banded += bandedGlowAlpha(x, y, 20, 20, tuning.bands);
                smooth += smoothGlowAlpha(x, y, 20, 20);
            }
        }
        expect(Math.abs(smooth / banded - 1)).toBeLessThan(0.02);
    });
});
