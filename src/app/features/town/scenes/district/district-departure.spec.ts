import { describe, expect, it, vi } from 'vitest';
import { runDeparture, type DepartureFailure, type DepartureSteps, type DepartureTimers } from './district-departure';

/**
 * A road out never ends on a black screen with no way out (owner prod
 * 2026-11-28: a fresh save that skipped the tutorial faded to black walking
 * out of its camp and stayed there). Every branch, on plain promises and a
 * hand-driven clock.
 */

/** A clock the test fires by hand. */
function manualTimers() {
    const pending = new Map<number, () => void>();
    let next = 0;
    const timers: DepartureTimers = {
        set: fn => { pending.set(++next, fn); return next; },
        clear: handle => { pending.delete(handle as number); },
    };
    return {
        timers,
        get armed() { return pending.size; },
        fire() {
            const due = [...pending.entries()];
            pending.clear();
            for (const [, fn] of due) fn();
        },
    };
}

function deferred<T = void>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

function road(overrides: Partial<DepartureSteps> = {}) {
    const state = { live: true, leaving: false, hidden: false };
    const givenBack: { reason: DepartureFailure; error?: unknown }[] = [];
    const steps: DepartureSteps = {
        fade: async () => undefined,
        handOff: () => undefined,
        live: () => state.live,
        leaving: () => state.leaving,
        hidden: () => state.hidden,
        giveBack: (reason, error) => givenBack.push(error === undefined ? { reason } : { reason, error }),
        ...overrides,
    };
    return { steps, state, givenBack };
}

describe('runDeparture', () => {
    it('settles quietly once Phaser has taken the handoff', async () => {
        const clock = manualTimers();
        const { steps, state, givenBack } = road();
        steps.handOff = () => { state.leaving = true; };
        await runDeparture(steps, 10_000, clock.timers).done;
        expect(givenBack).toEqual([]);
        expect(clock.armed).toBe(0);
    });

    it('gives the map back at once when the handoff is refused (the square never built: the owner\'s black screen)', async () => {
        const clock = manualTimers();
        const handOff = vi.fn();
        const { steps, givenBack } = road({ handOff });
        await runDeparture(steps, 10_000, clock.timers).done;
        expect(handOff).toHaveBeenCalledOnce();
        expect(givenBack).toEqual([{ reason: 'refused' }]);
        expect(clock.armed).toBe(0);
    });

    it('gives the map back when the handoff throws (the request it waited on failed)', async () => {
        const clock = manualTimers();
        const failure = new Error('504 Gateway Timeout');
        const { steps, givenBack } = road({ handOff: async () => { throw failure; } });
        await runDeparture(steps, 10_000, clock.timers).done;
        expect(givenBack).toEqual([{ reason: 'error', error: failure }]);
    });

    it('gives the map back when nothing has handed off in time, and a late handoff does nothing', async () => {
        const clock = manualTimers();
        const waiting = deferred();
        const { steps, state, givenBack } = road({ handOff: () => waiting.promise });
        const departure = runDeparture(steps, 10_000, clock.timers);
        await Promise.resolve();
        clock.fire();
        await departure.done;
        expect(givenBack).toEqual([{ reason: 'timeout' }]);
        // What it waited on answers after all: given back is given back.
        state.leaving = true;
        waiting.resolve();
        await waiting.promise;
        expect(givenBack).toHaveLength(1);
    });

    it('a handoff still on its way at the time limit is watched on, and gives the map back if it fails after it', async () => {
        const clock = manualTimers();
        const chunk = deferred();
        const { steps, state, givenBack } = road({ handOff: () => chunk.promise });
        // `BaseScene.handingOff` from the ask: the next scene's code is downloading.
        state.leaving = true;
        const departure = runDeparture(steps, 10_000, clock.timers);
        await Promise.resolve();
        clock.fire();
        expect(givenBack).toEqual([]);
        expect(clock.armed).toBe(1);
        state.leaving = false;
        const failure = new Error('the chunk never came');
        chunk.reject(failure);
        await departure.done;
        expect(givenBack).toEqual([{ reason: 'error', error: failure }]);
        expect(clock.armed).toBe(0);
    });

    it('a fade that never settles (a wedged loop) is the same time limit', async () => {
        const clock = manualTimers();
        const handOff = vi.fn();
        const { steps, givenBack } = road({ fade: () => new Promise<void>(() => undefined), handOff });
        const departure = runDeparture(steps, 10_000, clock.timers);
        clock.fire();
        await departure.done;
        expect(givenBack).toEqual([{ reason: 'timeout' }]);
        expect(handOff).not.toHaveBeenCalled();
    });

    it('waits out a hidden tab rather than calling it a failure', async () => {
        const clock = manualTimers();
        const fading = deferred();
        const { steps, state, givenBack } = road({ fade: () => fading.promise });
        steps.handOff = () => { state.leaving = true; };
        state.hidden = true;
        const departure = runDeparture(steps, 10_000, clock.timers);
        clock.fire();
        clock.fire();
        expect(givenBack).toEqual([]);
        expect(clock.armed).toBe(1);
        state.hidden = false;
        fading.resolve();
        await departure.done;
        expect(givenBack).toEqual([]);
    });

    it('gives nothing back to a map that shut down meanwhile (somebody else took the screen)', async () => {
        const clock = manualTimers();
        const handOff = vi.fn();
        const { steps, state, givenBack } = road({ handOff });
        steps.fade = async () => { state.live = false; };
        await runDeparture(steps, 10_000, clock.timers).done;
        expect(handOff).not.toHaveBeenCalled();
        expect(givenBack).toEqual([]);
    });

    it('cancel settles it without giving anything back', async () => {
        const clock = manualTimers();
        const { steps, givenBack } = road({ fade: () => new Promise<void>(() => undefined) });
        const departure = runDeparture(steps, 10_000, clock.timers);
        departure.cancel();
        await departure.done;
        clock.fire();
        expect(givenBack).toEqual([]);
        expect(clock.armed).toBe(0);
    });
});
