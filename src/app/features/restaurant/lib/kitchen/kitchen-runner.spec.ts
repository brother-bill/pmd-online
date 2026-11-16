import { BALANCE } from '../../../../shared/config/balance.config';
import { KitchenRunner } from './kitchen-runner';

/**
 * The runner (doc 45 §3.2): wall time → ticks with an accumulator, capped
 * catch-up, and a clock it is handed rather than reads. Driven here by a
 * plain counter, which is the point of injecting it.
 */
describe('KitchenRunner', () => {
    let now = 0;
    const clock = () => now;
    beforeEach(() => {
        now = 1000;
    });

    it('turns 50 ms into one tick at 20 Hz, carrying the remainder', () => {
        const runner = new KitchenRunner(clock);
        runner.start();
        expect(runner.tickMs).toBe(1000 / BALANCE.restaurant.tickHz);
        now += 49;
        expect(runner.due()).toBe(0);
        now += 1;
        expect(runner.due()).toBe(1);
        now += 125;
        expect(runner.due()).toBe(2);
        expect(runner.alpha()).toBeCloseTo(0.5);
        now += 25;
        expect(runner.due()).toBe(1);
    });

    it('steps at most four catch-up ticks a frame and drops the rest (a stall slows, never fast-forwards)', () => {
        const runner = new KitchenRunner(clock);
        runner.start();
        now += 1000;
        expect(runner.due()).toBe(BALANCE.restaurant.maxCatchUpTicks);
        expect(runner.dropped).toBe(16 * 50);
        now += 50;
        expect(runner.due()).toBe(1);
    });

    it('counts nothing while paused (solo pauses on a hidden tab)', () => {
        const runner = new KitchenRunner(clock);
        runner.start();
        runner.pause();
        now += 10_000;
        expect(runner.due()).toBe(0);
        runner.resume();
        now += 50;
        expect(runner.due()).toBe(1);
    });

    it('stretches the tick for the kitchen-speed assist, and ignores a clock that steps back', () => {
        const slow = new KitchenRunner(clock, { speed: 0.7 });
        slow.start();
        expect(slow.tickMs).toBeCloseTo(50 / 0.7);
        now += 71;
        expect(slow.due()).toBe(0);
        now += 1;
        expect(slow.due()).toBe(1);
        now -= 500;
        expect(slow.due()).toBe(0);
    });

    it('starts counting on the first due() when never started', () => {
        const runner = new KitchenRunner(clock);
        expect(runner.due()).toBe(0);
        now += 100;
        expect(runner.due()).toBe(2);
    });
});
