import { LibGamepadButton } from '@singularity/ngx-ui';
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { gridOf, initKitchen, stepKitchen } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenDir, KitchenIntent } from '../../../../shared/lib/kitchen/kitchen-protocol';
import { keyVector, moveDirFor } from '../kitchen-move-input';
import { KITCHEN_KEYS, TOUCH_PAD_ID, kitchenPadButtons, readKitchenPad } from './kitchen-bindings';
import type { KitchenButtonsFrame } from './kitchen-input';
import { KitchenInputMachine, WORK_RETRY_TICKS } from './kitchen-input';
import { facingTarget } from './kitchen-target';

/**
 * Every §6.1 binding → the intent it must produce (doc 45 R4).
 *
 * Driven against a real machine state on the Diner (`blueprints/diner.json`,
 * cell (x, y)): with the default menu the crate on (1,1) is apple_red, the
 * boards are (13,1)/(14,1), the sink (22,1) and the rack (22,2). The chef is
 * stood by hand, as `kitchen-machine.spec.ts` does.
 */

const U = BALANCE.restaurant.cellUnits;
const R = BALANCE.restaurant;
const W = 24;
const at = (x: number, y: number) => y * W + x;

function kitchen(): KitchenState {
    const s = initKitchen({
        seed: 7,
        blueprintId: 'diner',
        menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
        chefs: [{ peer: 'me', species: '0025' }],
        countdownSeconds: 0,
    });
    s.schedule = [];
    return s;
}

/** Stand chef 0 on cell (x, y), facing `face`, with an optional offset in units. */
function stand(s: KitchenState, x: number, y: number, face: KitchenDir, dx = 0, dy = 0): KitchenState {
    const next = structuredClone(s);
    const chef = next.chefs[0];
    chef.x = x * U + U / 2 + dx;
    chef.y = y * U + U / 2 + dy;
    chef.face = face;
    chef.move = 0;
    return next;
}

/** A raw apple on the board at (13,1). */
function appleOnBoard(s: KitchenState): KitchenState {
    const next = structuredClone(s);
    const grid = gridOf(next);
    const id = next.nextId++;
    next.items[id] = { id, kind: 'ing', itemId: 'apple_red', via: [], progress: 0 };
    next.cells[grid.stationAt[at(13, 1)]].holds = [id];
    return next;
}

const IDLE: KitchenButtonsFrame = {
    interactKeyPresses: 0,
    interactPad: false,
    workKey: false,
    workPad: false,
    captured: false,
};
const frame = (patch: Partial<KitchenButtonsFrame>): KitchenButtonsFrame => ({ ...IDLE, ...patch });

/** Feed one frame and step the machine with what it sent, as the loopback would. */
function run(
    input: KitchenInputMachine,
    s: KitchenState,
    patch: Partial<KitchenButtonsFrame>,
    seq: { q: number },
): { state: KitchenState; intents: KitchenIntent[] } {
    const { intents } = input.step(frame(patch), s, gridOf(s));
    const state = stepKitchen(
        s,
        intents.map(i => ({ c: 0, q: ++seq.q, i })),
    );
    return { state, intents };
}

function fakePad(id: string, pressed: number[]): Pick<Gamepad, 'id' | 'buttons'> {
    return {
        id,
        buttons: Array.from({ length: 17 }, (_, i) => ({
            pressed: pressed.includes(i),
            touched: pressed.includes(i),
            value: pressed.includes(i) ? 1 : 0,
        })),
    };
}

describe('kitchen bindings (doc 45 §6.1)', () => {
    it('names E and Space for the keyboard', () => {
        expect(KITCHEN_KEYS).toEqual({ interact: 'E', work: 'SPACE' });
    });

    it('reads a real pad as A = interact, X = work, and B as neither', () => {
        expect(kitchenPadButtons({ id: 'Xbox 360 Controller' })).toEqual({
            interact: LibGamepadButton.A,
            work: LibGamepadButton.X,
        });
        expect(readKitchenPad(fakePad('pad', [LibGamepadButton.A]))).toEqual({ interact: true, work: false });
        expect(readKitchenPad(fakePad('pad', [LibGamepadButton.X]))).toEqual({ interact: false, work: true });
        expect(readKitchenPad(fakePad('pad', [LibGamepadButton.B]))).toEqual({ interact: false, work: false });
    });

    it('reads the touch deck as A = interact, B = work', () => {
        expect(readKitchenPad(fakePad(TOUCH_PAD_ID, [LibGamepadButton.A]))).toEqual({ interact: true, work: false });
        expect(readKitchenPad(fakePad(TOUCH_PAD_ID, [LibGamepadButton.B]))).toEqual({ interact: false, work: true });
        expect(readKitchenPad(fakePad(TOUCH_PAD_ID, [LibGamepadButton.X]))).toEqual({ interact: false, work: false });
    });

    it('reads no pad as nothing held', () => {
        expect(readKitchenPad(null)).toEqual({ interact: false, work: false });
    });

    it('still walks with arrows / WASD / the stick through the scene\'s move half', () => {
        // Move is the scene's (R2), but it is a §6.1 row: one check that the
        // wire direction comes out for each source shape.
        expect(moveDirFor(0, -1)).toBe(1);
        expect(moveDirFor(keyVector({ up: false, down: false, left: true, right: false }).x, 0)).toBe(7);
        expect(moveDirFor(0.05, 0.05)).toBe(0);
    });
});

describe('facingTarget', () => {
    it('aims at the station straight ahead', () => {
        const s = stand(kitchen(), 1, 2, 1);
        expect(facingTarget(gridOf(s), s.chefs[0])).toBe(at(1, 1));
    });

    it('forgives a chef standing off-centre: the counter beside the gap they are half in front of', () => {
        // Row 5 is counters with a gap at x 10–13. A chef on (10,4) nudged
        // 100 units left, facing down: straight ahead is the gap's floor, but
        // most of their body is over the counter on (9,5), and that is hit.
        const s = stand(kitchen(), 10, 4, 5, -100);
        expect(facingTarget(gridOf(s), s.chefs[0])).toBe(at(9, 5));
    });

    it('never grabs what is behind: facing empty floor aims at the floor ahead', () => {
        const s = stand(kitchen(), 1, 2, 5);
        expect(facingTarget(gridOf(s), s.chefs[0])).toBe(at(1, 3));
    });

    describe('three tiles in a row: the one nearest the body (#4264 item 4)', () => {
        // The crates on (2,1), (3,1) and (4,1), with floor under all three.
        const UP = 1;
        const RIGHT = 3;
        const LEFT = 7;

        it('below the middle tile, facing up, left or right all select the middle tile', () => {
            for (const face of [UP, LEFT, RIGHT] as const) {
                const s = stand(kitchen(), 3, 2, face);
                expect(facingTarget(gridOf(s), s.chefs[0]), `face ${face}`).toBe(at(3, 1));
            }
        });

        it('keeps the middle tile after a nudge left or right inside its cell', () => {
            // The ¾-cell probe threw the tile out here (a negative dot) and took the side tile.
            for (const [face, dx] of [[LEFT, -40], [RIGHT, 40], [LEFT, -100], [RIGHT, 100]] as const) {
                const s = stand(kitchen(), 3, 2, face, dx);
                expect(facingTarget(gridOf(s), s.chefs[0]), `face ${face}, dx ${dx}`).toBe(at(3, 1));
            }
        });

        it('moving under the left tile selects it, whichever way the chef faces', () => {
            for (const [face, dx] of [[UP, 0], [LEFT, 0], [LEFT, 100], [RIGHT, 0]] as const) {
                const s = stand(kitchen(), 2, 2, face, dx);
                expect(facingTarget(gridOf(s), s.chefs[0]), `face ${face}, dx ${dx}`).toBe(at(2, 1));
            }
        });

        it('still never takes the tile behind: facing left under the middle, the right tile is out', () => {
            // Nudged all but onto (4,1)'s column, still in (3,2): (4,1) is behind, (3,1) is nearer than (2,1).
            const s = stand(kitchen(), 3, 2, LEFT, 120);
            expect(facingTarget(gridOf(s), s.chefs[0])).toBe(at(3, 1));
        });
    });

    it('the Diner sink: from (21,2) facing up-right selects (22,1), the corner it faces', () => {
        // The crate above (21,1) and the rack beside (22,2) are both nearer
        // the body; a diagonal facing whose corner is a station takes it.
        const s = stand(kitchen(), 21, 2, 2);
        expect(facingTarget(gridOf(s), s.chefs[0])).toBe(at(22, 1));
        // …and off-centre too, as a chef pressed into that corner stands.
        const off = stand(kitchen(), 21, 2, 2, 60, -60);
        expect(facingTarget(gridOf(off), off.chefs[0])).toBe(at(22, 1));
    });

    it('facing a cardinal, the body rule picks the rack beside the chef over the sink on the diagonal', () => {
        const s = stand(kitchen(), 21, 2, 3);
        expect(facingTarget(gridOf(s), s.chefs[0])).toBe(at(22, 2));
    });
});

describe('KitchenInputMachine', () => {
    it('keyboard E → one ia at the faced crate, and the machine hands over an apple', () => {
        const input = new KitchenInputMachine(0);
        const seq = { q: 0 };
        const s = stand(kitchen(), 1, 2, 1);
        const result = input.step(frame({ interactKeyPresses: 1 }), s, gridOf(s));
        expect(result.intents).toEqual([{ kind: 'ia', c: at(1, 1) }]);
        expect(result.reach).toBe(at(1, 1));
        const { state } = run(new KitchenInputMachine(0), s, { interactKeyPresses: 1 }, seq);
        expect(state.items[state.chefs[0].held]).toMatchObject({ kind: 'ing', itemId: 'apple_red' });
    });

    it('two presses in one frame are still one ia (the second would be a bonk anyway)', () => {
        const input = new KitchenInputMachine(0);
        const s = stand(kitchen(), 1, 2, 1);
        expect(input.step(frame({ interactKeyPresses: 2 }), s, gridOf(s)).intents).toHaveLength(1);
    });

    it('pad / touch A is edge-triggered from arrival: a held A does nothing until it is let go', () => {
        const input = new KitchenInputMachine(0);
        const s = stand(kitchen(), 1, 2, 1);
        const grid = gridOf(s);
        expect(input.step(frame({ interactPad: true }), s, grid).intents).toEqual([]);
        expect(input.step(frame({ interactPad: true }), s, grid).intents).toEqual([]);
        expect(input.step(frame({ interactPad: false }), s, grid).intents).toEqual([]);
        expect(input.step(frame({ interactPad: true }), s, grid).intents).toEqual([{ kind: 'ia', c: at(1, 1) }]);
        expect(input.step(frame({ interactPad: true }), s, grid).intents).toEqual([]);
    });

    it.each([
        ['pot', 7, 'oran_berry', R.boilSeconds],
        ['pan', 8, 'sitrus_berry', R.frySeconds],
    ] as const)('controller A takes a ready %s off the stove', (_kind, x, itemId, seconds) => {
        const input = new KitchenInputMachine(0);
        let s = stand(kitchen(), x, 2, 1);
        const vesselCell = at(x, 1);
        const vessel = s.items[s.cells[gridOf(s).stationAt[vesselCell]].holds[0]];
        const ingredient = s.nextId++;
        s.items[ingredient] = { id: ingredient, kind: 'ing', itemId, via: ['chop'], progress: 0 };
        vessel.contents = [ingredient];
        vessel.progress = seconds * R.tickHz;

        // The press that opened the service cannot also take the dish; after
        // one released poll, the same A edge must reach the kitchen reducer.
        input.step(frame({ interactPad: false }), s, gridOf(s));
        const pad = readKitchenPad(fakePad('controller', [LibGamepadButton.A]));
        const result = input.step(frame({ interactPad: pad.interact }), s, gridOf(s));
        expect(result.intents).toEqual([{ kind: 'ia', c: vesselCell }]);

        s = stepKitchen(
            s,
            result.intents.map(i => ({ c: 0, q: 1, i })),
        );
        expect(s.chefs[0].held).toBe(vessel.id);
        expect(s.cells[gridOf(s).stationAt[vesselCell]].holds).toEqual([]);
    });

    it('sends nothing while a dialog holds input, or before the lights come up', () => {
        const input = new KitchenInputMachine(0);
        const s = stand(kitchen(), 1, 2, 1);
        expect(input.step(frame({ interactKeyPresses: 1, captured: true }), s, gridOf(s)).intents).toEqual([]);
        const countdown = { ...s, phase: 'countdown' as const };
        expect(input.step(frame({ interactKeyPresses: 1 }), countdown, gridOf(s)).intents).toEqual([]);
    });

    for (const [name, held] of [
        ['keyboard Space', { workKey: true }],
        ['pad X / touch B', { workPad: true }],
    ] as const) {
        it(`${name} held at a board → wk on; let go → wk off`, () => {
            const input = new KitchenInputMachine(0);
            const seq = { q: 0 };
            let s = appleOnBoard(stand(kitchen(), 13, 2, 1));
            // Arrival rule: a hold that began before the service is not a hold.
            let out = run(input, s, held, seq);
            expect(out.intents).toEqual([]);
            s = run(input, out.state, {}, seq).state;
            out = run(input, s, held, seq);
            expect(out.intents).toEqual([{ kind: 'wk', on: 1, c: at(13, 1) }]);
            expect(out.state.chefs[0].work).toBe(at(13, 1));
            // Held and working: superseded, so nothing more goes out.
            out = run(input, out.state, held, seq);
            expect(out.intents).toEqual([]);
            const progress = out.state.items[out.state.cells[gridOf(s).stationAt[at(13, 1)]].holds[0]].progress;
            expect(progress).toBeGreaterThan(0);
            out = run(input, out.state, {}, seq);
            expect(out.intents).toEqual([{ kind: 'wk', on: 0, c: at(13, 1) }]);
            expect(out.state.chefs[0].work).toBe(-1);
        });
    }

    it('a held Work at a board with nothing to chop sends nothing', () => {
        const input = new KitchenInputMachine(0);
        const s = stand(kitchen(), 13, 2, 1);
        input.step(IDLE, s, gridOf(s));
        expect(input.step(frame({ workKey: true }), s, gridOf(s)).intents).toEqual([]);
    });

    it('a held Work re-asks, no faster than WORK_RETRY_TICKS, when the machine is not working', () => {
        const input = new KitchenInputMachine(0);
        let s = appleOnBoard(stand(kitchen(), 13, 2, 1));
        const grid = gridOf(s);
        input.step(IDLE, s, grid);
        expect(input.step(frame({ workKey: true }), s, grid).intents).toHaveLength(1);
        // The machine never applied it (dropped): the same tick asks nothing new…
        expect(input.step(frame({ workKey: true }), s, grid).intents).toEqual([]);
        // …and WORK_RETRY_TICKS later it asks again.
        s = { ...s, tick: s.tick + WORK_RETRY_TICKS };
        expect(input.step(frame({ workKey: true }), s, grid).intents).toEqual([{ kind: 'wk', on: 1, c: at(13, 1) }]);
    });

    it('hand-chops an apple start to finish on a held Space', () => {
        const input = new KitchenInputMachine(0);
        const seq = { q: 0 };
        let s = appleOnBoard(stand(kitchen(), 13, 2, 1));
        s = run(input, s, {}, seq).state;
        for (let i = 0; i < 200; i++) s = run(input, s, { workKey: true }, seq).state;
        const board = s.cells[gridOf(s).stationAt[at(13, 1)]];
        expect(s.items[board.holds[0]]).toMatchObject({ kind: 'ing', itemId: 'apple_red', via: ['chop'] });
    });

    it('washes at the sink on a held Work', () => {
        const input = new KitchenInputMachine(0);
        const seq = { q: 0 };
        // Straight on, facing right from (21,1) — floor since #4264 item 5,
        // when the crate that boxed the sink in moved to (22,4).
        let s = stand(kitchen(), 21, 1, 3);
        const grid = gridOf(s);
        s.cells[grid.stationAt[at(22, 1)]].count = 1;
        expect(facingTarget(grid, s.chefs[0])).toBe(at(22, 1));
        s = run(input, s, {}, seq).state;
        for (let i = 0; i < 60; i++) s = run(input, s, { workKey: true }, seq).state;
        expect(s.cells[grid.stationAt[at(22, 1)]].count).toBe(0);
    });

    it('reaches the sink on the diagonal too: the corner faced wins (a saved layout may still box it in)', () => {
        const input = new KitchenInputMachine(0);
        const seq = { q: 0 };
        // Up-right from (21,2): the sink on (22,1) is the corner faced, so it
        // wins over the floor above and the rack to the right. A player's
        // saved layout from before #4264 item 5 still boxes the sink in, and
        // this is how it is reached there.
        let s = stand(kitchen(), 21, 2, 2);
        const grid = gridOf(s);
        s.cells[grid.stationAt[at(22, 1)]].count = 1;
        expect(facingTarget(grid, s.chefs[0])).toBe(at(22, 1));
        s = run(input, s, {}, seq).state;
        for (let i = 0; i < 60; i++) s = run(input, s, { workKey: true }, seq).state;
        expect(s.cells[grid.stationAt[at(22, 1)]].count).toBe(0);
    });
});
