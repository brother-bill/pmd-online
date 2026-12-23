import { BALANCE } from '../../../../shared/config/balance.config';
import { gridOf, initKitchen, stepKitchen } from '../../lib/kitchen/kitchen-machine';
import type { KitchenItem, KitchenSetup, KitchenState } from '../../lib/kitchen/kitchen-machine';
import { getBlueprint } from '../../config/restaurant/blueprints';
import { layoutOf } from '../../lib/kitchen/kitchen-layout';
import { runIdOf } from '../../lib/kitchen/kitchen-run';
import type { RestaurantCheckpoint } from '../../lib/kitchen/kitchen-run';
import { KitchenBot } from '../../lib/kitchen/kitchen-bot';
import { resolveCustomerLine } from '../../scenes/customers/customer-cues';
import { AnnouncerQueue } from './announcer-queue';
import { kitchenAnnouncements } from './kitchen-announcements';
import type { AnnouncerLine } from './kitchen-announcements';
import { ingredientName } from '../../../../shared/config/cafe/recipes.config';
import { enText, esInstant } from '../../../../../testing/en-pack';

/**
 * The screen reader hears every order and every burn (doc 45 R8's done-when):
 * a real Diner service is stepped tick by tick, every state diffed like the
 * announcer diffs the HUD feed, and the lines checked against what happened.
 */

const R = BALANCE.restaurant;
const W = 24;
const U = R.cellUnits;
const at = (x: number, y: number) => y * W + x;

function en(key: string, params?: Record<string, string>): string {
    return enText(key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => params?.[name] ?? `{{${name}}}`);
}

const MENU = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];
const SOLO = [{ peer: 'aaa', species: 'Pikachu' }];

function setup(overrides: Partial<KitchenSetup> = {}): KitchenSetup {
    return {
        seed: 20260923,
        blueprintId: 'diner',
        menu: MENU,
        chefs: SOLO,
        countdownSeconds: 3,
        serviceSeconds: 90,
        ...overrides,
    };
}

/** A run on the eve of `day`, opened from its checkpoint and past its countdown (the modifiers spec's path). */
function openOn(day: number, keep = false): KitchenState {
    const cp: RestaurantCheckpoint = {
        v: 1,
        runId: runIdOf(20260923),
        day,
        savedAt: 0,
        remix: false,
        blueprintId: 'diner',
        palette: { tileset: 't', variant: 'v' },
        layout: layoutOf(getBlueprint('diner')!),
        menu: MENU,
        upgrades: [],
        till: 0,
        radio: { playlist: ['a', 'b', 'c'], at: 0 },
        assists: { patience: 0, speed: 0, burn: 0 },
        rng: 20260923,
        ledger: Array.from({ length: day - 1 }, (_, i) => ({
            day: i + 1, takings: 0, served: 0, lost: 0, limit: 4, stars: 1, mods: [],
        })),
        cooks: [],
    };
    const planning = initKitchen({
        seed: 0,
        blueprintId: 'diner',
        menu: MENU,
        chefs: SOLO,
        species: ['Fomantis', 'Wingull', 'Wurmple'],
        run: { dishes: [...MENU, 'dream_juice'] },
        resume: cp,
    });
    let s = stepKitchen(planning, [{ h: { kind: 'open', roster: [...SOLO] } }]);
    while (s.phase === 'countdown') s = stepKitchen(s, []);
    if (!keep) {
        s = structuredClone(s);
        s.schedule = [];
    }
    return s;
}

/** Step `ticks` ticks (with the scripted crew cooking, if given), collecting every line the announcer would queue. */
function listen(
    start: KitchenState,
    ticks: number,
    bot?: KitchenBot,
): { lines: AnnouncerLine[]; state: KitchenState; placed: Set<number>; served: Set<number> } {
    const lines: AnnouncerLine[] = [...kitchenAnnouncements(undefined, start)];
    // Orders leave the state with their group, so the run's orders are tallied as they appear.
    const placed = new Set<number>();
    const served = new Set<number>();
    let s = start;
    for (let i = 0; i < ticks && s.phase !== 'ended'; i++) {
        const next = stepKitchen(s, bot ? bot.plan(s) : []);
        lines.push(...kitchenAnnouncements(s, next));
        for (const order of next.orders) {
            placed.add(order.id);
            if (order.served) served.add(order.id);
        }
        s = next;
    }
    return { lines, state: s, placed, served };
}

const keys = (lines: AnnouncerLine[]) => lines.map(line => line.key.replace('story.restaurant.', ''));

describe('kitchenAnnouncements', () => {
    it('hears every order placed in a whole service, and the clock', () => {
        const { lines, state, placed, served } = listen(initKitchen(setup()), 10_000, new KitchenBot());
        expect(state.phase).toBe('ended');
        expect(placed.size).toBeGreaterThan(0);
        expect(served.size).toBeGreaterThan(0);
        const count = (key: string) => lines.filter(line => line.key === `story.restaurant.customer.line.${key}`).length;
        expect(count('order')).toBe(placed.size);
        expect(count('served')).toBe(served.size);
        expect(keys(lines)).toContain('a11y.open');
        expect(keys(lines)).toContain('hud.oneMinute');
        expect(keys(lines)).toContain('hud.lastOrders');
        expect(keys(lines)[lines.length - 1]).toBe('a11y.closed');
        // …and every line resolves to an English sentence with no hole in it.
        for (const line of lines) expect(resolveCustomerLine(line, en)).not.toMatch(/\{\{/);
    });

    it('says the doors closed on a room still serving, once, and then the day closing (owner playtest 2026-11-15)', () => {
        const start = initKitchen(setup({ countdownSeconds: 0, serviceSeconds: 60 }));
        start.schedule = [{ tick: start.clock.lastOrders - 1, size: 1, species: ['Bidoof'], order: ['apple_slices'] }];
        const { lines, state } = listen(start, 10_000);
        expect(state.phase).toBe('ended');
        expect(state.tick).toBeGreaterThan(state.clock.end);
        const heard = keys(lines);
        expect(heard.filter(key => key === 'hud.closing')).toHaveLength(1);
        expect(heard.indexOf('hud.closing')).toBeGreaterThan(heard.indexOf('hud.lastOrders'));
        expect(heard.indexOf('hud.closing')).toBeLessThan(heard.indexOf('a11y.closed'));
        expect(resolveCustomerLine({ key: 'story.restaurant.hud.closing', params: {} }, en)).toBe(
            'Doors closed! Serve the last tables.',
        );
    });

    it('an empty room at the clock\'s end closes with no closing line', () => {
        const start = initKitchen(setup({ countdownSeconds: 0, serviceSeconds: 60 }));
        start.schedule = [];
        const { lines, state } = listen(start, 10_000);
        expect(state.tick).toBe(state.clock.end);
        expect(keys(lines)).not.toContain('hud.closing');
        expect(keys(lines)[lines.length - 1]).toBe('a11y.closed');
    });

    it('hears a pot ready on stove 1, then about to burn and burning — both urgent', () => {
        const s = initKitchen(setup({ countdownSeconds: 0 }));
        s.schedule = [];
        s.chefs[0].x = 7 * U + U / 2;
        s.chefs[0].y = 2 * U + U / 2;
        const id = s.nextId++;
        s.items[id] = { id, kind: 'ing', itemId: 'oran_berry', via: [], progress: 0 } as KitchenItem;
        s.chefs[0].held = id;
        const pressed = stepKitchen(s, [{ c: 0, q: 1, i: { kind: 'ia', c: at(7, 1) } }]);
        const { lines } = listen(pressed, 700);
        const stove = lines.filter(line => line.key.startsWith('story.restaurant.a11y.') && line.params['stove']);
        expect(stove.map(line => [resolveCustomerLine(line, en), !!line.urgent])).toEqual([
            ['The pot on stove 1 is ready.', false],
            ['The pot on stove 1 is about to burn!', true],
            ['Stove 1 is burning!', true],
        ]);
    });

    it('hears a steak cross its bands on stove 2 — rare, medium, well done — in place of "ready"', () => {
        const s = initKitchen(setup({ countdownSeconds: 0, menu: ['steak'] }));
        s.schedule = [];
        s.chefs[0].x = 8 * U + U / 2;
        s.chefs[0].y = 2 * U + U / 2;
        const id = s.nextId++;
        s.items[id] = { id, kind: 'ing', itemId: 'steak', via: [], progress: 0 } as KitchenItem;
        s.chefs[0].held = id;
        const pressed = stepKitchen(s, [{ c: 0, q: 1, i: { kind: 'ia', c: at(8, 1) } }]);
        const { lines } = listen(pressed, R.doneness['steak'].burnSeconds * R.tickHz + 10);
        const stove = lines.filter(line => line.key.startsWith('story.restaurant.a11y.') && line.params['stove']);
        expect(stove.map(line => [resolveCustomerLine(line, en), !!line.urgent])).toEqual([
            ['Stove 2: the Steak is now Rare.', false],
            ['Stove 2: the Steak is now Medium.', false],
            ['Stove 2: the Steak is now Well done.', false],
            // Straight on the stove (#4264 item 3): no pan to name, so the food.
            ['The food on stove 2 is about to burn!', true],
            ['Stove 2 is burning!', true],
        ]);
    });

    it('hears every steak order with its doneness on day 1, and says when a serve missed it', () => {
        const day1 = initKitchen({ ...setup({ countdownSeconds: 1, serviceSeconds: undefined }), run: {} });
        const { lines, placed } = listen(day1, 6_000, new KitchenBot());
        const orders = lines.filter(line => line.key.startsWith('story.restaurant.customer.line.order'));
        expect(orders.length).toBe(placed.size);
        expect(orders.every(line => line.key === 'story.restaurant.customer.line.orderDone')).toBe(true);
        expect(resolveCustomerLine(orders[0], en)).toMatch(/^Table \d+ orders Steak, (Rare|Medium|Well done)\.$/);
        for (const line of lines) expect(resolveCustomerLine(line, en)).not.toMatch(/\{\{/);
        // A plate a band off: the served line says what they asked for.
        const s = initKitchen(setup({ countdownSeconds: 0, menu: ['steak'] }));
        const before = structuredClone(s);
        before.orders = [{ id: 90, group: 91, table: gridOf(s).tables[0], dish: 'steak', placed: 0, served: false, pay: 0, tip: 0, done: 2 }];
        const after = structuredClone(before);
        Object.assign(after.orders[0], { served: true, pay: 20, tip: 3, miss: 1 });
        const served = kitchenAnnouncements(before, after).find(line => line.key.includes('served'))!;
        expect(resolveCustomerLine(served, en)).toBe('Table 1 is served Steak, but not Well done as they asked, and pays 23 Poké.');
    });

    it("reads a run's rule as its countdown starts", () => {
        const s = initKitchen(setup({ run: {} }));
        const lines = kitchenAnnouncements(undefined, s);
        expect(lines).toHaveLength(1);
        expect(resolveCustomerLine(lines[0], en)).toMatch(/^Day 1: /);
    });

    it('says the new sign to every chef when the host hangs one in planning (R18)', () => {
        const planning = stepKitchen(openOn(2), []);
        const eve = structuredClone(planning);
        eve.phase = 'planning';
        const named = stepKitchen(eve, [{ h: { kind: 'sign', name: 'Marill’s Diner' } }]);
        const said = kitchenAnnouncements(eve, named).filter(line => line.key === 'story.restaurant.sign.hung');
        expect(said.map(line => resolveCustomerLine(line, en))).toEqual(['The sign now reads Marill’s Diner.']);
        // Taken down again: Spinda's own name, translated when it is spoken.
        const plain = stepKitchen(named, [{ h: { kind: 'sign', name: '' } }]);
        const back = kitchenAnnouncements(named, plain).filter(line => line.key === 'story.restaurant.sign.hung');
        expect(back.map(line => resolveCustomerLine(line, en))).toEqual(['The sign now reads Spinda\'s Café.']);
        expect(kitchenAnnouncements(plain, stepKitchen(plain, []))).toEqual([]);
    });

    it('a one-day service has no rule to read, and an unchanged state says nothing', () => {
        const s = initKitchen(setup());
        expect(kitchenAnnouncements(undefined, s)).toEqual([]);
        expect(kitchenAnnouncements(s, s)).toEqual([]);
    });

    it('hears a power cut coming, on, and over — twice on day 3', () => {
        const { lines } = listen(openOn(3), 10_000);
        const cut = keys(lines).filter(key => key.startsWith('a11y.outage'));
        expect(cut).toEqual(['a11y.outageWarn', 'a11y.outage', 'a11y.outageOver', 'a11y.outageWarn', 'a11y.outage', 'a11y.outageOver']);
        expect(lines.find(line => line.key.endsWith('.outage'))?.urgent).toBe(true);
    });

    it('hears the critic walk in on day 4', () => {
        const { lines } = listen(openOn(4, true), 10_000);
        expect(keys(lines).filter(key => key === 'a11y.critic')).toHaveLength(1);
    });

    it('hears a crate sell out and the restock on day 8', () => {
        const s = openOn(8);
        const crate = gridOf(s).stations.findIndex((station, i) => station.kind === 'crate' && s.cells[i].count > 0);
        expect(crate).toBeGreaterThanOrEqual(0);
        const empty = structuredClone(s);
        empty.cells[crate].count = 0;
        const soldOut = kitchenAnnouncements(s, empty);
        expect(keys(soldOut)).toContain('a11y.soldOut');
        expect(resolveCustomerLine(soldOut.find(line => line.key.endsWith('soldOut'))!, en)).toMatch(/ is sold out\.$/);
        const line = soldOut.find(({ key }) => key.endsWith('soldOut'))!;
        const item = gridOf(s).stations[crate].crate;
        expect(line.params).toEqual({ item: { ingredient: item } });
        expect(resolveCustomerLine(line, en)).toBe(`${ingredientName(item)} is sold out.`);
        const said = (ingredient: string) => resolveCustomerLine({ ...line, params: { item: { ingredient } } }, esInstant);
        expect(said('oran_berry')).toBe('Se ha agotado: Baya Aranja.');
        expect(said('steak')).toBe('Se ha agotado: Filete.');
        const refilled = structuredClone(empty);
        refilled.cells[crate].count = 5;
        expect(keys(kitchenAnnouncements(empty, refilled))).toContain('a11y.restock');
    });
});

describe('AnnouncerQueue', () => {
    const line = (key: string, urgent = false): AnnouncerLine => ({ key, params: {}, urgent: urgent || undefined });

    it('speaks at most one line a second', () => {
        const queue = new AnnouncerQueue();
        queue.push(line('a'));
        queue.push(line('b'));
        expect(queue.take(0)?.key).toBe('a');
        expect(queue.take(500)).toBeNull();
        expect(queue.take(1000)?.key).toBe('b');
        expect(queue.take(5000)).toBeNull();
    });

    it('lets an urgent line jump the queue', () => {
        const queue = new AnnouncerQueue();
        queue.push(line('a'));
        queue.push(line('b'));
        queue.push(line('burn', true));
        expect(queue.take(0)?.key).toBe('burn');
        expect(queue.take(1000)?.key).toBe('a');
    });

    it('drops the oldest polite line when it falls behind, never an urgent one', () => {
        const queue = new AnnouncerQueue(1000, 2);
        for (const key of ['a', 'b', 'c']) queue.push(line(key));
        queue.push(line('x', true));
        queue.push(line('y', true));
        expect([0, 1000, 2000, 3000].map(t => queue.take(t)?.key)).toEqual(['x', 'y', 'b', 'c']);
    });
});
