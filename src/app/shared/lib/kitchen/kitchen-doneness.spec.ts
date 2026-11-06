import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import type { KitchenItem, KitchenState } from './kitchen-machine';
import { gridOf, initKitchen, isCooked, stepKitchen, vesselBand, vesselStage, vesselTimer } from './kitchen-machine';
import { parseKitchenState } from './kitchen-parse';
import type { TickInput } from './kitchen-protocol';
import { donenessBand, donenessMiss, donenessTicks, timedDishIn } from './kitchen-recipes';

/**
 * Timed dishes (owner 2026-11-06): "a steak is easy. you put it on the pan,
 * and wait a set amount of time, then its done, there are 3 syles of steak,
 * raree, medium, well done, based on cook time … and then people would ask
 * for certain types of steak."
 *
 * What this pins, at exact ticks: the bands by time on the heat and the burn
 * past the last (`BALANCE.restaurant.doneness`); the band a plated steak
 * keeps; the band a ticket asks for (one draw from the state's RNG); and
 * what a serve pays by how far off it is (`donenessPayByMiss`) — and that a
 * snapshot carrying all of it passes the parse gate.
 *
 * Diner coordinates (x, y): stoves (7,1) and (8,1) — a pot and a pan as
 * authored, both pans on a steak-only menu; (9,1) is the second stove's slot
 * — the steak's crate (1,1), rack (22,2), tables (3,7), (7,7).
 */

const R = BALANCE.restaurant;
const W = 24;
const at = (x: number, y: number) => y * W + x;
const STEAK = R.doneness['steak'];
const ticks = (seconds: number) => Math.round(seconds * R.tickHz);
const SOLO = [{ peer: 'aaa', species: 'Pikachu' }];

let seq = 0;
const ia = (x: number, y: number): TickInput => ({ c: 0, q: ++seq, i: { kind: 'ia', c: at(x, y) } });

function kitchen(menu: readonly string[] = ['steak'], assists = { patience: 0, speed: 0, burn: 0 }, appliances: string[] = []): KitchenState {
    const s = initKitchen({ seed: 11, blueprintId: 'diner', menu, chefs: SOLO, countdownSeconds: 0, assists, appliances });
    s.schedule = [];
    return s;
}

function stand(s: KitchenState, x: number, y: number): void {
    s.chefs[0].x = x * R.cellUnits + R.cellUnits / 2;
    s.chefs[0].y = y * R.cellUnits + R.cellUnits / 2;
}

function give(s: KitchenState, item: Omit<KitchenItem, 'id'>): number {
    const id = s.nextId++;
    s.items[id] = { id, ...item } as KitchenItem;
    s.chefs[0].held = id;
    return id;
}

function run(s: KitchenState, n: number): KitchenState {
    for (let i = 0; i < n; i++) s = stepKitchen(s, []);
    return s;
}

function panAt(s: KitchenState, x: number): KitchenItem {
    return s.items[s.cells[gridOf(s).stationAt[at(x, 1)]].holds[0]];
}

/** A steak on the pan at (8,1), the tick it goes in. */
function steakOn(s: KitchenState): KitchenState {
    stand(s, 8, 2);
    give(s, { kind: 'ing', itemId: 'steak', via: [], progress: 0 });
    return stepKitchen(s, [ia(8, 1)]);
}

/** A group at (3,7) with one order of `dish` for `done`, waiting for food. */
function ordered(s: KitchenState, dishes: { dish: string; done?: number }[]): number {
    const grid = gridOf(s);
    const table = grid.stationAt[at(3, 7)];
    const id = s.nextId++;
    s.customers.push({
        id,
        phase: 'ordered',
        members: dishes.map((d, i) => ({ species: 'Bidoof', dish: d.dish, x: 0, y: 0, path: [], seat: grid.stations[table].seats[i], })),
        table,
        patience: 1000,
        patienceMax: 1000,
        timer: 0,
        angry: false,
    });
    for (const d of dishes) {
        s.orders.push({ id: s.nextId++, group: id, table, dish: d.dish, placed: s.tick, served: false, pay: 0, tip: 0, ...(d.done !== undefined ? { done: d.done } : {}) });
    }
    return id;
}

/** A plate holding a steak taken off in `band`. */
function steakPlate(s: KitchenState, band: number): Omit<KitchenItem, 'id'> {
    const steak = s.nextId++;
    s.items[steak] = { id: steak, kind: 'ing', itemId: 'steak', via: [], progress: 0 };
    const mix = s.nextId++;
    s.items[mix] = { id: mix, kind: 'mix', vessel: 'pan', contents: [steak], progress: 0, done: band };
    return { kind: 'plate', contents: [mix], progress: 0 };
}

describe('a steak cooks by time on the heat: three bands, then it burns', () => {
    const bands = STEAK.bandSeconds.map(ticks);
    const burn = ticks(STEAK.burnSeconds);

    it('is a pan dish of one kitchen ingredient, timed by the restaurant config', () => {
        expect(timedDishIn('pan', ['steak'])?.id).toBe('steak');
        expect(timedDishIn('pot', ['steak'])).toBeNull();
        expect(timedDishIn('pan', ['steak', 'steak'])).toBeNull();
        expect(donenessTicks('steak', 1)).toEqual({ bands, burn });
    });

    it('goes rare, medium, well done and burnt on its exact ticks', () => {
        let s = steakOn(kitchen());
        const pan = () => panAt(s, 8);
        expect(pan().contents).toHaveLength(1);
        // The tick it went in is its first on the heat.
        expect(pan().progress).toBe(1);
        const until = (tick: number) => (s = run(s, tick - pan().progress));
        until(bands[0] - 1);
        expect(vesselBand(s, pan())).toBe(-1);
        expect(vesselStage(s, pan())).toBe('cooking');
        expect(isCooked(pan(), s)).toBe(false);
        until(bands[0]);
        expect(vesselBand(s, pan())).toBe(0);
        expect(vesselStage(s, pan())).toBe('done');
        expect(isCooked(pan(), s)).toBe(true);
        until(bands[1] - 1);
        expect(vesselBand(s, pan())).toBe(0);
        until(bands[1]);
        expect(vesselBand(s, pan())).toBe(1);
        until(bands[2]);
        expect(vesselBand(s, pan())).toBe(2);
        expect(vesselStage(s, pan())).toBe('done');
        // The last 40% of well done is the warning.
        const warn = bands[2] + Math.round((burn - bands[2]) * R.doneWarnFraction);
        until(warn - 1);
        expect(vesselStage(s, pan())).toBe('done');
        until(warn);
        expect(vesselStage(s, pan())).toBe('warning');
        until(burn - 1);
        expect(pan().burnt).toBe(false);
        s = stepKitchen(s, []);
        expect(pan().burnt).toBe(true);
        expect(vesselBand(s, pan())).toBe(3);
        expect(s.score.burnt).toBe(1);
    });

    it('stretches only the last band for the burn assist and the plate warmer, and the assist off never burns', () => {
        const at2 = donenessTicks('steak', 2)!;
        expect(at2.bands).toEqual(bands);
        expect(at2.burn).toBe(bands[2] + 2 * (burn - bands[2]));
        expect(donenessTicks('steak', 0)!.burn).toBeNull();
        // The plate warmer, through the machine's own timer.
        const warm = steakOn(kitchen(['steak'], { patience: 0, speed: 0, burn: 0 }, ['plate_warmer']));
        expect(vesselTimer(warm, panAt(warm, 8))!.ticks.burn).toBe(bands[2] + Math.round((burn - bands[2]) * 1.5));
        // Burn assist off: well done for ever.
        let off = steakOn(kitchen(['steak'], { patience: 0, speed: 0, burn: 2 }));
        off = run(off, burn * 3);
        expect(panAt(off, 8).burnt).toBe(false);
        expect(vesselBand(off, panAt(off, 8))).toBe(2);
    });

    it('cannot be plated raw, and keeps the band it came off the heat in', () => {
        let s = steakOn(kitchen());
        const plate = give(s, { kind: 'plate', contents: [], progress: 0 });
        s = run(s, bands[0] - 2);
        s = stepKitchen(s, [ia(8, 1)]);
        expect(s.chefs[0].bonk).toBe(1);
        expect(s.items[plate].contents).toEqual([]);
        s = run(s, bands[1] - panAt(s, 8).progress);
        s = stepKitchen(s, [ia(8, 1)]);
        const mix = s.items[s.items[plate].contents![0]];
        expect(mix).toMatchObject({ kind: 'mix', vessel: 'pan', done: 1 });
        expect(panAt(s, 8).contents).toEqual([]);
        expect(panAt(s, 8).progress).toBe(0);
    });

    it('band() reads the boundaries as starts', () => {
        const t = donenessTicks('steak', 1)!;
        expect([0, bands[0] - 1, bands[0], bands[1], bands[2], burn].map(p => donenessBand(t, p))).toEqual([-1, -1, 0, 1, 2, 3]);
    });
});

describe('customers order a doneness, and a serve pays by how close it is', () => {
    it('draws the ticket\'s band from the state\'s RNG as the order is taken — and only for a timed dish', () => {
        const take = (dish: string) => {
            const s = kitchen(['steak', 'apple_slices']);
            const id = ordered(s, [{ dish }]);
            s.orders = [];
            s.customers.find(g => g.id === id)!.phase = 'waiting';
            stand(s, 3, 6);
            return stepKitchen(s, [ia(3, 7)]);
        };
        const a = take('steak');
        const b = take('steak');
        expect(a.orders).toHaveLength(1);
        expect(a.orders[0].done).toBeGreaterThanOrEqual(0);
        expect(a.orders[0].done).toBeLessThanOrEqual(2);
        // Every client takes the same order: the draw is the state's, and the stream moved on by it.
        expect(b.orders[0].done).toBe(a.orders[0].done);
        expect(b.rng).toBe(a.rng);
        expect(a.rng).not.toBe(take('apple_slices').rng);
        expect(take('apple_slices').orders[0].done).toBeUndefined();
    });

    it.each([
        [1, 1, 0, 13, 'exact: full pay, and the combo climbs'],
        [1, 2, 1, 12, 'a band off: half, and the combo holds'],
        [0, 2, 2, R.comboStartTenths, 'rare for well done: nothing, and the combo breaks'],
    ])('ordered band %i, served %i: %i off — combo %i (%s)', (wanted, served, miss, combo) => {
        let s = kitchen();
        s.score.combo = 12;
        ordered(s, [{ dish: 'steak', done: wanted }]);
        stand(s, 3, 6);
        give(s, steakPlate(s, served));
        s = stepKitchen(s, [ia(3, 7)]);
        const order = s.orders[0];
        expect(order).toMatchObject({ served: true, miss });
        const base = (40 * 12 * R.donenessPayByMiss[miss]) / 10;
        expect(order.pay).toBe(Math.round(base));
        expect(order.tip).toBe(Math.round(base * R.tipFraction));
        // Fed either way: the customer eats, and counts as served.
        expect(s.score.served).toBe(1);
        expect(s.customers[0].phase).toBe('eating');
        expect(s.score.combo).toBe(combo);
    });

    it('gives a pair\'s plate to the ticket asking for its band, whichever is older', () => {
        let s = kitchen();
        ordered(s, [
            { dish: 'steak', done: 0 },
            { dish: 'steak', done: 2 },
        ]);
        stand(s, 3, 6);
        give(s, steakPlate(s, 2));
        s = stepKitchen(s, [ia(3, 7)]);
        expect(s.orders.map(o => [o.done, o.served, o.miss])).toEqual([
            [0, false, undefined],
            [2, true, 0],
        ]);
    });

    it('feeds a wrong band to the oldest ticket when none matches', () => {
        let s = kitchen();
        ordered(s, [{ dish: 'steak', done: 0 }]);
        stand(s, 3, 6);
        give(s, steakPlate(s, 1));
        s = stepKitchen(s, [ia(3, 7)]);
        expect(s.orders[0]).toMatchObject({ served: true, miss: 1 });
    });
});

describe('the parse gate carries the bands', () => {
    it('accepts a snapshot with a steak on a pan, a plated band and a banded ticket', () => {
        let s = steakOn(kitchen());
        s = run(s, ticks(STEAK.bandSeconds[1]));
        ordered(s, [{ dish: 'steak', done: 1 }]);
        const plate = give(s, steakPlate(s, 1));
        expect(s.items[plate].kind).toBe('plate');
        const wire = JSON.parse(JSON.stringify(s));
        expect(parseKitchenState(wire)).toEqual(s);
    });

    it('refuses a band out of range on an item or an order', () => {
        const s = kitchen();
        ordered(s, [{ dish: 'steak', done: 1 }]);
        give(s, steakPlate(s, 1));
        const badOrder = JSON.parse(JSON.stringify(s));
        badOrder.orders[0].done = 3;
        expect(parseKitchenState(badOrder)).toBeNull();
        const badItem = JSON.parse(JSON.stringify(s));
        const mix = Object.values(badItem.items as Record<string, KitchenItem>).find(item => item.kind === 'mix')!;
        (mix as { done: number }).done = -1;
        expect(parseKitchenState(badItem)).toBeNull();
    });
});

describe('a steak-only kitchen', () => {
    it('stands a pan on every stove, and the authored pots come back with a pot dish on the menu', () => {
        const steak = kitchen();
        expect([7, 8].map(x => panAt(steak, x).kind)).toEqual(['pan', 'pan']);
        const both = kitchen(['steak', 'oran_stew']);
        expect([7, 8].map(x => panAt(both, x).kind)).toEqual(['pot', 'pan']);
        const plain = kitchen(['apple_slices', 'oran_stew', 'sitrus_sizzle']);
        expect([7, 8].map(x => panAt(plain, x).kind)).toEqual(['pot', 'pan']);
        // The second stove, once bought, carries a pan too.
        const second = kitchen(['steak'], undefined, ['second_stove']);
        expect([7, 8, 9].map(x => panAt(second, x).kind)).toEqual(['pan', 'pan', 'pan']);
    });

    it('scores misses the same way however far: donenessMiss caps at two', () => {
        expect([donenessMiss(0, 0), donenessMiss(0, 1), donenessMiss(2, 0), donenessMiss(1, 2)]).toEqual([0, 1, 2, 1]);
    });
});

