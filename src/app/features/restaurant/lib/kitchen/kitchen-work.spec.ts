import { BALANCE } from '../../../../shared/config/balance.config';
import type { KitchenItem, KitchenSetup, KitchenState } from './kitchen-machine';
import { gridOf, initKitchen, kitchenHash, stepKitchen, vesselStage } from './kitchen-machine';
import { parseKitchenState } from './kitchen-parse';
import type { KitchenIntent, TickInput } from './kitchen-protocol';
import type { StrokeDir } from './kitchen-work';
import { STROKE_WORK, chopStrokes, chopWork, doneWindow } from './kitchen-work';

/**
 * Hands-on cooking (doc 45 §16.2, §16.9 "Strokes") at exact ticks: the stroke
 * count per dish, alternation, the rate cap and its queue, the groove judged
 * on the sender's gap, hold-to-chop at R1's rate, and the done window.
 *
 * Coordinates are the Diner's, as in `kitchen-machine.spec.ts`: boards at
 * (13,1)/(14,1), pot (7,1), pan (8,1), sink (22,1), drying rack (22,2).
 */

const R = BALANCE.restaurant;
const W = 24;
const U = R.cellUnits;
const at = (x: number, y: number) => y * W + x;
const BOARD = at(13, 1);

const MENU = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];

function quiet(overrides: Partial<KitchenSetup> = {}): KitchenState {
    const s = initKitchen({
        seed: 20260923,
        blueprintId: 'diner',
        menu: MENU,
        chefs: [{ peer: 'aaa', species: 'Pikachu' }],
        countdownSeconds: 0,
        ...overrides,
    });
    s.schedule = [];
    return s;
}

function stand(s: KitchenState, x: number, y: number): void {
    s.chefs[0].x = x * U + U / 2;
    s.chefs[0].y = y * U + U / 2;
}

function give(s: KitchenState, item: Omit<KitchenItem, 'id'>): number {
    const id = s.nextId++;
    s.items[id] = { id, ...item };
    s.chefs[0].held = id;
    return id;
}

/** One chef's sequenced intents, as its outbox would number them. */
class Chef {
    private q = 0;
    press(i: KitchenIntent): TickInput {
        this.q += 1;
        return { c: 0, q: this.q, i };
    }
    ia(cell: number): TickInput {
        return this.press({ kind: 'ia', c: cell });
    }
    wk(cell: number, on: 0 | 1 | 2): TickInput {
        return this.press({ kind: 'wk', on, c: cell });
    }
    st(d: StrokeDir, g: number, cell = BOARD): TickInput {
        return this.press({ kind: 'st', c: cell, d, g });
    }
}

function step(s: KitchenState, inputs: TickInput[] = [], ticks = 1): KitchenState {
    let out = stepKitchen(s, inputs);
    for (let i = 1; i < ticks; i++) out = stepKitchen(out, []);
    return out;
}

/**
 * A chef standing below board (13,1) with an apple on it, gripping the knife.
 * A big apple is only choppable with a dish that wants it chopped: Cheri Chili.
 */
function atBoard(item = 'apple_red'): { s: KitchenState; chef: Chef; apple: number } {
    let s = quiet(item === 'big_apple' ? { menu: [...MENU, 'cheri_chili'] } : {});
    stand(s, 13, 2);
    const apple = give(s, { kind: 'ing', itemId: item, via: [], progress: 0 });
    const chef = new Chef();
    s = step(s, [chef.ia(BOARD), chef.wk(BOARD, 2)]);
    return { s, chef, apple };
}

const progress = (s: KitchenState, id: number) => s.items[id]?.progress ?? -1;
const chopped = (s: KitchenState, id: number) => (s.items[id]?.via ?? []).includes('chop');

describe('kitchen-work — strokes per dish (§16.2)', () => {
    it('counts strokes, not seconds: apple 6, gummi 4, big apple 10; the knife ×0.7 rounded up', () => {
        expect(chopStrokes('apple_red', [])).toBe(6);
        expect(chopStrokes('grass_gummi', [])).toBe(4);
        expect(chopStrokes('big_apple', [])).toBe(10);
        expect(chopStrokes('apple_red', ['kecleon_knife'])).toBe(5);
        expect(chopStrokes('grass_gummi', ['kecleon_knife'])).toBe(3);
        expect(chopStrokes('big_apple', ['kecleon_knife'])).toBe(7);
        expect(chopWork('apple_red', [])).toBe(6 * STROKE_WORK);
    });
});

describe('kitchen-work — the knife at exact ticks (§16.9 Strokes)', () => {
    it('gripping alone chops nothing: the board moves on strokes only', () => {
        const { s, apple } = atBoard();
        expect(s.chefs[0].stroke).toMatchObject({ grip: 1, d: 0, q: [] });
        expect(atBoard('big_apple').s.chefs[0].stroke?.grip).toBe(1);
        expect(progress(step(s, [], 100), apple)).toBe(0);
    });

    it('six alternating strokes chop an apple, one notch each, and count in the tally', () => {
        const board = atBoard();
        let s = board.s;
        const { chef, apple } = board;
        for (let i = 0; i < 5; i++) {
            s = step(s, [chef.st(i % 2 === 0 ? 1 : 5, 6)], R.minStrokeTicks + 1);
        }
        expect(chopped(s, apple)).toBe(false);
        s = step(s, [chef.st(5, 6)]);
        expect(chopped(s, apple)).toBe(true);
        expect(s.chefs[0].work).toBe(-1);
        expect(s.chefs[0].stroke).toBeUndefined();
        expect(s.score.tally.strokes).toBe(6);
    });

    it('ignores a repeat of the same direction — the knife has to come back up', () => {
        const board = atBoard();
        let s = board.s;
        const { chef, apple } = board;
        s = step(s, [chef.st(1, 6)], 10);
        s = step(s, [chef.st(1, 6)], 10);
        s = step(s, [chef.st(1, 6)], 10);
        expect(progress(s, apple)).toBe(STROKE_WORK);
        expect(s.score.tally.strokes).toBe(1);
        s = step(s, [chef.st(5, 6)], 10);
        expect(progress(s, apple)).toBe(2 * STROKE_WORK);
    });

    it('rate-caps on the apply tick: a burst queues and never drops inside the buffer', () => {
        const board = atBoard();
        let s = board.s;
        const { chef, apple } = board;
        // Three strokes in ONE frame: one applies now, two wait on the cap.
        s = step(s, [chef.st(1, 1), chef.st(5, 30), chef.st(1, 60)]);
        expect(progress(s, apple)).toBe(STROKE_WORK);
        expect(s.chefs[0].stroke?.q).toHaveLength(2);
        s = step(s, [], R.minStrokeTicks - 1);
        expect(progress(s, apple)).toBe(STROKE_WORK);
        s = step(s);
        expect(progress(s, apple)).toBe(2 * STROKE_WORK);
        s = step(s, [], R.minStrokeTicks);
        expect(progress(s, apple)).toBe(3 * STROKE_WORK);
        expect(s.chefs[0].stroke?.q).toEqual([]);
        expect(s.score.tally.strokes).toBe(3);
    });

    it('drops only a stroke past a full queue — mashing is never faster than a steady chop', () => {
        const board = atBoard();
        let s = board.s;
        const { chef, apple } = board;
        s = step(s, [chef.st(1, 1), chef.st(5, 30), chef.st(1, 60), chef.st(5, 90)]);
        expect(s.chefs[0].stroke?.q).toHaveLength(2);
        s = step(s, [], 3 * R.minStrokeTicks);
        expect(progress(s, apple)).toBe(3 * STROKE_WORK);
    });

    it('the groove: a gap within ±2 of the last counts 1.25, off-rhythm counts 1, never less', () => {
        const board = atBoard();
        let s = board.s;
        const { chef, apple } = board;
        const gaps = [0, 6, 8, 5, 12];
        gaps.forEach((g, i) => (s = step(s, [chef.st(i % 2 === 0 ? 1 : 5, g)], R.minStrokeTicks)));
        // 1st: no gap to match. 2nd: none before it. 3rd: |8-6| ≤ 2 → groove.
        // 4th: |5-8| = 3 → off. 5th: |12-5| → off.
        const quarters = 4 + 4 + R.grooveQuarters + 4 + 4;
        expect(progress(s, apple)).toBe(quarters * R.minStrokeTicks);
    });

    it('a steady groove chops at 1.25× the hold rate at best', () => {
        const board = atBoard('big_apple');
        let s = board.s;
        const { chef, apple } = board;
        let strokes = 0;
        while (!chopped(s, apple) && strokes < 40) {
            s = step(s, [chef.st(strokes % 2 === 0 ? 1 : 5, R.minStrokeTicks)], R.minStrokeTicks);
            strokes += 1;
        }
        // The first two strokes have no gap to match; every one after is in the groove.
        const need = chopWork('big_apple', []) / R.minStrokeTicks;
        let got = 0;
        let expected = 0;
        while (got < need) {
            got += expected < 2 ? 4 : R.grooveQuarters;
            expected += 1;
        }
        expect(strokes).toBe(expected);
        expect(strokes).toBeLessThan(chopStrokes('big_apple', []));
    });

    it('judges the groove on the sender gap: two frame orderings of the same strokes, the same progress', () => {
        const strokes: [StrokeDir, number][] = [[1, 0], [5, 6], [1, 6], [5, 7], [1, 8], [5, 6]];
        // Steady: one stroke every six ticks, each applying on arrival.
        const a = atBoard('big_apple');
        for (const [d, g] of strokes) a.s = step(a.s, [a.chef.st(d, g)], 6);
        // Jittered: a bad link bunches them into two bursts of three, which the cap smooths.
        const b = atBoard('big_apple');
        b.s = step(b.s, strokes.slice(0, 3).map(([d, g]) => b.chef.st(d, g)), 15);
        b.s = step(b.s, strokes.slice(3).map(([d, g]) => b.chef.st(d, g)), 15);
        a.s = step(a.s, [], 20);
        b.s = step(b.s, [], 20);
        // 4 + 4 + 5 + 5 + 5 + 5 quarters on both screens, whatever the arrival ticks were.
        expect(progress(a.s, a.apple)).toBe(28 * R.minStrokeTicks);
        expect(progress(b.s, b.apple)).toBe(progress(a.s, a.apple));
        expect(b.s.score.tally.strokes).toBe(6);
    });

    it('a stroke away from the engaged board, or with no engagement, does nothing', () => {
        let s = quiet();
        stand(s, 13, 2);
        const apple = give(s, { kind: 'ing', itemId: 'apple_red', via: [], progress: 0 });
        const chef = new Chef();
        s = step(s, [chef.ia(BOARD), chef.st(1, 0)], 10);
        expect(progress(s, apple)).toBe(0);
        s = step(s, [chef.wk(BOARD, 2), chef.st(1, 0, at(14, 1))], 10);
        expect(progress(s, apple)).toBe(0);
        expect(s.chefs[0].stroke?.d).toBe(0);
    });

    it('a stroke on a hold converts it to a grip — holding and stroking never stack', () => {
        let s = quiet();
        stand(s, 13, 2);
        const apple = give(s, { kind: 'ing', itemId: 'apple_red', via: [], progress: 0 });
        const chef = new Chef();
        s = step(s, [chef.ia(BOARD), chef.wk(BOARD, 1)], 5);
        expect(progress(s, apple)).toBe(5 * 4);
        s = step(s, [chef.st(1, 0)], 10);
        expect(progress(s, apple)).toBe(5 * 4 + STROKE_WORK);
    });

    it('letting go drops the rhythm and the queue: moving off, and wk off', () => {
        const board = atBoard();
        let s = board.s;
        const { chef } = board;
        s = step(s, [chef.st(1, 1), chef.st(5, 30), chef.st(1, 60)]);
        expect(s.chefs[0].stroke?.q).toHaveLength(2);
        s = step(s, [chef.wk(BOARD, 0)]);
        expect(s.chefs[0].stroke).toBeUndefined();
        expect(s.chefs[0].work).toBe(-1);
    });

    it('hold-to-chop is the assist and still chops at R1 rate: 30 ticks an apple', () => {
        let s = quiet();
        stand(s, 13, 2);
        const apple = give(s, { kind: 'ing', itemId: 'apple_red', via: [], progress: 0 });
        const chef = new Chef();
        s = step(s, [chef.ia(BOARD), chef.wk(BOARD, 1)], 29);
        expect(chopped(s, apple)).toBe(false);
        s = step(s);
        expect(chopped(s, apple)).toBe(true);
        expect(s.score.tally.strokes).toBe(0);
    });

    it('a snapshot mid-chop round-trips the knife through the parse gate', () => {
        const board = atBoard();
        let s = board.s;
        const { chef } = board;
        s = step(s, [chef.st(1, 1), chef.st(5, 30), chef.st(1, 60)]);
        const back = parseKitchenState(JSON.parse(JSON.stringify(s)));
        expect(back).not.toBeNull();
        expect(kitchenHash(back!)).toBe(kitchenHash(s));
    });
});

describe('kitchen-work — the done window (§16.2)', () => {
    it('pot 10 s and pan 7 s, the warning in the last 40%; plate warmer ×1.5; assist ×2 and off', () => {
        expect(doneWindow('pot', [], 1)).toEqual({ warn: 120, burn: 200 });
        expect(doneWindow('pan', [], 1)).toEqual({ warn: 84, burn: 140 });
        expect(doneWindow('pot', ['plate_warmer'], 1)).toEqual({ warn: 180, burn: 300 });
        expect(doneWindow('pan', [], 2)).toEqual({ warn: 168, burn: 280 });
        expect(doneWindow('pot', [], 0)).toBeNull();
    });
});

describe('kitchen-work — a solo chef by hand (R13 done-when)', () => {
    it('chops by strokes, cooks through the window, lifts it off in time, and washes by hand', () => {
        let s = quiet();
        const chef = new Chef();
        const grid = gridOf(s);
        const pot = s.cells[grid.stationAt[at(7, 1)]].holds[0];

        // Chop an apple by strokes.
        stand(s, 13, 2);
        const apple = give(s, { kind: 'ing', itemId: 'apple_red', via: [], progress: 0 });
        s = step(s, [chef.ia(BOARD), chef.wk(BOARD, 2)]);
        for (let i = 0; i < 6; i++) s = step(s, [chef.st(i % 2 === 0 ? 1 : 5, 6)], 6);
        expect(chopped(s, apple)).toBe(true);

        // A berry in the pot; wait into the window — done, then the warning, never burnt.
        stand(s, 7, 2);
        give(s, { kind: 'ing', itemId: 'oran_berry', via: [], progress: 0 });
        s = step(s, [chef.ia(at(7, 1))]);
        s = step(s, [], R.boilSeconds * R.tickHz);
        expect(vesselStage(s, s.items[pot])).toBe('done');
        s = step(s, [], 125);
        expect(vesselStage(s, s.items[pot])).toBe('warning');
        // Lift it off inside the window: it keeps its done state indefinitely.
        s = step(s, [chef.ia(at(7, 1))]);
        expect(s.chefs[0].held).toBe(pot);
        s = step(s, [], 1000);
        expect(s.items[pot].burnt).toBe(false);
        expect(vesselStage(s, s.items[pot])).toBe('warning');

        // Wash two plates by holding at the sink.
        stand(s, 21, 2);
        give(s, { kind: 'dirty', count: 2, progress: 0 });
        s = step(s, [chef.ia(at(22, 1)), chef.wk(at(22, 1), 1)]);
        s = step(s, [], 2 * R.washSecondsPerPlate * R.tickHz);
        expect(s.cells[grid.stationAt[at(22, 1)]].count).toBe(0);
    });
});
