import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { gridOf, initKitchen, stepKitchen } from '../../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenIntent } from '../../../../../shared/lib/kitchen/kitchen-protocol';
import type { KitchenButtonsFrame } from '../kitchen-input';
import { KitchenInputMachine } from '../kitchen-input';
import { PadStrokeEdges, STICK_STROKE_TILT, SWIPE_WORLD_PX, SwipeStrokes } from './stroke-edges';
import { moveWhileGripping } from './work-input';
import { WORK_MODE_STORAGE_KEY, readWorkMode, writeWorkMode } from './work-mode';

/**
 * Every Work binding → the strokes it must produce (doc 45 §16.2, R13's
 * done-when), driven against a real machine state on the Diner: board
 * (13,1), chef stood on (13,2) facing up, an apple on the board.
 */

const U = BALANCE.restaurant.cellUnits;
const W = 24;
const at = (x: number, y: number) => y * W + x;
const BOARD = at(13, 1);

function atBoard(): KitchenState {
    const s = initKitchen({
        seed: 7,
        blueprintId: 'diner',
        menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
        chefs: [{ peer: 'me', species: '0025' }],
        countdownSeconds: 0,
    });
    s.schedule = [];
    const chef = s.chefs[0];
    chef.x = 13 * U + U / 2;
    chef.y = 2 * U + U / 2;
    chef.face = 1;
    const id = s.nextId++;
    s.items[id] = { id, kind: 'ing', itemId: 'apple_red', via: [], progress: 0 };
    s.cells[gridOf(s).stationAt[BOARD]].holds = [id];
    return s;
}

const IDLE: KitchenButtonsFrame = {
    interactKeyPresses: 0,
    interactPad: false,
    workKey: false,
    workPad: false,
    captured: false,
};

/** One poll, then the machine stepped `ticks` times with what it sent (the loopback's path). */
class Rig {
    q = 0;
    sent: KitchenIntent[] = [];
    constructor(
        public s: KitchenState,
        readonly input: KitchenInputMachine,
    ) {}

    poll(patch: Partial<KitchenButtonsFrame>, ticks = 1): KitchenIntent[] {
        const { intents } = this.input.step({ ...IDLE, ...patch }, this.s, gridOf(this.s));
        this.sent.push(...intents);
        this.s = stepKitchen(this.s, intents.map(i => ({ c: 0, q: ++this.q, i })));
        for (let t = 1; t < ticks; t++) this.s = stepKitchen(this.s, []);
        return intents;
    }

    get apple() {
        return this.s.items[this.s.cells[gridOf(this.s).stationAt[BOARD]].holds[0]];
    }
}

describe('stroke edges — every device (§16.2)', () => {
    it('keys are the driver\'s keydowns; the pad strokes on d-pad EDGES and the Work button\'s edge', () => {
        const pad = new PadStrokeEdges();
        const idle = { work: false, dpadUp: false, dpadDown: false, stickY: 0 };
        // Held from the lobby: the first poll is never a press.
        expect(pad.read({ ...idle, work: true, dpadUp: true })).toEqual({ workPresses: 0, strokes: [] });
        expect(pad.read(idle)).toEqual({ workPresses: 0, strokes: [] });
        expect(pad.read({ ...idle, work: true })).toEqual({ workPresses: 1, strokes: [] });
        expect(pad.read({ ...idle, work: true })).toEqual({ workPresses: 0, strokes: [] });
        expect(pad.read({ ...idle, dpadUp: true })).toEqual({ workPresses: 0, strokes: [1] });
        expect(pad.read({ ...idle, dpadUp: true })).toEqual({ workPresses: 0, strokes: [] });
        expect(pad.read({ ...idle, dpadDown: true })).toEqual({ workPresses: 0, strokes: [5] });
    });

    it('the stick strokes when it CROSSES half-tilt, not while it is held there', () => {
        const pad = new PadStrokeEdges();
        const stick = (stickY: number) => pad.read({ work: false, dpadUp: false, dpadDown: false, stickY }).strokes;
        stick(0);
        expect(stick(-STICK_STROKE_TILT + 0.1)).toEqual([]);
        expect(stick(-STICK_STROKE_TILT)).toEqual([1]);
        expect(stick(-1)).toEqual([]);
        expect(stick(1)).toEqual([5]);
        expect(stick(0)).toEqual([]);
        expect(stick(1)).toEqual([5]);
    });

    it('a swipe that starts on the gripped board strokes; scrubbing alternates; a long drag is one stroke', () => {
        const swipe = new SwipeStrokes();
        const board = { x: 100, y: 100 };
        swipe.down(100, 100, board);
        expect(swipe.move(100, 100 - SWIPE_WORLD_PX + 1)).toBeNull();
        expect(swipe.move(100, 100 - SWIPE_WORLD_PX)).toBe(1);
        expect(swipe.move(100, 100 - 3 * SWIPE_WORLD_PX)).toBeNull();
        expect(swipe.move(100, 100)).toBe(5);
        expect(swipe.move(100, 100 - SWIPE_WORLD_PX)).toBe(1);
        swipe.up();
        // Not on the board, or not gripping: nothing.
        swipe.down(300, 300, board);
        expect(swipe.move(300, 300 - SWIPE_WORLD_PX)).toBeNull();
        swipe.down(100, 100, null);
        expect(swipe.move(100, 100 - SWIPE_WORLD_PX)).toBeNull();
        // Sideways is not a stroke.
        swipe.down(100, 100, board);
        expect(swipe.move(100 + 3 * SWIPE_WORLD_PX, 100 - SWIPE_WORLD_PX)).toBeNull();
    });
});

describe('alternate (the default assist) — Work grips, ↑↓ and Work presses stroke', () => {
    it('grips on the first Work press, then chops an apple in six alternating strokes', () => {
        const rig = new Rig(atBoard(), new KitchenInputMachine(0, 'alternate'));
        expect(rig.poll({ workPresses: 1, workKey: true, nowMs: 0 })).toEqual([{ kind: 'wk', on: 2, c: BOARD }]);
        expect(rig.input.gripping()).toBe(true);
        expect(rig.s.chefs[0].work).toBe(BOARD);
        let now = 0;
        for (let i = 0; i < 6; i++) {
            now += 300;
            rig.poll({ strokes: [i % 2 === 0 ? 1 : 5], nowMs: now }, 6);
        }
        const apple = Object.values(rig.s.items).find(item => item.itemId === 'apple_red');
        expect(apple?.via).toEqual(['chop']);
        expect(rig.s.score.tally.strokes).toBe(6);
    });

    it('never sends a repeat of the same direction — the knife has to come back up', () => {
        const rig = new Rig(atBoard(), new KitchenInputMachine(0, 'alternate'));
        rig.poll({ workPresses: 1 });
        const sent = rig.poll({ strokes: [1, 1, 5, 5, 1], nowMs: 50 });
        expect(sent.map(i => (i.kind === 'st' ? i.d : -1))).toEqual([1, 5, 1]);
    });

    it('each further Work press strokes, alternating by itself (one-handed, switch and touch tap)', () => {
        const rig = new Rig(atBoard(), new KitchenInputMachine(0, 'alternate'));
        rig.poll({ workPresses: 1 });
        const sent = rig.poll({ workPresses: 3, nowMs: 100 });
        expect(sent.map(i => (i.kind === 'st' ? i.d : -1))).toEqual([1, 5, 1]);
    });

    it('measures g on its own clock, in ticks, from its previous stroke — 0 for the first', () => {
        const rig = new Rig(atBoard(), new KitchenInputMachine(0, 'alternate'));
        rig.poll({ workPresses: 1, nowMs: 0 });
        const first = rig.poll({ strokes: [1], nowMs: 1000 });
        const second = rig.poll({ strokes: [5], nowMs: 1250 });
        const third = rig.poll({ strokes: [1], nowMs: 1_000_000 });
        expect(first).toEqual([{ kind: 'st', c: BOARD, d: 1, g: 0 }]);
        expect(second).toEqual([{ kind: 'st', c: BOARD, d: 5, g: 5 }]);
        expect(third[0]).toMatchObject({ kind: 'st', d: 1, g: 200 });
    });

    it('↑↓ before the grip are walking, not strokes; interact lets go', () => {
        const rig = new Rig(atBoard(), new KitchenInputMachine(0, 'alternate'));
        expect(rig.poll({ strokes: [1, 5] })).toEqual([]);
        rig.poll({ workPresses: 1 });
        const sent = rig.poll({ interactKeyPresses: 1 });
        expect(sent).toEqual([
            { kind: 'ia', c: BOARD },
            { kind: 'wk', on: 0, c: BOARD },
        ]);
        expect(rig.input.gripping()).toBe(false);
    });

    it('while gripping, the scene\'s ↑↓ are dropped from the walk and left/right still walks off', () => {
        expect(moveWhileGripping(1)).toBe(0);
        expect(moveWhileGripping(5)).toBe(0);
        expect(moveWhileGripping(2)).toBe(3);
        expect(moveWhileGripping(8)).toBe(7);
        expect(moveWhileGripping(3)).toBe(3);
        expect(moveWhileGripping(7)).toBe(7);
    });

    it('puts the knife down client-side once the chop is done and the machine let go', () => {
        const rig = new Rig(atBoard(), new KitchenInputMachine(0, 'alternate'));
        rig.poll({ workPresses: 1 });
        for (let i = 0; i < 6; i++) rig.poll({ strokes: [i % 2 === 0 ? 1 : 5], nowMs: i * 300 }, 6);
        rig.poll({}, 12);
        rig.poll({});
        expect(rig.input.gripping()).toBe(false);
    });
});

describe('hold and toggle (the assists)', () => {
    it('hold: Work held sends wk on 1 and chops at R1 rate; letting go sends wk off', () => {
        const rig = new Rig(atBoard(), new KitchenInputMachine(0, 'hold'));
        rig.poll({});
        expect(rig.poll({ workKey: true })).toEqual([{ kind: 'wk', on: 1, c: BOARD }]);
        rig.poll({ workKey: true }, 10);
        expect(rig.poll({})).toEqual([{ kind: 'wk', on: 0, c: BOARD }]);
        expect(rig.apple.progress).toBeGreaterThan(0);
        expect(rig.s.score.tally.strokes).toBe(0);
    });

    it('toggle: one press starts, the next stops', () => {
        const rig = new Rig(atBoard(), new KitchenInputMachine(0, 'toggle'));
        expect(rig.poll({ workPresses: 1 })).toEqual([{ kind: 'wk', on: 1, c: BOARD }]);
        expect(rig.poll({}, 5)).toEqual([]);
        expect(rig.s.chefs[0].work).toBe(BOARD);
        expect(rig.poll({ workPresses: 1 })).toEqual([{ kind: 'wk', on: 0, c: BOARD }]);
        expect(rig.s.chefs[0].work).toBe(-1);
    });

    it('the assist is a device preference: alternate by default, and what was written is read back', () => {
        localStorage.removeItem(WORK_MODE_STORAGE_KEY);
        expect(readWorkMode()).toBe('alternate');
        writeWorkMode('toggle');
        expect(readWorkMode()).toBe('toggle');
        localStorage.setItem(WORK_MODE_STORAGE_KEY, 'mash');
        expect(readWorkMode()).toBe('alternate');
    });
});
