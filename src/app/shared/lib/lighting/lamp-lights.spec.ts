import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { lightingAtMinute } from './lighting-clock';
import {
    LampSchedule,
    bandedGlowAlpha,
    smoothGlowAlpha,
    igniteDurationMs,
    igniteLevel,
    lampDip,
    lampFlame,
    lampSeed,
    lampThreshold,
} from './lamp-lights';
import type { LampLightDef } from './lamp-lights';

/**
 * Lamp lights (owner 2026-10-22, square v4): lamps that come on one by one
 * at dusk, sputter as they light, waver once lit, and under reduced motion
 * are simply on or off. Every rule is a function of (lamp id, dusk, time),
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
    it('arriving after dark finds the lamps already burning, not sputtering', () => {
        const states = new LampSchedule(LAMPS).update(1, 50_000, false);
        expect(states.every(state => state.lit && !state.igniting)).toBe(true);
        expect(states.every(state => state.level > 0.5)).toBe(true);
    });

    it('a lamp whose threshold dusk crosses sputters, then settles at full', () => {
        const [first] = LAMPS;
        const schedule = new LampSchedule([first]);
        const threshold = lampThreshold(first.id);
        schedule.update(threshold - 0.01, 0, false);
        const [caught] = schedule.update(threshold + 0.001, 1000, false);
        expect(caught.lit).toBe(true);
        expect(caught.igniting).toBe(true);
        const seed = lampSeed(first.id);
        const levels = Array.from({ length: 40 }, (_, i) => igniteLevel(i * 10, seed));
        // It blinks: it drops back down at least once before it is fully lit.
        const dips = levels.slice(1).filter((level, i) => level < levels[i] - 0.3).length;
        expect(dips).toBeGreaterThanOrEqual(1);
        const settled = schedule.update(threshold + 0.001, 1000 + igniteDurationMs(seed) + 1, false)[0];
        expect(settled.igniting).toBe(false);
        expect(settled.level).toBeGreaterThan(1 - tuning.flickerAmount - tuning.dipDepth - 0.01);
    });

    it('the sputter is the same every time for the same lamp, and differs between lamps', () => {
        const curve = (id: string) => Array.from({ length: 30 }, (_, i) => igniteLevel(i * 25, lampSeed(id)));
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

    it('stays within its waver and its rare dip, and never goes dark', () => {
        let min = Infinity;
        let max = -Infinity;
        for (let t = 0; t < 60_000; t += 7) {
            const value = lampFlame(t, lampSeed('lamp-5'));
            min = Math.min(min, value);
            max = Math.max(max, value);
        }
        expect(max).toBeLessThanOrEqual(1 + tuning.flickerAmount + 1e-9);
        expect(min).toBeGreaterThanOrEqual((1 - tuning.flickerAmount) * (1 - tuning.dipDepth) - 1e-9);
        expect(max - min).toBeGreaterThan(tuning.flickerAmount);
    });

    it('dips are short and decided per window, the same for everybody', () => {
        const seed = lampSeed('lamp-7');
        let dipping = 0;
        for (let t = 0; t < tuning.dipWindowMs * 40; t += 10) if (lampDip(t, seed) > 0) dipping += 10;
        // About dipChance of the windows hold one dip of dipMs.
        expect(dipping).toBeGreaterThan(0);
        expect(dipping).toBeLessThanOrEqual(40 * tuning.dipMs + 10);
        expect(lampDip(12_345, seed)).toBe(lampDip(12_345, seed));
    });
});

describe('reduced motion', () => {
    it('no sputter, no flicker, no fade: on at exactly 1, off at exactly 0', () => {
        const [first] = LAMPS;
        const schedule = new LampSchedule([first]);
        const threshold = lampThreshold(first.id);
        schedule.update(0, 0, true);
        const on = schedule.update(threshold + 0.01, 10, true)[0];
        expect(on).toMatchObject({ lit: true, igniting: false, level: 1 });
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
