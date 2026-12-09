import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { KitchenItem, KitchenState } from './kitchen-machine';
import { gridOf, initKitchen, isCooked, platedBand, stepKitchen, vesselBand, vesselStage, vesselTimer } from './kitchen-machine';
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
 * Since #4264 item 3 (owner: "using a pan for steak is too annoying, just
 * let people cook using the stove immediately") a timed dish cooks straight
 * on the stove: the raw steak sits on it (`cell.holds`), its own `progress`
 * and `burnt` the cook clock, and a plate pressed on it takes it in its band.
 * Since #6134 (owner, reversing #4264's "only onto a plate") empty hands lift
 * it cooked, as that same dish in its band, to plate on a counter or at the rack.
 *
 * Diner coordinates (x, y): stoves (7,1) and (8,1) — a pot and a pan as
 * authored, both bare on a steak-only menu; (9,1) is the second stove's slot
 * — the steak's crate (1,1), rack (22,2), bin (22,3), tables (3,7), (7,7).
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

/** What stands on the stove at (x, 1): a pot, a pan, the steak cooking straight on it — or undefined, bare. */
function panAt(s: KitchenState, x: number): KitchenItem {
    return s.items[s.cells[gridOf(s).stationAt[at(x, 1)]].holds[0]];
}

/** A steak straight on the bare stove at (8,1), the tick it goes down. */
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
        expect(s.chefs[0].held).toBe(-1);
        expect(pan()).toMatchObject({ kind: 'ing', itemId: 'steak' });
        // The tick it went down is its first on the heat.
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
        expect(pan().burnt).toBeFalsy();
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
        expect(panAt(off, 8).burnt).toBeFalsy();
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
        // The same dish a pan makes, in the band it came off in, and the stove bare again.
        expect(mix).toMatchObject({ kind: 'mix', vessel: 'pan', done: 1 });
        expect(s.items[mix.contents![0]]).toMatchObject({ kind: 'ing', itemId: 'steak', progress: 0 });
        expect(panAt(s, 8)).toBeUndefined();
        expect(s.chefs[0].held).toBe(plate);
    });

    // #6134 (owner, 2026-12-09) reverses #4264 item 3's "comes off only onto
    // a plate": empty hands lift cooked griddle food as the cooked dish, in
    // its band, exactly the dish a plate pressed on it takes. Raw and
    // cooking food still refuses; burnt food still lifts as it is, for the bin.
    it('refuses empty hands raw or cooking, lifts the cooked dish in its band, and lifts burnt food as it is for the bin', () => {
        let s = steakOn(kitchen());
        const steak = panAt(s, 8).id;
        s = run(s, 5);
        s = stepKitchen(s, [ia(8, 1)]);
        expect(s.chefs[0].bonk).toBe(1);
        expect(s.chefs[0].held).toBe(-1);
        expect(panAt(s, 8).id).toBe(steak);
        // The last tick before rare: still cooking, still refused.
        s = run(s, bands[0] - 1 - panAt(s, 8).progress);
        s = stepKitchen(s, [ia(8, 1)]);
        expect(s.chefs[0].bonk).toBe(2);
        expect(panAt(s, 8).id).toBe(steak);
        // Medium: the cooked dish comes off into empty hands, and the stove is bare.
        s = run(s, bands[1] - panAt(s, 8).progress);
        s = stepKitchen(s, [ia(8, 1)]);
        expect(s.chefs[0].bonk).toBe(2);
        const mix = s.items[s.chefs[0].held];
        expect(mix).toMatchObject({ kind: 'mix', vessel: 'pan', contents: [steak], progress: 0, done: 1 });
        expect(s.items[steak]).toMatchObject({ kind: 'ing', itemId: 'steak', progress: 0 });
        expect(panAt(s, 8)).toBeUndefined();

        // Burnt: a plate will not take it; empty hands lift it as it is.
        let b = run(steakOn(kitchen()), burn);
        const burnt = panAt(b, 8).id;
        expect(panAt(b, 8).burnt).toBe(true);
        const plate = give(b, { kind: 'plate', contents: [], progress: 0 });
        b = stepKitchen(b, [ia(8, 1)]);
        expect(b.chefs[0].bonk).toBe(1);
        b.chefs[0].held = -1;
        delete b.items[plate];
        b = stepKitchen(b, [ia(8, 1)]);
        expect(b.chefs[0].held).toBe(burnt);
        expect(b.items[burnt]).toMatchObject({ kind: 'ing', burnt: true });
        expect(panAt(b, 8)).toBeUndefined();
        // Nor does it go back on: burnt food is the bin's.
        b = stepKitchen(b, [ia(8, 1)]);
        expect(b.chefs[0].bonk).toBe(2);
        stand(b, 21, 3);
        b = stepKitchen(b, [ia(22, 3)]);
        expect(b.chefs[0].held).toBe(-1);
        expect(b.items[burnt]).toBeUndefined();
    });

    it.each([0, 1, 2])('lifted in band %i, it is the same dish a plate pressed on the stove takes', band => {
        let lifted = steakOn(kitchen());
        lifted = run(lifted, bands[band] - panAt(lifted, 8).progress);
        let plated = structuredClone(lifted);
        lifted = stepKitchen(lifted, [ia(8, 1)]);
        const plate = give(plated, { kind: 'plate', contents: [], progress: 0 });
        plated = stepKitchen(plated, [ia(8, 1)]);
        const fromHands = lifted.items[lifted.chefs[0].held];
        const fromPlate = plated.items[plated.items[plate].contents![0]];
        expect(fromHands).toMatchObject({ kind: 'mix', vessel: 'pan', done: band });
        const { id: _a, ...a } = fromHands;
        const { id: _b, ...b } = fromPlate;
        expect(a).toEqual(b);
        expect(lifted.items[fromHands.contents![0]]).toEqual(plated.items[fromPlate.contents![0]]);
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
    it('starts every stove bare and holds no pans; the authored vessels come back with a dish that needs one', () => {
        const steak = kitchen();
        expect([7, 8].map(x => panAt(steak, x))).toEqual([undefined, undefined]);
        expect(Object.values(steak.items).filter(item => item.kind === 'pan' || item.kind === 'pot')).toEqual([]);
        expect(Object.keys(gridOf(kitchen(['steak', 'hotcakes', 'apple_slices'])).vessels)).toEqual([]);
        const both = kitchen(['steak', 'oran_stew']);
        expect([7, 8].map(x => panAt(both, x).kind)).toEqual(['pot', 'pan']);
        const plain = kitchen(['apple_slices', 'oran_stew', 'sitrus_sizzle']);
        expect([7, 8].map(x => panAt(plain, x).kind)).toEqual(['pot', 'pan']);
        // The second stove, once bought, starts bare too.
        const second = kitchen(['steak'], undefined, ['second_stove']);
        expect([7, 8, 9].map(x => panAt(second, x))).toEqual([undefined, undefined, undefined]);
    });

    it('cooks hotcakes straight on the stove too', () => {
        let s = kitchen(['steak', 'hotcakes']);
        stand(s, 8, 2);
        give(s, { kind: 'ing', itemId: 'batter', via: [], progress: 0 });
        s = stepKitchen(s, [ia(8, 1)]);
        expect(panAt(s, 8)).toMatchObject({ kind: 'ing', itemId: 'batter', progress: 1 });
        expect(vesselTimer(s, panAt(s, 8))?.dish).toBe('hotcakes');
    });
});

describe('pans stay for the pan dishes that are not timed', () => {
    /** Steak and the Sizzle: the pot at (7,1) taken off, so (7,1) is bare and (8,1) still has its pan. */
    function sizzleDay(): KitchenState {
        const s = kitchen(['steak', 'sitrus_sizzle']);
        const stove = s.cells[gridOf(s).stationAt[at(7, 1)]];
        delete s.items[stove.holds[0]];
        stove.holds = [];
        return s;
    }

    it('Sitrus Sizzle still needs its pan: a chopped Sitrus on a bare stove is refused, in the pan it fries', () => {
        let s = sizzleDay();
        stand(s, 7, 2);
        const sitrus = give(s, { kind: 'ing', itemId: 'sitrus_berry', via: ['chop'], progress: 0 });
        s = stepKitchen(s, [ia(7, 1)]);
        expect(s.chefs[0].bonk).toBe(1);
        expect(panAt(s, 7)).toBeUndefined();
        s = stepKitchen(s, [ia(8, 1)]);
        expect(s.chefs[0].held).toBe(-1);
        expect(panAt(s, 8)).toMatchObject({ kind: 'pan', contents: [sitrus] });
    });

    it('a steak may still cook in an empty pan as before, or straight on the bare stove beside it', () => {
        let s = sizzleDay();
        stand(s, 7, 2);
        const inPan = give(s, { kind: 'ing', itemId: 'steak', via: [], progress: 0 });
        s = stepKitchen(s, [ia(8, 1)]);
        expect(panAt(s, 8)).toMatchObject({ kind: 'pan', contents: [inPan] });
        expect(vesselTimer(s, panAt(s, 8))?.dish).toBe('steak');
        const onStove = give(s, { kind: 'ing', itemId: 'steak', via: [], progress: 0 });
        s = stepKitchen(s, [ia(7, 1)]);
        expect(panAt(s, 7).id).toBe(onStove);
        s = run(s, ticks(STEAK.bandSeconds[0]));
        expect([vesselBand(s, panAt(s, 7)), vesselBand(s, panAt(s, 8))]).toEqual([0, 0]);
    });

    it('scores misses the same way however far: donenessMiss caps at two', () => {
        expect([donenessMiss(0, 0), donenessMiss(0, 1), donenessMiss(2, 0), donenessMiss(1, 2)]).toEqual([0, 1, 2, 1]);
    });
});


/**
 * #6134 (owner, 2026-12-09): a cooked dish lifted off the griddle by empty
 * hands is plated on a counter or pass (either one in hand) or at the plate
 * rack, keeping its band all the way to the ticket. Everywhere else refuses
 * it but the bin. Counter (11,1), board (13,1).
 */
describe('a cooked dish lifted off the stove', () => {
    const bands = STEAK.bandSeconds.map(ticks);

    /** A steak cooked straight on (8,1) to `band`, lifted by empty hands. */
    function lifted(band: number, s: KitchenState = kitchen()): KitchenState {
        s = steakOn(s);
        s = run(s, bands[band] - panAt(s, 8).progress);
        s = stepKitchen(s, [ia(8, 1)]);
        expect(s.items[s.chefs[0].held]).toMatchObject({ kind: 'mix', done: band });
        return s;
    }

    function cell(s: KitchenState, x: number, y: number) {
        return s.cells[gridOf(s).stationAt[at(x, y)]];
    }

    /** Serve the held plate at (3,7) to a ticket for `band`: it must land exact. */
    function serveExact(s: KitchenState, band: number): void {
        const plate = s.items[s.chefs[0].held];
        expect(plate.kind).toBe('plate');
        expect(platedBand(s, plate)).toBe(band);
        ordered(s, [{ dish: 'steak', done: band === 0 ? 1 : 0 }, { dish: 'steak', done: band }]);
        stand(s, 3, 6);
        s = stepKitchen(s, [ia(3, 7)]);
        expect(s.chefs[0].held).toBe(-1);
        expect(s.orders.find(o => o.served)).toMatchObject({ done: band, miss: 0 });
    }

    it.each([0, 1, 2])('band %i: onto a plate on a counter, then served at that band', band => {
        let s = kitchen();
        stand(s, 11, 2);
        const plate = give(s, { kind: 'plate', contents: [], progress: 0 });
        s = stepKitchen(s, [ia(11, 1)]);
        s = lifted(band, s);
        const mix = s.chefs[0].held;
        stand(s, 11, 2);
        s = stepKitchen(s, [ia(11, 1)]);
        expect(s.chefs[0].held).toBe(-1);
        expect(s.items[plate].contents).toEqual([mix]);
        expect(cell(s, 11, 1).holds).toEqual([plate]);
        s = stepKitchen(s, [ia(11, 1)]);
        expect(s.chefs[0].held).toBe(plate);
        serveExact(s, band);
    });

    it.each([0, 1, 2])('band %i: set down on a counter, a plate in hand takes it, then served at that band', band => {
        let s = lifted(band);
        const mix = s.chefs[0].held;
        stand(s, 11, 2);
        s = stepKitchen(s, [ia(11, 1)]);
        expect(s.chefs[0].held).toBe(-1);
        expect(cell(s, 11, 1).holds).toEqual([mix]);
        const plate = give(s, { kind: 'plate', contents: [], progress: 0 });
        s = stepKitchen(s, [ia(11, 1)]);
        expect(s.chefs[0].held).toBe(plate);
        expect(s.items[plate].contents).toEqual([mix]);
        expect(cell(s, 11, 1).holds).toEqual([]);
        serveExact(s, band);
    });

    it.each([0, 1, 2])('band %i: at the rack, onto a new plate from it, then served at that band', band => {
        let s = lifted(band);
        const mix = s.chefs[0].held;
        const rack = cell(s, 22, 2);
        const plates = rack.count;
        expect(plates).toBeGreaterThan(0);
        stand(s, 21, 2);
        s = stepKitchen(s, [ia(22, 2)]);
        expect(cell(s, 22, 2).count).toBe(plates - 1);
        expect(s.items[s.chefs[0].held]).toMatchObject({ kind: 'plate', contents: [mix] });
        serveExact(s, band);
    });

    it('the rack refuses it with no plates left, or when no dish on the menu plates it', () => {
        let s = lifted(1);
        const mix = s.chefs[0].held;
        stand(s, 21, 2);
        cell(s, 22, 2).count = 0;
        s = stepKitchen(s, [ia(22, 2)]);
        expect(s.chefs[0].bonk).toBe(1);
        expect(s.chefs[0].held).toBe(mix);
        cell(s, 22, 2).count = 3;
        s.menu = ['apple_slices'];
        s = stepKitchen(s, [ia(22, 2)]);
        expect(s.chefs[0].bonk).toBe(2);
        expect(s.chefs[0].held).toBe(mix);
        expect(cell(s, 22, 2).count).toBe(3);
    });

    it('refuses to go on a stove, a board, into a pot or a pan, or to a table; the bin takes it', () => {
        // A bare stove wants raw food, and the stove it came off is bare now.
        let s = lifted(2);
        const mix = s.chefs[0].held;
        const steak = s.items[mix].contents![0];
        s = stepKitchen(s, [ia(8, 1)]);
        s = stepKitchen(s, [ia(7, 1)]);
        expect(s.chefs[0].bonk).toBe(2);
        expect([panAt(s, 7), panAt(s, 8)]).toEqual([undefined, undefined]);
        // The board takes only an ingredient.
        stand(s, 13, 2);
        s = stepKitchen(s, [ia(13, 1)]);
        expect(s.chefs[0].bonk).toBe(3);
        expect(cell(s, 13, 1).holds).toEqual([]);
        // A table wants a plate, even from a group waiting on a steak.
        ordered(s, [{ dish: 'steak', done: 2 }]);
        stand(s, 3, 6);
        s = stepKitchen(s, [ia(3, 7)]);
        expect(s.chefs[0].bonk).toBe(4);
        expect(s.orders[0].served).toBe(false);
        expect(s.chefs[0].held).toBe(mix);
        // The bin destroys it, steak and all.
        stand(s, 21, 3);
        s = stepKitchen(s, [ia(22, 3)]);
        expect(s.chefs[0].held).toBe(-1);
        expect([s.items[mix], s.items[steak]]).toEqual([undefined, undefined]);

        // A pot and a pan (the stew day's) will not take it either.
        let v = kitchen(['steak', 'oran_stew']);
        stand(v, 8, 2);
        const held = give(v, steakPlate(v, 1));
        const dish = v.items[held].contents![0];
        delete v.items[held];
        v.chefs[0].held = dish;
        v = stepKitchen(v, [ia(7, 1)]);
        v = stepKitchen(v, [ia(8, 1)]);
        expect(v.chefs[0].bonk).toBe(2);
        expect(v.chefs[0].held).toBe(dish);
        expect([panAt(v, 7).contents, panAt(v, 8).contents]).toEqual([[], []]);
    });
});
