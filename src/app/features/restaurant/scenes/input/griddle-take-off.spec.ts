import { LibGamepadButton } from '@singularity/ngx-ui';
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { gridOf, initKitchen, stepKitchen, vesselBand } from '../../lib/kitchen/kitchen-machine';
import type { KitchenItem, KitchenState } from '../../lib/kitchen/kitchen-machine';
import type { KitchenIntent } from '../../lib/kitchen/kitchen-protocol';
import { TOUCH_PAD_ID, readKitchenPad } from './kitchen-bindings';
import type { KitchenButtonsFrame } from './kitchen-input';
import { KitchenInputMachine } from './kitchen-input';

/**
 * #6134 on every input: cooked steak comes off the bare stove by keyboard E,
 * a real pad's A, the touch deck's A and a click or tap, into free hands as
 * the cooked dish in its band, or straight onto a plate in hand; raw steak
 * still refuses all four.
 *
 * The four reach the machine as the same `ia` on the stove cell, so this
 * drives the real `KitchenInputMachine` frame by frame and steps the real
 * `stepKitchen` with whatever it sent, as the loopback would. The key's own
 * keydown and a real canvas click are `e2e/tests/restaurant.spec.ts`'s; the
 * click's walk and settle before its press are `../kitchen-click.spec.ts`'s
 * steak case.
 *
 * The Diner (`blueprints/diner.json`, cell (x, y)): on a steak-only menu the
 * stove (8,1) is bare; the chef stands below it at (8,2), facing up.
 */

const R = BALANCE.restaurant;
const U = R.cellUnits;
const W = 24;
const at = (x: number, y: number) => y * W + x;
const ticks = (seconds: number) => Math.round(seconds * R.tickHz);
const STOVE = at(8, 1);
const RARE = ticks(R.doneness['steak'].bandSeconds[0]);

function kitchen(): KitchenState {
    const s = initKitchen({
        seed: 11,
        blueprintId: 'diner',
        menu: ['steak'],
        chefs: [{ peer: 'me', species: '0025' }],
        countdownSeconds: 0,
        assists: { patience: 0, speed: 0, burn: 0 },
    });
    s.schedule = [];
    const chef = s.chefs[0];
    chef.x = 8 * U + U / 2;
    chef.y = 2 * U + U / 2;
    chef.face = 1;
    chef.move = 0;
    return s;
}

function give(s: KitchenState, item: Omit<KitchenItem, 'id'>): number {
    const id = s.nextId++;
    s.items[id] = { id, ...item } as KitchenItem;
    s.chefs[0].held = id;
    return id;
}

/** What stands on the stove at (8,1), undefined when it is bare. */
function onStove(s: KitchenState): KitchenItem | undefined {
    return s.items[s.cells[gridOf(s).stationAt[STOVE]].holds[0]];
}

let seq = 0;
function step(s: KitchenState, intents: readonly KitchenIntent[] = []): KitchenState {
    return stepKitchen(
        s,
        intents.map(i => ({ c: 0, q: ++seq, i })),
    );
}

function run(s: KitchenState, n: number): KitchenState {
    for (let i = 0; i < n; i++) s = step(s);
    return s;
}

/** A raw steak put straight on the bare stove, then `cooked` ticks on the heat in all. */
function steakOn(cooked: number): KitchenState {
    let s = kitchen();
    give(s, { kind: 'ing', itemId: 'steak', via: [], progress: 0 });
    s = step(s, [{ kind: 'ia', c: STOVE }]);
    expect(onStove(s)).toMatchObject({ kind: 'ing', itemId: 'steak' });
    return run(s, cooked - onStove(s)!.progress);
}

const IDLE: KitchenButtonsFrame = {
    interactKeyPresses: 0,
    interactPad: false,
    workKey: false,
    workPad: false,
    captured: false,
};

function pad(id: string, pressed: number[]): Pick<Gamepad, 'id' | 'buttons'> {
    return {
        id,
        buttons: Array.from({ length: 17 }, (_, i) => ({
            pressed: pressed.includes(i),
            touched: pressed.includes(i),
            value: pressed.includes(i) ? 1 : 0,
        })),
    };
}

/** A pad press as the driver polls it: A released (`InteractEdge` arms on release), then A down. */
function padPress(id: string): Partial<KitchenButtonsFrame>[] {
    return [{ interactPad: readKitchenPad(pad(id, [])).interact }, { interactPad: readKitchenPad(pad(id, [LibGamepadButton.A])).interact }];
}

/** The frames of one press on each input, the press itself last. */
const INPUTS: readonly (readonly [string, Partial<KitchenButtonsFrame>[]])[] = [
    ['keyboard E', [{ interactKeyPresses: 1 }]],
    ['pad A', padPress('Xbox 360 Controller (XInput STANDARD GAMEPAD)')],
    ['touch-deck A', padPress(TOUCH_PAD_ID)],
    // What `KitchenPointer.take()` hands the driver once a click's walk has used the stove.
    ['click or tap', [{ pointerInteract: true, aimAt: STOVE }]],
];

/** Drive the input machine through `frames`, stepping the kitchen with what each sent. Exactly one `ia`, at the stove. */
function press(s: KitchenState, frames: readonly Partial<KitchenButtonsFrame>[]): KitchenState {
    const input = new KitchenInputMachine(0);
    const sent: KitchenIntent[] = [];
    for (const patch of frames) {
        const { intents } = input.step({ ...IDLE, ...patch }, s, gridOf(s));
        sent.push(...intents);
        s = step(s, intents);
    }
    expect(sent).toEqual([{ kind: 'ia', c: STOVE }]);
    return s;
}

/** The band the steak is in on the tick the press lands: the press frame's state, read before it steps. */
function bandAtPress(s: KitchenState, frames: readonly Partial<KitchenButtonsFrame>[]): number {
    const lead = run(structuredClone(s), frames.length - 1);
    return vesselBand(lead, onStove(lead)!)!;
}

describe('cooked steak off the stove on every input (#6134)', () => {
    it.each(INPUTS)('%s: free hands lift the cooked dish in its band, and the stove is bare', (_, frames) => {
        let s = steakOn(RARE);
        const steak = onStove(s)!.id;
        const band = bandAtPress(s, frames);
        expect(band).toBe(0);
        s = press(s, frames);
        expect(s.chefs[0].bonk).toBe(0);
        expect(s.items[s.chefs[0].held]).toMatchObject({ kind: 'mix', vessel: 'pan', contents: [steak], done: band });
        expect(onStove(s)).toBeUndefined();
    });

    it.each(INPUTS)('%s: a plate in hand takes it straight off the stove, in its band', (_, frames) => {
        let s = steakOn(RARE);
        const steak = onStove(s)!.id;
        const band = bandAtPress(s, frames);
        const plate = give(s, { kind: 'plate', contents: [], progress: 0 });
        s = press(s, frames);
        expect(s.chefs[0].bonk).toBe(0);
        expect(s.chefs[0].held).toBe(plate);
        const contents = s.items[plate].contents ?? [];
        expect(contents).toHaveLength(1);
        expect(s.items[contents[0]]).toMatchObject({ kind: 'mix', vessel: 'pan', contents: [steak], done: band });
        expect(onStove(s)).toBeUndefined();
    });

    it.each(INPUTS)('%s: a raw steak still refuses free hands', (_, frames) => {
        let s = steakOn(5);
        const steak = onStove(s)!.id;
        expect(vesselBand(s, onStove(s)!)).toBe(-1);
        const bonk = s.chefs[0].bonk;
        s = press(s, frames);
        expect(s.chefs[0].bonk).toBe(bonk + 1);
        expect(s.chefs[0].held).toBe(-1);
        expect(onStove(s)?.id).toBe(steak);
    });
});
