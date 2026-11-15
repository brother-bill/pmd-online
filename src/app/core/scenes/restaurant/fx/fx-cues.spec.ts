import { BALANCE } from '../../../../shared/config/balance.config';
import { gridOf, initKitchen, stepKitchen } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenItem, KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { TickInput } from '../../../../shared/lib/kitchen/kitchen-protocol';
import { kitchenFxCues, stoveNumbers } from './fx-cues';
import type { FxCue } from './fx-cues';

/**
 * The juice's cues (doc 45 R8) off the real machine: a pot boiled on the
 * Diner's stove (7,1) cues ready → about to burn → burnt exactly once each,
 * whether the caller diffs every tick or catches up many at once.
 */

const R = BALANCE.restaurant;
const W = 24;
const U = R.cellUnits;
const at = (x: number, y: number) => y * W + x;

function quiet(): KitchenState {
    const s = initKitchen({
        seed: 20260923,
        blueprintId: 'diner',
        menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
        chefs: [{ peer: 'aaa', species: 'Pikachu' }],
        countdownSeconds: 0,
    });
    s.schedule = [];
    return s;
}

/** The chef below the pot's stove, holding an Oran Berry, pressing interact on it. */
function potOnStove(): KitchenState {
    const s = quiet();
    s.chefs[0].x = 7 * U + U / 2;
    s.chefs[0].y = 2 * U + U / 2;
    const id = s.nextId++;
    s.items[id] = { id, kind: 'ing', itemId: 'oran_berry', via: [], progress: 0 } as KitchenItem;
    s.chefs[0].held = id;
    const press: TickInput = { c: 0, q: 1, i: { kind: 'ia', c: at(7, 1) } };
    return stepKitchen(s, [press]);
}

describe('kitchenFxCues', () => {
    it('numbers the stoves in scan order', () => {
        const numbers = stoveNumbers(gridOf(quiet()));
        const pot = gridOf(quiet()).stationAt[at(7, 1)];
        const pan = gridOf(quiet()).stationAt[at(8, 1)];
        expect(numbers.get(pot)).toBe(1);
        expect(numbers.get(pan)).toBe(2);
    });

    it('cues a boiling pot ready, then about to burn, then burnt — once each, per tick', () => {
        let s = potOnStove();
        const cues: FxCue[] = [];
        for (let i = 0; i < 700; i++) {
            const next = stepKitchen(s, []);
            cues.push(...kitchenFxCues(gridOf(next), s, next));
            s = next;
        }
        expect(cues.map(cue => (cue.kind === 'stove' ? `${cue.stove}:${cue.vessel}:${cue.stage}` : cue.kind))).toEqual([
            '1:pot:done',
            '1:pot:warning',
            '1:pot:burnt',
        ]);
    });

    it('cues a steak straight on a bare stove (#4264 item 3) as the food on it: its first band, then about to burn, then burnt', () => {
        let s = initKitchen({ seed: 20260923, blueprintId: 'diner', menu: ['steak'], chefs: [{ peer: 'aaa', species: 'Pikachu' }], countdownSeconds: 0 });
        s.schedule = [];
        s.chefs[0].x = 8 * U + U / 2;
        s.chefs[0].y = 2 * U + U / 2;
        const id = s.nextId++;
        s.items[id] = { id, kind: 'ing', itemId: 'steak', via: [], progress: 0 } as KitchenItem;
        s.chefs[0].held = id;
        s = stepKitchen(s, [{ c: 0, q: 1, i: { kind: 'ia', c: at(8, 1) } }]);
        const cues: FxCue[] = [];
        for (let i = 0; i < R.doneness['steak'].burnSeconds * R.tickHz + 10; i++) {
            const next = stepKitchen(s, []);
            cues.push(...kitchenFxCues(gridOf(next), s, next));
            s = next;
        }
        expect(cues.map(cue => (cue.kind === 'stove' ? `${cue.stove}:${cue.vessel}:${cue.stage}` : cue.kind))).toEqual([
            '2:food:done',
            '2:food:warning',
            '2:food:burnt',
        ]);
    });

    it('a frame that caught up many ticks cues the stage it landed on, once', () => {
        const start = potOnStove();
        let s = start;
        for (let i = 0; i < 700; i++) s = stepKitchen(s, []);
        const cues = kitchenFxCues(gridOf(s), start, s);
        expect(cues).toEqual([{ kind: 'stove', station: gridOf(s).stationAt[at(7, 1)], stove: 1, vessel: 'pot', stage: 'burnt' }]);
    });

    it('says nothing when nothing changed', () => {
        const s = potOnStove();
        expect(kitchenFxCues(gridOf(s), s, s)).toEqual([]);
    });

    it('cues a combo rise over the table that was served, and not the reset', () => {
        const prev = potOnStove();
        const next = structuredClone(prev);
        next.orders = [{ id: 1, group: 1, table: 7, dish: 'oran_stew', placed: 0, served: true, pay: 10, tip: 2 }];
        prev.orders = [{ ...next.orders[0], served: false }];
        next.score.combo = 13;
        expect(kitchenFxCues(gridOf(next), prev, next)).toEqual([{ kind: 'combo', combo: 13, station: 7 }]);
        const reset = structuredClone(next);
        reset.score.combo = 10;
        expect(kitchenFxCues(gridOf(reset), next, reset)).toEqual([]);
    });
});
