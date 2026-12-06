import { describe, expect, it } from 'vitest';
import { HungerStop } from './hunger-stop';

/**
 * The hunger stop's bookkeeping (#5509, `hunger-stop.ts`), without a
 * walker: when a held walk stops, and what lets it walk again. The walker's
 * side, through its real update loop, is `dungeon-player-hunger-stop.spec.ts`.
 */
describe('HungerStop', () => {
    it('records the first level it sees without stopping (a floor entered hungry)', () => {
        const stop = new HungerStop();
        expect(stop.observe(2, true)).toBeNull();
        expect(stop.holding).toBe(false);
    });

    it('stops a held walk on each rise, and says which line', () => {
        const stop = new HungerStop();
        stop.observe(0, true);
        expect(stop.observe(0, true)).toBeNull();
        expect(stop.observe(1, true)).toBe(1);
        expect(stop.holding).toBe(true);
        stop.release(false);
        expect(stop.holding).toBe(false);
        expect(stop.observe(2, true)).toBe(2);
        stop.release(false);
        expect(stop.observe(3, true)).toBe(3);
        expect(stop.holding).toBe(true);
    });

    it('keeps the stop while the direction stays held, and ends it on a release', () => {
        const stop = new HungerStop();
        stop.observe(0, true);
        stop.observe(1, true);
        for (let i = 0; i < 5; i++) {
            stop.release(true);
            expect(stop.observe(1, true)).toBeNull();
            expect(stop.holding).toBe(true);
        }
        stop.release(false);
        expect(stop.holding).toBe(false);
    });

    it('does not stop a leader who is standing when the line is crossed', () => {
        const stop = new HungerStop();
        stop.observe(0, false);
        expect(stop.observe(1, false)).toBeNull();
        expect(stop.holding).toBe(false);
        // …and the rise is spent: the next press walks.
        expect(stop.observe(1, true)).toBeNull();
        expect(stop.holding).toBe(false);
    });

    it('stops again after the leader ate and the belly drains past the same line', () => {
        const stop = new HungerStop();
        stop.observe(1, true);
        stop.observe(0, true);
        expect(stop.observe(1, true)).toBe(1);
    });

    it('starving, every step needs a fresh press', () => {
        const stop = new HungerStop();
        stop.observe(3, true);
        stop.stepped(3);
        expect(stop.holding).toBe(true);
        stop.release(false);
        expect(stop.holding).toBe(false);
        stop.stepped(3);
        expect(stop.holding).toBe(true);
    });

    it('lets a step above empty carry on', () => {
        const stop = new HungerStop();
        for (const level of [0, 1, 2] as const) {
            stop.stepped(level);
            expect(stop.holding).toBe(false);
        }
    });

    it('forgets everything on reset', () => {
        const stop = new HungerStop();
        stop.observe(0, true);
        stop.observe(1, true);
        stop.reset();
        expect(stop.holding).toBe(false);
        expect(stop.observe(3, true)).toBeNull();
    });
});
