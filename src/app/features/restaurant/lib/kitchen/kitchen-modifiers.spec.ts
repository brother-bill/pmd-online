import { BALANCE } from '../../../../shared/config/balance.config';
import { getBlueprint } from '../../config/restaurant/blueprints';
import { DAYS } from '../../config/restaurant/days.config';
import type { KitchenAssists, KitchenItem, KitchenSetup, KitchenState } from './kitchen-machine';
import { cookMenu, gridOf, initKitchen, outageAt, stepKitchen, vesselStage } from './kitchen-machine';
import type { KitchenLayout } from './kitchen-layout';
import { layoutOf } from './kitchen-layout';
import { chefScale, offMenuCandidates, shortageItem } from './kitchen-modifiers';
import type { KitchenIntent, TickInput } from './kitchen-protocol';
import type { RestaurantCheckpoint } from './kitchen-run';
import { runIdOf } from './kitchen-run';

/**
 * Every modifier kind at exact ticks (doc 45 §14, §16.9), and the upgrades
 * that answer them (§15.1). Each test opens the day it is about straight
 * from a checkpoint — the same path a resumed run takes — so a day-8 rule
 * needs no seven days of cooking first.
 *
 * Diner coordinates (x, y), as in `kitchen-machine.spec.ts`: pot (7,1), pan
 * (8,1), boards (13,1)/(14,1), sink (22,1), rack (22,2), bin (22,3), radio
 * (22,10); tables at (3,7), (7,7), (11,7) and (3,9), (7,9), (11,9). Days 1–4
 * cook their own timed dishes (`DayDef.dishes`) and every stove carries a
 * pan on them, so a test about a pot, or the menu's dishes, opens day 5.
 */

const R = BALANCE.restaurant;
const W = 24;
const U = R.cellUnits;
const at = (x: number, y: number) => y * W + x;
const secs = (s: number) => Math.round(s * R.tickHz);
const DINER = getBlueprint('diner')!;
const MENU = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];
const SOLO = [{ peer: 'aaa', species: 'Pikachu' }];
const SEED = 20260923;

interface DayOptions {
    upgrades?: string[];
    layout?: KitchenLayout;
    assists?: KitchenAssists;
    menu?: string[];
    dishes?: string[];
    chefs?: KitchenSetup['chefs'];
    seed?: number;
}

/** A run on the eve of `day`, from its checkpoint. */
function planning(day: number, o: DayOptions = {}): KitchenState {
    const cp: RestaurantCheckpoint = {
        v: 1,
        runId: runIdOf(o.seed ?? SEED),
        day,
        savedAt: 0,
        remix: false,
        blueprintId: 'diner',
        palette: { tileset: 't', variant: 'v' },
        layout: o.layout ?? layoutOf(DINER),
        menu: o.menu ?? MENU,
        upgrades: o.upgrades ?? [],
        till: 0,
        radio: { playlist: ['a', 'b', 'c'], at: 0 },
        assists: o.assists ?? { patience: 0, speed: 0, burn: 0 },
        rng: o.seed ?? SEED,
        ledger: Array.from({ length: day - 1 }, (_, i) => ({
            day: i + 1, takings: 0, served: 0, lost: 0, limit: 4, stars: 1, mods: [],
        })),
        cooks: [],
    };
    return initKitchen({
        seed: 0,
        blueprintId: 'diner',
        menu: MENU,
        chefs: o.chefs ?? SOLO,
        species: ['Fomantis', 'Wingull', 'Wurmple'],
        run: { dishes: o.dishes ?? ['apple_slices', 'oran_stew', 'sitrus_sizzle', 'dream_juice'] },
        resume: cp,
    });
}

/** `day` open and past its countdown, with nobody walking in unless `keep`. */
function openOn(day: number, o: DayOptions & { keep?: boolean } = {}): KitchenState {
    let s = stepKitchen(planning(day, o), [{ h: { kind: 'open', roster: [...(o.chefs ?? SOLO)] } }]);
    while (s.phase === 'countdown') s = stepKitchen(s, []);
    if (!o.keep) {
        s = structuredClone(s);
        s.schedule = [];
    }
    return s;
}

let seq = 0;
const press = (c: number, i: KitchenIntent): TickInput => ({ c, q: ++seq, i });
const ia = (c: number, x: number, y: number) => press(c, { kind: 'ia', c: at(x, y) });
const mv = (c: number, d: 0 | 3) => press(c, { kind: 'mv', d, x: 0, y: 0 });

function run(s: KitchenState, ticks: number, inputs: TickInput[] = []): KitchenState {
    let out = stepKitchen(s, inputs);
    for (let i = 1; i < ticks; i++) out = stepKitchen(out, []);
    return out;
}

function stand(s: KitchenState, c: number, x: number, y: number): void {
    s.chefs[c].x = x * U + U / 2;
    s.chefs[c].y = y * U + U / 2;
}

function give(s: KitchenState, c: number, item: Omit<KitchenItem, 'id'>): number {
    const id = s.nextId++;
    s.items[id] = { id, ...item };
    s.chefs[c].held = id;
    return id;
}

function cellAt(s: KitchenState, x: number, y: number) {
    return s.cells[gridOf(s).stationAt[at(x, y)]];
}

/** A one-member group already sat at the table at (x, y), in `phase`, having ordered `dish`. */
function seat(
    s: KitchenState,
    x: number,
    y: number,
    dish: string,
    phase: 'waiting' | 'ordered' | 'eating',
    extra: Record<string, unknown> = {},
): number {
    const grid = gridOf(s);
    const table = grid.stationAt[at(x, y)];
    const seatCell = grid.stations[table].seats[0];
    const id = s.nextId++;
    s.customers.push({
        id,
        phase,
        members: [{
            species: 'Bidoof',
            dish,
            x: (seatCell % W) * U + U / 2,
            y: Math.floor(seatCell / W) * U + U / 2,
            path: [],
            seat: seatCell,
            ...(extra['member'] as object),
        }],
        table,
        patience: 1200,
        patienceMax: 1200,
        timer: phase === 'eating' ? 5 : 0,
        angry: false,
        ...(extra['group'] as object),
    });
    if (phase !== 'waiting') {
        s.orders.push({
            id: s.nextId++, group: id, table, dish, placed: s.tick,
            served: phase === 'eating', pay: 0, tip: 0,
        });
    }
    return id;
}

function plateOf(s: KitchenState, ...contents: Omit<KitchenItem, 'id'>[]): Omit<KitchenItem, 'id'> {
    const ids = contents.map(item => {
        const id = s.nextId++;
        s.items[id] = { id, ...item };
        return id;
    });
    return { kind: 'plate', contents: ids, progress: 0 };
}
const choppedApple: Omit<KitchenItem, 'id'> = { kind: 'ing', itemId: 'apple_red', via: ['chop'], progress: 0 };

beforeEach(() => {
    seq = 0;
});

describe('day 3 — Power Cut: the stoves freeze and resume (§14)', () => {
    it('freezes a steak on its stove on tick N, flickers before, and releases it at N + 400', () => {
        let s = openOn(3);
        const [from, to] = s.run!.today!.outages;
        expect(to - from).toBe(secs(20));
        expect(s.run!.today!.outages).toHaveLength(4);
        s = run(s, from - 30 - s.tick);
        expect(outageAt(s, from - secs(5))).toBe('warn');
        expect(outageAt(s, from - secs(5) - 1)).toBeNull();
        stand(s, 0, 7, 2);
        // Day 3 cooks its timed dishes: the Diner's stoves are bare, and a steak goes straight on (7,1).
        expect(cellAt(s, 7, 1).holds).toEqual([]);
        give(s, 0, { kind: 'ing', itemId: 'steak', via: [], progress: 0 });
        s = stepKitchen(s, [ia(0, 7, 1)]);
        const pot = () => s.items[cellAt(s, 7, 1).holds[0]];
        expect(pot()).toMatchObject({ kind: 'ing', itemId: 'steak' });
        s = run(s, from - 1 - s.tick);
        const before = pot().progress;
        s = stepKitchen(s, []);
        expect(s.tick).toBe(from);
        expect(outageAt(s)).toBe('out');
        expect(pot().progress).toBe(before);
        s = run(s, to - 1 - s.tick);
        expect(pot().progress).toBe(before);
        s = stepKitchen(s, []);
        expect(s.tick).toBe(to);
        expect(pot().progress).toBe(before + 1);
    });
});

describe('day 7 — Rainy Day: puddles, half speed and the mop (§14)', () => {
    it('lands puddles on their seeded ticks by the aisles, and dries them after 40 s', () => {
        let s = openOn(7);
        const [t, c] = s.run!.today!.spills;
        expect(s.puddles).toEqual([]);
        expect(t - s.clock.start).toBe(Math.round(secs(25) / chefScale(1)));
        s = run(s, t - 1 - s.tick);
        expect(s.puddles).toEqual([]);
        s = stepKitchen(s, []);
        expect(s.puddles).toEqual([{ c, dry: t + secs(40), mop: 0 }]);
        expect(gridOf(s).kinds[c]).toBe('floor');
        s = structuredClone(s);
        s.run!.today!.spills = [];
        s = run(s, t + secs(40) - s.tick);
        expect(s.puddles).toEqual([]);
    });

    it('halves a chef\'s speed on the puddle\'s cell and not the next', () => {
        const s = openOn(7);
        s.puddles = [{ c: at(4, 4), dry: 99_999, mop: 0 }];
        stand(s, 0, 4, 4);
        const x = s.chefs[0].x;
        expect(stepKitchen(s, [mv(0, 3)]).chefs[0].x - x).toBe(Math.floor((R.chefSpeedStraight * 5) / 10));
        stand(s, 0, 6, 4);
        expect(stepKitchen(s, [mv(0, 3)]).chefs[0].x - (6 * U + U / 2)).toBe(R.chefSpeedStraight);
    });

    it('a chef with the mop cleans a puddle in 1 s of work', () => {
        let s = openOn(7, { upgrades: ['mop'], layout: edit([[4, 4, 'O']]) });
        s.puddles = [{ c: at(6, 3), dry: 99_999, mop: 0 }];
        stand(s, 0, 5, 3);
        s = stepKitchen(s, [ia(0, 4, 4)]);
        expect(s.items[s.chefs[0].held]?.kind).toBe('mop');
        expect(cellAt(s, 4, 4).count).toBe(0);
        s = stepKitchen(s, [press(0, { kind: 'wk', on: 1, c: at(6, 3) })]);
        expect(s.chefs[0].work).toBe(at(6, 3));
        s = run(s, secs(1) - 2);
        expect(s.puddles).toHaveLength(1);
        s = stepKitchen(s, []);
        expect(s.puddles).toEqual([]);
        expect(s.chefs[0].work).toBe(-1);
        // The mop goes home.
        s = stepKitchen(s, [ia(0, 4, 4)]);
        expect(s.chefs[0].held).toBe(-1);
        expect(cellAt(s, 4, 4).count).toBe(1);
    });
});

describe('day 6 — Lunch Rush (§14)', () => {
    const RUSH = DAYS[5].mods[0] as { groups: number; queuePatienceMult: number };
    it.each([
        [1, Math.round(RUSH.groups * chefScale(1))],
        [4, Math.round(RUSH.groups * chefScale(4))],
    ])('with %i chef(s), inserts %i groups inside the window and a quiet spell after', (chefs, groups) => {
        const roster = [...SOLO, { peer: 'b', species: 'Eevee' }, { peer: 'c', species: 'Eevee' }, { peer: 'd', species: 'Eevee' }]
            .slice(0, chefs);
        const s = openOn(6, { chefs: roster, keep: true });
        const rush = DAYS[5].mods[0] as { atSeconds: number; windowSeconds: number; quietSeconds: number };
        const from = s.clock.start + secs(rush.atSeconds);
        const window = secs(rush.windowSeconds);
        const rushed = s.schedule.filter(a => a.rush);
        expect(rushed).toHaveLength(groups);
        expect(rushed.every(a => a.tick >= from && a.tick < from + window)).toBe(true);
        const quiet = s.schedule.filter(a => !a.rush && a.tick >= from && a.tick < from + window + secs(rush.quietSeconds));
        expect(quiet).toEqual([]);
        expect(s.schedule.map(a => a.tick)).toEqual([...s.schedule.map(a => a.tick)].sort((a, b) => a - b));
    });

    it('gives a rush group the day\'s queue patience multiplier', () => {
        let s = openOn(6);
        s.schedule = [{ tick: s.tick + 1, size: 1, species: ['Bidoof'], order: ['apple_slices'], rush: true }];
        for (const t of gridOf(s).tables) s.cells[t].count = 1;
        s = stepKitchen(s, []);
        expect(s.customers[0]).toMatchObject({ phase: 'queue', rush: true, patienceMax: secs(R.patience.queue * RUSH.queuePatienceMult) });
    });
});

describe('day 8 — Short Supply (§14)', () => {
    it('rations one menu ingredient, named before the day, and restocks half at 2:00', () => {
        let s = openOn(8);
        const short = shortageItem(SEED, 8, MENU);
        expect(s.run!.today!.short).toBe(short);
        const crate = gridOf(s).stations.find(st => st.kind === 'crate' && st.crate === short)!;
        const cx = crate.c % W;
        const stock = Math.round(10 * chefScale(1));
        expect(cellAt(s, cx, 1).count).toBe(stock);
        stand(s, 0, cx, 2);
        for (let i = 0; i < stock; i++) {
            s = stepKitchen(s, [ia(0, cx, 1)]);
            expect(s.chefs[0].held).toBeGreaterThan(0);
            s.chefs[0].held = -1;
        }
        s = stepKitchen(s, [ia(0, cx, 1)]);
        expect(s.chefs[0].held).toBe(-1);
        expect(s.chefs[0].bonk).toBe(1);
        s = run(s, s.run!.today!.restockAt - s.tick);
        expect(cellAt(s, cx, 1).count).toBe(Math.round(stock * 0.5));
    });

    it('a sold-out order re-orders from what is left when a chef visits the table — no penalty', () => {
        const menu = ['apple_slices', 'sitrus_sizzle'];
        // A seed whose rationed ingredient is the apple.
        const seed = [...Array(50).keys()].find(n => shortageItem(n, 8, menu) === 'apple_red')!;
        let s = openOn(8, { seed, menu });
        const crate = gridOf(s).stations.findIndex(st => st.kind === 'crate' && st.crate === 'apple_red');
        s.cells[crate].count = 0;
        seat(s, 3, 7, 'apple_slices', 'ordered');
        stand(s, 0, 3, 6);
        s = stepKitchen(s, [ia(0, 3, 7)]);
        expect(s.orders[0].dish).toBe('sitrus_sizzle');
        expect(s.customers[0].members[0].dish).toBe('sitrus_sizzle');
        expect(s.score.lost).toBe(0);
        expect(s.chefs[0].bonk).toBe(0);
    });
});

describe('day 4 — The Critic (§14)', () => {
    it('always seats Chatot, once, mid-service', () => {
        const s = openOn(4, { keep: true });
        const critics = s.schedule.filter(a => a.critic);
        expect(critics).toHaveLength(1);
        expect(critics[0]).toMatchObject({ size: 1, species: ['Chatot'] });
        const span = s.clock.lastOrders - s.clock.start;
        expect(critics[0].tick).toBeGreaterThanOrEqual(s.clock.start + Math.floor(span / 3));
        expect(critics[0].tick).toBeLessThan(s.clock.start + Math.floor((2 * span) / 3));
    });

    it.each<[string, string[], number, number]>([
        ['bare', [], 0, 50],
        ['with the plate warmer', ['plate_warmer'], 0, 50],
        ['with the patience assist ×1.5', [], 1, 75],
    ])('fixed patience %s: upgrades never lengthen it, the assist does', (_what, upgrades, assist, seconds) => {
        let s = openOn(4, { upgrades, assists: { patience: assist, speed: 0, burn: 0 } });
        seat(s, 3, 7, 'oran_stew', 'waiting', { group: { critic: true } });
        stand(s, 0, 3, 6);
        s = stepKitchen(s, [ia(0, 3, 7)]);
        expect(s.customers[0].patienceMax).toBe(secs(seconds));
        expect(s.orders[0].mult).toBe(5);
    });

    it('pays ×5 served, and counts double lost', () => {
        let s = openOn(4);
        seat(s, 3, 7, 'apple_slices', 'ordered', { group: { critic: true } });
        s.orders[0].mult = 5;
        stand(s, 0, 3, 6);
        give(s, 0, plateOf(s, choppedApple));
        s = stepKitchen(s, [ia(0, 3, 7)]);
        expect(s.orders[0].pay).toBe(20 * 5);
        expect(s.score.tally.critic).toBe(1);

        let t = openOn(4);
        seat(t, 3, 7, 'apple_slices', 'ordered', { group: { critic: true, patience: 1 } });
        t = stepKitchen(t, []);
        expect(t.score.lost).toBe(2);
    });
});

describe('day 2 — Picky Eaters (§14)', () => {
    it('changes the order once, `after` ticks into waiting for food, and tops patience up by a third', () => {
        let s = openOn(2);
        seat(s, 3, 7, 'apple_slices', 'ordered', {
            member: { change: { dish: 'sitrus_sizzle', after: 100 } },
            group: { patience: 600, patienceMax: 1200 },
        });
        const old = s.orders[0].id;
        s = run(s, 99);
        expect(s.orders[0].dish).toBe('apple_slices');
        s = stepKitchen(s, []);
        expect(s.orders).toHaveLength(1);
        expect(s.orders[0]).toMatchObject({ dish: 'sitrus_sizzle', placed: s.tick, served: false });
        expect(s.orders[0].id).not.toBe(old);
        expect(s.customers[0].members[0]).not.toHaveProperty('change');
        expect(s.customers[0].patience).toBe(600 - 100 + 400);
    });

    it('decorates about 30% of the day\'s groups, never the critic', () => {
        const s = openOn(2, { keep: true, chefs: [...SOLO, { peer: 'b', species: 'Eevee' }] });
        const picky = s.schedule.filter(a => a.change);
        expect(picky.length).toBeGreaterThan(0);
        expect(picky.length).toBeLessThan(s.schedule.length);
        for (const a of picky) {
            expect(a.change!.dish).not.toBe(a.order[a.change!.m]);
            // Day 2 orders its own dishes, the steak and the hotcakes.
            expect(cookMenu(s)).toContain(a.change!.dish);
        }
    });
});

describe('day 5 — Big Appetites (§14)', () => {
    it('eats the first course, leaves its plate dirty, and waves again for the second', () => {
        let s = openOn(5);
        seat(s, 3, 7, 'apple_slices', 'eating', { member: { next: 'sitrus_sizzle' } });
        const table = gridOf(s).stationAt[at(3, 7)];
        s.cells[table].holds = [s.nextId];
        s.items[s.nextId] = { id: s.nextId, kind: 'plate', contents: [], progress: 0 };
        s.nextId++;
        s = run(s, 5);
        expect(s.customers[0]).toMatchObject({ phase: 'waiting', course: 2 });
        expect(s.customers[0].members[0].dish).toBe('sitrus_sizzle');
        expect(s.cells[table]).toMatchObject({ holds: [], count: 1 });
        stand(s, 0, 3, 6);
        s = stepKitchen(s, [ia(0, 3, 7)]);
        expect(s.orders.filter(o => !o.served).map(o => o.dish)).toEqual(['sitrus_sizzle']);
        give(s, 0, plateOf(s, { kind: 'mix', vessel: 'pan', contents: [], progress: 0 }));
        const mix = s.items[s.chefs[0].held].contents![0];
        const sitrus = s.nextId++;
        s.items[sitrus] = { id: sitrus, kind: 'ing', itemId: 'sitrus_berry', via: ['chop'], progress: 0 };
        s.items[mix].contents = [sitrus];
        s = stepKitchen(s, [ia(0, 3, 7)]);
        expect(s.score.tally.courses).toBe(1);
        expect(s.customers[0].phase).toBe('eating');
    });
});

describe('day 9 — Off the Menu (§14)', () => {
    it('asks for a dish the café can cook but did not list, for ×2 — and falls back to the menu after 15 s', () => {
        const menu = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];
        expect(offMenuCandidates('diner', [], menu, ['dream_juice', 'apple_slices'])).toEqual(['dream_juice']);
        const dishes = ['apple_slices', 'oran_stew', 'sitrus_sizzle', 'dream_juice'];
        // A fifth of the groups ask, each by its own seeded draw, so a solo
        // day's dozen or so may hold none (this suite's seed, since the day
        // lost 30 s): over five runs some ask and most do not.
        const runs = [0, 1, 2, 3, 4].map(n => openOn(9, { keep: true, dishes, seed: SEED + n }));
        const arrivals = runs.flatMap(day => day.schedule);
        const asked = arrivals.filter(a => a.request === 'dream_juice').length;
        expect(asked).toBeGreaterThan(0);
        expect(asked).toBeLessThan(arrivals.length / 2);
        let s = runs[0];
        expect(s.run!.today!.request).toBe('dream_juice');
        // Its crates came with it.
        expect(gridOf(s).stations.some(st => st.crate === 'nectar')).toBe(true);

        s = structuredClone(s);
        s.schedule = [];
        seat(s, 3, 7, 'dream_juice', 'waiting', { member: { fallback: 'apple_slices' } });
        stand(s, 0, 3, 6);
        s = stepKitchen(s, [ia(0, 3, 7)]);
        expect(s.orders[0]).toMatchObject({ dish: 'dream_juice', mult: 2 });
        s = run(s, secs(15) - 1);
        expect(s.orders[0].dish).toBe('dream_juice');
        s = stepKitchen(s, []);
        expect(s.orders[0].dish).toBe('apple_slices');
        expect(s.orders[0]).not.toHaveProperty('mult');
        expect(s.score.lost).toBe(0);
    });
});

describe('the upgrades that answer the days (§15.1)', () => {
    it('plate warmer: the done window ×1.5 — a pot warns at N + 180 and burns at N + 300', () => {
        let s = openOn(5, { upgrades: ['plate_warmer'] });
        stand(s, 0, 7, 2);
        give(s, 0, { kind: 'ing', itemId: 'oran_berry', via: [], progress: 0 });
        s = stepKitchen(s, [ia(0, 7, 1)]);
        const pot = () => s.items[cellAt(s, 7, 1).holds[0]];
        const N = secs(R.boilSeconds);
        s = run(s, N - 1 + 179);
        expect(vesselStage(s, pot())).toBe('done');
        s = stepKitchen(s, []);
        expect(vesselStage(s, pot())).toBe('warning');
        s = run(s, 119);
        expect(pot().burnt).toBe(false);
        s = stepKitchen(s, []);
        expect(pot().burnt).toBe(true);
    });

    it('bigger sink: 28 ticks a plate instead of 40', () => {
        let s = openOn(1, { upgrades: ['big_sink'] });
        stand(s, 0, 21, 2);
        give(s, 0, { kind: 'dirty', count: 2, progress: 0 });
        s = stepKitchen(s, [ia(0, 22, 1), press(0, { kind: 'wk', on: 1, c: at(22, 1) })]);
        s = run(s, 27);
        expect(cellAt(s, 22, 1).count).toBe(1);
    });

    it('call bell: the next scheduled group walks in now, then 20 s of cooldown', () => {
        let s = openOn(1, { upgrades: ['call_bell'], layout: edit([[4, 4, 'Q']]), keep: true });
        const next = s.schedule[s.nextArrival];
        expect(next.tick).toBeGreaterThan(s.tick + 1);
        stand(s, 0, 4, 3);
        s = stepKitchen(s, [ia(0, 4, 4)]);
        expect(s.customers).toHaveLength(1);
        expect(s.customers[0].members.map(m => m.species)).toEqual(next.species);
        s = stepKitchen(s, [ia(0, 4, 4)]);
        expect(s.chefs[0].bonk).toBe(1);
        expect(cellAt(s, 4, 4).progress).toBe(secs(20) - 2);
    });

    it('serving hatch: a finished dish serves the oldest open order for it after 3 s', () => {
        let s = openOn(5, { upgrades: ['serving_hatch'], layout: edit([[14, 7, 'W']]) });
        seat(s, 3, 7, 'apple_slices', 'ordered');
        seat(s, 7, 7, 'apple_slices', 'ordered');
        stand(s, 0, 14, 6);
        give(s, 0, plateOf(s, choppedApple));
        s = stepKitchen(s, [ia(0, 14, 7)]);
        expect(cellAt(s, 14, 7).holds).toHaveLength(1);
        // The tick it lands is the first of the Wingull's three seconds.
        s = run(s, secs(3) - 2);
        expect(s.orders.every(o => !o.served)).toBe(true);
        s = stepKitchen(s, []);
        expect(s.orders[0].served).toBe(true);
        expect(s.orders[1].served).toBe(false);
        expect(s.customers[0].phase).toBe('eating');
        expect(cellAt(s, 14, 7).holds).toEqual([]);
    });

    it('serving hatch: refuses a cooked dish lifted off the stove — it goes on a plate first (#6134)', () => {
        let s = openOn(5, { upgrades: ['serving_hatch'], layout: edit([[14, 7, 'W']]) });
        stand(s, 0, 14, 6);
        const steak = s.nextId++;
        s.items[steak] = { id: steak, kind: 'ing', itemId: 'steak', via: [], progress: 0 };
        const mix = give(s, 0, { kind: 'mix', vessel: 'pan', contents: [steak], progress: 0, done: 1 });
        s = stepKitchen(s, [ia(0, 14, 7)]);
        expect(s.chefs[0].bonk).toBe(1);
        expect(s.chefs[0].held).toBe(mix);
        expect(cellAt(s, 14, 7).holds).toEqual([]);
    });
});

describe('the radio (§16.1)', () => {
    it('an ia on the radio cycles the playlist — 0 is today\'s track — with a 1 s cooldown', () => {
        let s = planning(2);
        stand(s, 0, 21, 10);
        s = stepKitchen(s, [ia(0, 22, 10)]);
        expect(s.radio!.at).toBe(1);
        s = stepKitchen(s, [ia(0, 22, 10)]);
        expect(s.radio!.at).toBe(1);
        expect(s.chefs[0].bonk).toBe(1);
        s = run(s, secs(1) - 2);
        s = stepKitchen(s, [ia(0, 22, 10)]);
        expect(s.radio!.at).toBe(2);
        for (const want of [3, 0]) {
            s = run(s, secs(1));
            s = stepKitchen(s, [ia(0, 22, 10)]);
            expect(s.radio!.at).toBe(want);
        }
    });

    it('a one-day service has no radio state: the dial bonks', () => {
        let s = initKitchen({ seed: 1, blueprintId: 'diner', menu: MENU, chefs: SOLO, countdownSeconds: 0 });
        expect(s.radio).toBeUndefined();
        stand(s, 0, 21, 10);
        s = stepKitchen(s, [ia(0, 22, 10)]);
        expect(s.chefs[0].bonk).toBe(1);
    });
});

/** The Diner with each `[x, y, char]` written in. */
function edit(cells: [number, number, string][]): KitchenLayout {
    const layout = layoutOf(DINER);
    for (const [x, y, ch] of cells) {
        const row = layout.rows[y];
        layout.rows[y] = row.slice(0, x) + ch + row.slice(x + 1);
    }
    return layout;
}
