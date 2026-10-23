import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { LampSchedule, igniteDurationMs, lampDip, lampSeed, lampThreshold } from './lamp-lights';

/**
 * Lit windows (square v5): `LampSchedule` on `BALANCE.windowLights`. The
 * houses come on one by one as the evening deepens — staggered like the
 * lamps — with no sputter and no dips, and at most a faint breath.
 */

const tuning = BALANCE.windowLights;
const windows = Array.from({ length: 11 }, (_, i) => ({ id: `house-${i}-w0` }));
const schedule = () => new LampSchedule(windows, () => tuning);

describe('the window schedule', () => {
    it('each window has its own threshold inside the evening, and they are staggered', () => {
        const thresholds = windows.map(w => lampThreshold(w.id, tuning));
        for (const t of thresholds) {
            expect(t).toBeGreaterThanOrEqual(tuning.onDusk.from);
            expect(t).toBeLessThanOrEqual(tuning.onDusk.to);
        }
        expect(new Set(thresholds.map(t => t.toFixed(4))).size).toBe(windows.length);
        expect(Math.max(...thresholds) - Math.min(...thresholds)).toBeGreaterThan(0.2);
        expect(schedule().thresholds().map(row => row.threshold)).toEqual(thresholds);
    });

    it('comes on in order of threshold as the dusk rises', () => {
        const s = schedule();
        s.update(0, 0, false);
        const order = windows.map(w => ({ id: w.id, at: lampThreshold(w.id, tuning) })).sort((a, b) => a.at - b.at);
        const mid = (order[4].at + order[5].at) / 2;
        const lit = s.update(mid, 1000, false).filter(state => state.lit).map(state => state.id);
        expect(new Set(lit)).toEqual(new Set(order.slice(0, 5).map(row => row.id)));
    });

    it('arriving after dark finds every window already on, none still switching', () => {
        const states = schedule().update(1, 5000, false);
        expect(states.every(state => state.lit && !state.igniting)).toBe(true);
    });

    it('switching on is one short half-lit step and a quick ramp, no sputter', () => {
        expect(tuning.ignite).toHaveLength(1);
        const id = windows[0].id;
        expect(igniteDurationMs(lampSeed(id), tuning)).toBeLessThan(800);
        const s = schedule();
        s.update(0, 0, false);
        const levels: number[] = [];
        for (let t = 0; t <= 1000; t += 20) levels.push(s.update(1, 1000 + t, false)[0].level);
        // Never back down by more than the faint breath once it has started rising.
        for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeGreaterThanOrEqual(levels[i - 1] - 2 * tuning.flickerAmount);
    });

    it('once lit it barely breathes and never dips', () => {
        const s = schedule();
        s.update(1, 0, false);
        let low = Infinity;
        let high = -Infinity;
        for (let t = 0; t < 60_000; t += 97) {
            const level = s.update(1, t, false)[0].level;
            low = Math.min(low, level);
            high = Math.max(high, level);
            expect(lampDip(t, lampSeed(windows[0].id), tuning)).toBe(0);
        }
        expect(high - low).toBeLessThanOrEqual(2 * tuning.flickerAmount + 1e-9);
    });

    it('reduced motion: steady, exactly on or off', () => {
        const s = schedule();
        s.update(0, 0, true);
        for (let t = 0; t < 5000; t += 250) {
            for (const state of s.update(1, t, true)) expect(state.level).toBe(1);
        }
        expect(schedule().update(0, 0, true).every(state => state.level === 0)).toBe(true);
    });

    it('lamps keep their own numbers: a window tuning does not change a lamp', () => {
        expect(lampThreshold('w-bridge-n')).toBe(lampThreshold('w-bridge-n', BALANCE.lampLights));
        expect(lampThreshold('w-bridge-n')).not.toBe(lampThreshold('w-bridge-n', tuning));
    });
});
