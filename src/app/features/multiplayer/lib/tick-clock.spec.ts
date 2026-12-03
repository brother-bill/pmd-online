import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@singularity/pmd-contracts';
import { TickClock } from './tick-clock';

const P = 100;

describe('TickClock: a relay tick stamped on its grid, not on its arrival (owner 2026-12-03)', () => {
    it('takes the first arrival as it is', () => {
        expect(new TickClock(P).stamp(12_345)).toBe(12_345);
    });

    it('absorbs arrival jitter: stamps stay a tick apart within a few ms', () => {
        const rand = mulberry32(7);
        const clock = new TickClock(P);
        const stamps: number[] = [];
        const arrivals: number[] = [];
        // Ticks every 100 ms, each landing 0-40 ms late (a busy main thread, a jittery link).
        for (let k = 0; k < 200; k++) {
            const arrival = 1_000 + k * P + rand() * 40;
            arrivals.push(arrival);
            stamps.push(clock.stamp(arrival));
        }
        const spacing = (xs: number[]) => xs.slice(1).map((x, i) => x - xs[i]);
        const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
        // Arrivals are spread over ~80 ms of spacing; stamps over a fraction of that.
        expect(spread(spacing(arrivals.slice(20)))).toBeGreaterThan(60);
        expect(spread(spacing(stamps.slice(20)))).toBeLessThan(12);
        // And they stay with the arrivals, never drifting off.
        for (let k = 20; k < stamps.length; k++) expect(Math.abs(stamps[k] - arrivals[k])).toBeLessThan(40);
    });

    it('two ticks that queued behind one stall are still a tick apart', () => {
        const clock = new TickClock(P);
        for (let k = 0; k <= 10; k++) clock.stamp(k * P);
        // Ticks 11 and 12 both land at 1,250 (a 150 ms stall).
        const a = clock.stamp(1_250);
        const b = clock.stamp(1_251);
        expect(b - a).toBeGreaterThanOrEqual(P * 0.85);
        // Never more than a tick ahead of the arrival.
        expect(b).toBeLessThanOrEqual(1_251 + P);
    });

    it('counts the ticks a quiet room skipped, and starts afresh after a long silence', () => {
        const clock = new TickClock(P);
        clock.stamp(0);
        clock.stamp(100);
        // Nothing moved for three ticks: the next is four periods on.
        expect(clock.stamp(503)).toBeCloseTo(500.3, 6);
        expect(clock.stamp(60_000)).toBe(60_000);
        clock.reset();
        expect(clock.stamp(60_010)).toBe(60_010);
    });

    it('is never decreasing', () => {
        const rand = mulberry32(11);
        const clock = new TickClock(P);
        let last = -Infinity;
        let now = 0;
        for (let k = 0; k < 500; k++) {
            now += rand() < 0.2 ? rand() * 5 : P + (rand() - 0.5) * 80;
            const stamp = clock.stamp(now);
            expect(stamp).toBeGreaterThanOrEqual(last);
            last = stamp;
        }
    });
});
