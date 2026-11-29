import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { squareWeatherReadyGate } from './square-weather-gate';

/**
 * The square's fade-in waits on its weather, but a weather that never comes
 * never holds the square (owner playtest 2026-11-29). On a fake clock, so the
 * cap is exact.
 */
describe('squareWeatherReadyGate', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('opens as soon as the weather is up, well inside the cap', async () => {
        let up!: () => void;
        const gate = squareWeatherReadyGate(new Promise<void>(resolve => (up = resolve)), 2000);
        let verdict: string | undefined;
        void gate.then(v => (verdict = v));
        await vi.advanceTimersByTimeAsync(150);
        expect(verdict).toBeUndefined();
        up();
        await vi.advanceTimersByTimeAsync(0);
        expect(verdict).toBe('ready');
        // Nothing is left on the clock behind it.
        expect(vi.getTimerCount()).toBe(0);
    });

    it('gives up at the cap, to the millisecond, when the weather never comes', async () => {
        const gate = squareWeatherReadyGate(new Promise<void>(() => undefined), 2000);
        let verdict: string | undefined;
        void gate.then(v => (verdict = v));
        await vi.advanceTimersByTimeAsync(1999);
        expect(verdict).toBeUndefined();
        await vi.advanceTimersByTimeAsync(1);
        expect(verdict).toBe('timed-out');
    });

    it('a failed read opens it too: the square shows its own sky', async () => {
        const gate = squareWeatherReadyGate(Promise.reject(new Error('save read failed')), 2000);
        await vi.advanceTimersByTimeAsync(0);
        await expect(gate).resolves.toBe('ready');
    });
});
