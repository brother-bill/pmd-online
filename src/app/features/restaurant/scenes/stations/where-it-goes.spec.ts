import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { gridOf, initKitchen } from '../../lib/kitchen/kitchen-machine';
import type { KitchenItem, KitchenState } from '../../lib/kitchen/kitchen-machine';
import { whereItGoes } from './where-it-goes';

/**
 * "Where does this go?" (R23). On the Diner: pot (7,1), pan (8,1), press
 * (10,1), boards (13,1) and (14,1), sink (22,1), the plate rack (22,2),
 * counters along row 5.
 */
const W = 24;
const at = (x: number, y: number) => y * W + x;
const R = BALANCE.restaurant;
const POT = at(7, 1);
const PAN = at(8, 1);
const PRESS = at(10, 1);
const BOARDS = [at(13, 1), at(14, 1)];

function kitchen(): KitchenState {
    const s = initKitchen({
        seed: 7,
        blueprintId: 'diner',
        menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle', 'dream_juice'],
        chefs: [{ peer: 'me', species: '0025' }],
        countdownSeconds: 0,
    });
    s.schedule = [];
    s.phase = 'service';
    return s;
}

function add(s: KitchenState, item: Omit<KitchenItem, 'id' | 'progress'>): number {
    const id = s.nextId++;
    s.items[id] = { progress: 0, ...item, id } as KitchenItem;
    return id;
}

const hold = (s: KitchenState, id: number) => (s.chefs[0].held = id);
const cellOf = (s: KitchenState, c: number) => s.cells[gridOf(s).stationAt[c]];
const lit = (s: KitchenState) => whereItGoes(s, gridOf(s), 0).sort((a, b) => a - b);

describe('where the held item goes next (R23)', () => {
    it('lights nothing with free hands, or before the doors open', () => {
        const s = kitchen();
        expect(lit(s)).toEqual([]);
        hold(s, add(s, { kind: 'dirty', count: 1 }));
        s.phase = 'countdown';
        expect(lit(s)).toEqual([]);
    });

    it('food still to chop: a free board, and nowhere else', () => {
        const s = kitchen();
        hold(s, add(s, { kind: 'ing', itemId: 'sitrus_berry', via: [] }));
        expect(lit(s)).toEqual(BOARDS);
        cellOf(s, BOARDS[0]).holds = [add(s, { kind: 'ing', itemId: 'apple_red', via: [] })];
        expect(lit(s)).toEqual([BOARDS[1]]);
    });

    it('a chopped Sitrus: the pan — not the pots (the playtest)', () => {
        const s = kitchen();
        const berry = add(s, { kind: 'ing', itemId: 'sitrus_berry', via: ['chop'] });
        hold(s, berry);
        expect(lit(s)).toEqual([PAN]);
        // A pan already holding its one Sitrus has no room for this one.
        const pan = s.items[cellOf(s, PAN).holds[0]];
        pan.contents = [add(s, { kind: 'ing', itemId: 'sitrus_berry', via: ['chop'] })];
        expect(lit(s)).toEqual([]);
    });

    it('a raw Oran Berry: the pot for the stew and the press for the juice', () => {
        const s = kitchen();
        hold(s, add(s, { kind: 'ing', itemId: 'oran_berry', via: [] }));
        expect(lit(s)).toEqual([POT, PRESS]);
    });

    it('chopped apple: the stew pot, and a plate waiting on a counter', () => {
        const s = kitchen();
        hold(s, add(s, { kind: 'ing', itemId: 'apple_red', via: ['chop'] }));
        expect(lit(s)).toEqual([POT]);
        cellOf(s, at(1, 5)).holds = [add(s, { kind: 'plate', contents: [] })];
        expect(lit(s)).toEqual([POT, at(1, 5)]);
    });

    it('a finished plate: the table whose ticket it is', () => {
        const s = kitchen();
        const grid = gridOf(s);
        const [mine, other] = grid.tables;
        s.orders = [
            { id: 1, group: 1, table: mine, dish: 'apple_slices', placed: 0, served: false, pay: 0, tip: 0 },
            { id: 2, group: 2, table: other, dish: 'sitrus_sizzle', placed: 0, served: false, pay: 0, tip: 0 },
        ];
        const slices = add(s, { kind: 'ing', itemId: 'apple_red', via: ['chop'] });
        hold(s, add(s, { kind: 'plate', contents: [slices] }));
        expect(lit(s)).toEqual([grid.stations[mine].c]);
    });

    it('an empty plate: the done pan to plate up from', () => {
        const s = kitchen();
        const pan = s.items[cellOf(s, PAN).holds[0]];
        pan.contents = [add(s, { kind: 'ing', itemId: 'sitrus_berry', via: ['chop'] })];
        hold(s, add(s, { kind: 'plate', contents: [] }));
        expect(lit(s)).toEqual([]);
        pan.progress = R.frySeconds * R.tickHz;
        expect(lit(s)).toEqual([PAN]);
    });

    it('a raw steak (#4264 item 3): every bare stove on a steak day; a plate: the stove its steak is cooked on', () => {
        const s = initKitchen({ seed: 7, blueprintId: 'diner', menu: ['steak'], chefs: [{ peer: 'me', species: '0025' }], countdownSeconds: 0 });
        s.schedule = [];
        s.phase = 'service';
        const steak = add(s, { kind: 'ing', itemId: 'steak', via: [] });
        hold(s, steak);
        expect(lit(s)).toEqual([POT, PAN]);
        cellOf(s, PAN).holds = [steak];
        s.chefs[0].held = -1;
        hold(s, add(s, { kind: 'plate', contents: [] }));
        // Raw: no plate yet. In its first band: that stove.
        expect(lit(s)).toEqual([]);
        s.items[steak].progress = R.doneness['steak'].bandSeconds[0] * R.tickHz;
        expect(lit(s)).toEqual([PAN]);
        // Burnt: only the bin takes it now.
        s.items[steak].burnt = true;
        expect(lit(s)).toEqual([]);
    });

    it('a steak lifted off the stove (#6134): the rack with clean plates, and a plate set down on a counter', () => {
        const s = initKitchen({ seed: 7, blueprintId: 'diner', menu: ['steak'], chefs: [{ peer: 'me', species: '0025' }], countdownSeconds: 0 });
        s.schedule = [];
        s.phase = 'service';
        const RACK = at(22, 2);
        const COUNTER = at(1, 5);
        const steak = add(s, { kind: 'ing', itemId: 'steak', via: [] });
        const dish = add(s, { kind: 'mix', vessel: 'pan', contents: [steak], done: 1 });
        hold(s, dish);
        expect(cellOf(s, RACK).count).toBeGreaterThan(0);
        expect(lit(s)).toEqual([RACK]);
        const plate = add(s, { kind: 'plate', contents: [] });
        cellOf(s, COUNTER).holds = [plate];
        expect(lit(s)).toEqual([RACK, COUNTER]);
        // No clean plates left: only the plate set down.
        cellOf(s, RACK).count = 0;
        expect(lit(s)).toEqual([COUNTER]);
        // A plate that already holds a steak takes no second one.
        s.items[plate].contents = [add(s, { kind: 'mix', vessel: 'pan', contents: [add(s, { kind: 'ing', itemId: 'steak', via: [] })], done: 0 })];
        expect(lit(s)).toEqual([]);
    });

    it('an empty plate: the lifted steak set down on a counter (#6134)', () => {
        const s = initKitchen({ seed: 7, blueprintId: 'diner', menu: ['steak'], chefs: [{ peer: 'me', species: '0025' }], countdownSeconds: 0 });
        s.schedule = [];
        s.phase = 'service';
        const COUNTER = at(1, 5);
        hold(s, add(s, { kind: 'plate', contents: [] }));
        expect(lit(s)).toEqual([]);
        const steak = add(s, { kind: 'ing', itemId: 'steak', via: [] });
        cellOf(s, COUNTER).holds = [add(s, { kind: 'mix', vessel: 'pan', contents: [steak], done: 1 })];
        expect(lit(s)).toEqual([COUNTER]);
        // Raw steak set down is no dish yet: the plate does not light it.
        cellOf(s, COUNTER).holds = [add(s, { kind: 'ing', itemId: 'steak', via: [] })];
        expect(lit(s)).toEqual([]);
    });

    it('a chopped Sitrus never lights a bare stove: it needs its pan', () => {
        const s = kitchen();
        cellOf(s, POT).holds = [];
        hold(s, add(s, { kind: 'ing', itemId: 'sitrus_berry', via: ['chop'] }));
        expect(lit(s)).toEqual([PAN]);
    });

    it('a pan carried off: back to a free burner; dirty plates: the sink', () => {
        const s = kitchen();
        const pan = cellOf(s, PAN).holds[0];
        cellOf(s, PAN).holds = [];
        hold(s, pan);
        expect(lit(s)).toEqual([PAN]);
        hold(s, add(s, { kind: 'dirty', count: 2 }));
        expect(lit(s)).toEqual([at(22, 1)]);
    });
});
