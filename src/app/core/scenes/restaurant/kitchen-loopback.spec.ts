import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { initKitchen } from '../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenSetup } from '../../../shared/lib/kitchen/kitchen-machine';
import { KitchenLoopback } from './kitchen-loopback';

const TICK_MS = 1000 / BALANCE.restaurant.tickHz;

const SETUP: KitchenSetup = {
    seed: 42,
    blueprintId: 'diner',
    menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
    chefs: [{ peer: 'solo', species: '0025' }],
    countdownSeconds: 0,
    serviceSeconds: 30,
};

function rig(setup: KitchenSetup = SETUP) {
    let now = 1000;
    const loop = new KitchenLoopback(setup, () => now);
    return {
        loop,
        wait(ms: number) {
            now += ms;
            return loop.advance();
        },
    };
}

describe('the solo kitchen (doc 45 §3.2)', () => {
    it('starts on the machine’s own tick 0 and steps one tick per 50 ms of wall time', () => {
        const { loop, wait } = rig();
        expect(loop.state).toEqual(initKitchen(SETUP));
        expect(wait(TICK_MS * 3)).toBe(3);
        expect(loop.state.tick).toBe(3);
        expect(loop.prev.tick).toBe(2);
    });

    it('stamps queued intents onto the next tick, once, sequenced like the wire', () => {
        const { loop, wait } = rig();
        const x0 = loop.state.chefs[0].x;
        loop.submit({ kind: 'mv', d: 3, x: x0, y: loop.state.chefs[0].y });
        // Nothing due yet: the intent waits for the tick it arrived before.
        expect(wait(1)).toBe(0);
        expect(loop.state.chefs[0].move).toBe(0);
        wait(TICK_MS);
        expect(loop.state.chefs[0].move).toBe(3);
        expect(loop.state.chefs[0].x).toBeGreaterThan(x0);
        expect(loop.state.seen[0]).toBe(1);
        // Applied once: a later tick carries no second copy.
        wait(TICK_MS);
        expect(loop.state.seen[0]).toBe(1);
    });

    it('never runs away: a stalled frame steps at most the runner’s catch-up cap', () => {
        const { loop, wait } = rig();
        expect(wait(TICK_MS * 100)).toBe(BALANCE.restaurant.maxCatchUpTicks);
        expect(loop.state.tick).toBe(BALANCE.restaurant.maxCatchUpTicks);
    });

    it('pauses solo: time while hidden is not service time', () => {
        const { loop, wait } = rig();
        wait(TICK_MS * 2);
        loop.pause();
        expect(wait(TICK_MS * 10)).toBe(0);
        loop.resume();
        expect(wait(TICK_MS)).toBe(1);
        expect(loop.state.tick).toBe(3);
    });

    it('plays a whole headless service to `ended` and then stops stepping', () => {
        const { loop, wait } = rig();
        const endTick = loop.state.clock.end;
        let guard = 0;
        while (!loop.ended && guard++ < endTick) wait(TICK_MS);
        expect(loop.state.phase).toBe('ended');
        expect(loop.state.tick).toBe(endTick);
        expect(wait(TICK_MS * 4)).toBe(0);
        loop.submit({ kind: 'mv', d: 1, x: 0, y: 0 });
        expect(loop.state.tick).toBe(endTick);
    });
});
