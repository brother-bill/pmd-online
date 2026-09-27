import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../shared/config/balance.config';
import { DEFAULT_BLUEPRINT_ID, getBlueprint } from '../../shared/config/restaurant/blueprints';
import { initKitchen, stepKitchen, type KitchenState } from '../../shared/lib/kitchen/kitchen-machine';
import {
    cafe3dChefAt,
    cafe3dCustomerAt,
    cafe3dFrameOf,
    cafe3dLerpPoint,
    cafe3dMoved,
    type Cafe3dFrame,
} from './cafe-3d-interpolation';
import { Cafe3dSessionAdapter } from './cafe-3d-session';

/**
 * Owner playtest 2026-09-27: the 3D café's movement was "very choppy — it
 * feels like moving tile by tile". The machine ticks at 20 Hz and the view
 * drew each actor at its last tick's position, so a walking chef stood still
 * for most animation frames and then jumped. These pin the render-side fix:
 * draw `prev → cur` at `alpha` (the fraction of the tick the clock has
 * spent), for chefs AND customers, without the machine knowing.
 */

const TICK_MS = 1000 / BALANCE.restaurant.tickHz;
const FRAME_MS = 1000 / 60;

function kitchen(): KitchenState {
    const blueprint = getBlueprint(DEFAULT_BLUEPRINT_ID)!;
    return initKitchen({
        seed: 48,
        blueprintId: blueprint.id,
        menu: blueprint.defaultMenu,
        chefs: [{ peer: 'local-cafe3d', species: '0252' }],
        countdownSeconds: 0,
    });
}

/** A chef holding Left for `ticks` ticks: the applied states, in order. */
function heldWalk(ticks: number): KitchenState[] {
    let state = kitchen();
    const states = [state];
    const chef = state.chefs[0];
    state = stepKitchen(state, [{ c: 0, q: 1, i: { kind: 'mv', d: 7, x: chef.x, y: chef.y } }]);
    states.push(state);
    for (let tick = 1; tick < ticks; tick += 1) {
        state = stepKitchen(state, []);
        states.push(state);
    }
    return states;
}

/**
 * The frame a 60 Hz display draws at `t` ms, with tick `k` applied at
 * `k × TICK_MS` — what `KitchenSession.interpolation()` hands the view.
 */
function frameAt(states: readonly KitchenState[], t: number): Cafe3dFrame {
    const k = Math.min(states.length - 1, Math.floor(t / TICK_MS));
    const alpha = (t - k * TICK_MS) / TICK_MS;
    return cafe3dFrameOf({ prev: states[Math.max(0, k - 1)], cur: states[k], alpha }, states[k]);
}

describe('Café 3D interpolation (render-side, owner playtest 2026-09-27)', () => {
    it('lerps a point by alpha, clamped to the two ticks', () => {
        const from = { x: 100, y: 200 };
        const to = { x: 180, y: 160 };
        expect(cafe3dLerpPoint(from, to, 0)).toEqual({ x: 100, y: 200 });
        expect(cafe3dLerpPoint(from, to, 0.25)).toEqual({ x: 120, y: 190 });
        expect(cafe3dLerpPoint(from, to, 0.5)).toEqual({ x: 140, y: 180 });
        expect(cafe3dLerpPoint(from, to, 1)).toEqual({ x: 180, y: 160 });
        // A late frame (the next tick is overdue) holds at `to`, never overshoots.
        expect(cafe3dLerpPoint(from, to, 1.7)).toEqual({ x: 180, y: 160 });
        expect(cafe3dLerpPoint(from, to, -0.3)).toEqual({ x: 100, y: 200 });
        expect(cafe3dLerpPoint(from, to, Number.NaN)).toEqual({ x: 180, y: 160 });
    });

    it('draws a jump longer than a cell at once — a spawn, a restart, a checkpoint — instead of sliding it', () => {
        const cell = BALANCE.restaurant.cellUnits;
        expect(cafe3dLerpPoint({ x: 0, y: 0 }, { x: cell, y: 0 }, 0.5)).toEqual({ x: cell / 2, y: 0 });
        expect(cafe3dLerpPoint({ x: 0, y: 0 }, { x: cell + 1, y: 0 }, 0.5)).toEqual({ x: cell + 1, y: 0 });
        expect(cafe3dLerpPoint(undefined, { x: 5, y: 9 }, 0.5)).toEqual({ x: 5, y: 9 });
    });

    it('stands still with no interpolation to read (first tick, a spectator\'s first snapshot)', () => {
        const state = kitchen();
        expect(cafe3dFrameOf(null, state)).toEqual({ state, prev: state, alpha: 1 });
        // An interpolation for a different tick than the one being drawn is stale.
        const other = stepKitchen(state, []);
        expect(cafe3dFrameOf({ prev: state, cur: other, alpha: 0.5 }, state)).toEqual({ state, prev: state, alpha: 1 });
    });

    it('a held direction draws continuous motion at 60 Hz — every frame moves, none stops between ticks', () => {
        const states = heldWalk(5);
        // Precondition: the machine really moved the chef on every tick.
        for (let k = 1; k < states.length; k += 1) {
            expect(states[k].chefs[0].x, `tick ${k}`).toBeLessThan(states[k - 1].chefs[0].x);
        }

        const drawn: number[] = [];
        const quantized: number[] = [];
        for (let t = 2 * TICK_MS; t < (states.length - 1) * TICK_MS; t += FRAME_MS) {
            const frame = frameAt(states, t);
            drawn.push(cafe3dChefAt(frame, 0)!.x);
            quantized.push(frame.state.chefs[0].x);
        }
        const steps = drawn.slice(1).map((x, i) => drawn[i] - x);
        const stride = states[1].chefs[0].x - states[2].chefs[0].x;
        // Every frame advances, by about a third of a tick's stride at 60 Hz…
        for (const step of steps) {
            expect(step).toBeGreaterThan(0);
            expect(step).toBeLessThanOrEqual(stride * (FRAME_MS / TICK_MS) + 1e-6);
        }
        // …where the old per-tick drawing stood still on most frames and jumped.
        const stalls = quantized.slice(1).filter((x, i) => x === quantized[i]).length;
        expect(stalls).toBeGreaterThan(steps.length / 2);
    });

    it('the drawn chef is continuous across a tick boundary', () => {
        const states = heldWalk(4);
        const before = cafe3dChefAt(frameAt(states, 3 * TICK_MS - 1e-6), 0)!;
        const after = cafe3dChefAt(frameAt(states, 3 * TICK_MS), 0)!;
        expect(Math.abs(after.x - before.x)).toBeLessThan(1e-3);
    });

    it('matches customers across ticks by group id, not by array position', () => {
        const base = kitchen();
        const group = (id: number, x: number) => ({
            id,
            phase: 'walking' as const,
            members: [{ species: 'Chespin', dish: 'apple_slices', x, y: 512, path: [], seat: -1 }],
            table: -1,
            patience: 10,
            patienceMax: 10,
            timer: 0,
            angry: false,
        });
        // Group 7 is second a tick ago and first now (group 3 left); a group
        // that was not there a tick ago (9) is drawn where it is.
        const prev = { ...base, customers: [group(3, 0), group(7, 100)] } as unknown as KitchenState;
        const cur = { ...base, customers: [group(7, 132), group(9, 400)] } as unknown as KitchenState;
        const frame: Cafe3dFrame = { state: cur, prev, alpha: 0.5 };
        expect(cafe3dCustomerAt(frame, 7, 0)).toEqual({ x: 116, y: 512 });
        expect(cafe3dCustomerAt(frame, 9, 0)).toEqual({ x: 400, y: 512 });
        expect(cafe3dCustomerAt(frame, 3, 0)).toBeNull();
        expect(cafe3dCustomerAt(frame, 7, 1)).toBeNull();
    });

    it('"walking" is a tick-over-tick move, so it cannot flicker off between ticks', () => {
        const states = heldWalk(3);
        const chef = (k: number) => states[k].chefs[0];
        expect(cafe3dMoved(chef(1), chef(2))).toBe(true);
        // Two frames inside one tick read the SAME state; frame-over-frame
        // this read "stopped" on every frame but the first.
        expect(cafe3dMoved(chef(2), chef(2))).toBe(false);
        expect(cafe3dMoved(undefined, chef(2))).toBe(false);
    });

    it('the session adapter reads the session\'s interpolation and never steps the machine', () => {
        const states = heldWalk(3);
        const cur = states[2];
        let current: KitchenState | null = cur;
        const port = {
            current: () => current,
            interpolation: () => ({ prev: states[1], cur, alpha: 0.4 }),
            move: () => undefined,
            interact: () => undefined,
            work: () => undefined,
            submit: () => undefined,
        };
        const adapter = new Cafe3dSessionAdapter(port);
        expect(adapter.frame()).toEqual({ state: cur, prev: states[1], alpha: 0.4 });
        // A port with no interpolation at all draws the current state still.
        const bare = new Cafe3dSessionAdapter({ ...port, interpolation: undefined });
        expect(bare.frame()).toEqual({ state: cur, prev: cur, alpha: 1 });
        current = null;
        expect(adapter.frame()).toBeNull();
    });
});
