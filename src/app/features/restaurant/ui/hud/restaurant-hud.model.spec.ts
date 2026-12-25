import { describe, expect, it } from 'vitest';
import { getDish } from '../../../../shared/config/cafe/recipes.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import { initKitchen } from '../../lib/kitchen/kitchen-machine';
import type { KitchenItem, KitchenState } from '../../lib/kitchen/kitchen-machine';
import { DONENESS_LOOKS } from '../../config/restaurant/doneness-look';
import { dishChain, hudChefs, hudTickets, hudUpgrades, hudWatching, railPlan, RAIL_GAP, RAIL_SIZES, ticketChain } from './restaurant-hud.model';
import type { HudTicket, RestaurantHudFeed } from './restaurant-hud.model';

/** The watching banner (doc 45 §3.6): who is only watching, and until when. */

const chefs = [
    { peer: 'aaa', species: '0001' },
    { peer: 'bbb', species: '0004' },
];

function feed(state: KitchenState, self: number, watching?: RestaurantHudFeed['watching']): RestaurantHudFeed {
    return { state, self, tables: [], names: {}, host: 0, watching };
}

const oneDay = () => initKitchen({ seed: 1, blueprintId: 'diner', menu: ['apple_slices'], chefs });
const run = () => initKitchen({ seed: 1, blueprintId: 'diner', menu: ['apple_slices'], chefs, run: {} });

describe('hudWatching', () => {
    it('says nothing for a chef who is cooking', () => {
        expect(hudWatching(feed(run(), 0))).toBeNull();
    });

    it('tells a spectator of a live run that the next Open the doors seats them', () => {
        expect(hudWatching(feed(run(), -1, 'spectator'))).toEqual({ key: 'story.restaurant.hud.watching.spectatorNext' });
    });

    it('tells a parked chef of a live run they are back when the doors next open', () => {
        expect(hudWatching(feed(run(), 1, 'parked'))).toEqual({ key: 'story.restaurant.hud.watching.parkedNext' });
    });

    it('promises no next day where there is none: a one-day service, or a run on its last day', () => {
        expect(hudWatching(feed(oneDay(), -1, 'spectator'))).toEqual({ key: 'story.restaurant.hud.watching.spectator' });
        const last = run();
        last.run!.day = 10;
        expect(hudWatching(feed(last, 1, 'parked'))).toEqual({ key: 'story.restaurant.hud.watching.parked' });
    });

    it('a spectator has no chip marked "you" — nobody in the roster is them', () => {
        expect(hudChefs(feed(run(), -1, 'spectator')).some(chip => chip.self)).toBe(false);
    });
});

describe('hudUpgrades', () => {
    it('keeps Running Shoes visible without duplicating a one-stack upgrade', () => {
        const s = run();
        s.appliances = ['running_shoes', 'running_shoes', 'second_stove'];
        expect(hudUpgrades(s)).toEqual([{ key: 'story.restaurant.upgrade.running_shoes.name' }]);
    });
});

/**
 * The order card's step chain (R23): "not sure how to chop something … there
 * was no pan that worked". Every ticket shows where its dish goes, and boxes
 * the next station — the one after the furthest the kitchen has reached.
 */
describe('ticket chains', () => {
    const R = BALANCE.restaurant;
    const kitchen = () => {
        const s = initKitchen({ seed: 1, blueprintId: 'diner', menu: ['apple_slices', 'sitrus_sizzle', 'oran_stew', 'dream_juice'], chefs });
        s.phase = 'service';
        return s;
    };
    const add = (s: KitchenState, item: Omit<KitchenItem, 'id' | 'progress'> & { progress?: number }): number => {
        const id = s.nextId++;
        s.items[id] = { progress: 0, ...item, id } as KitchenItem;
        return id;
    };
    const marks = (s: KitchenState, dish: string) =>
        ticketChain(s, getDish(dish)!).map(step => `${step.stage}:${step.state}`).join(' ');

    it('is derived from the recipe: crate → board → vessel → plate → table', () => {
        expect(dishChain(getDish('sitrus_sizzle')!)).toEqual(['crate', 'board', 'pan', 'plate', 'table']);
        expect(dishChain(getDish('apple_slices')!)).toEqual(['crate', 'board', 'plate', 'table']);
        expect(dishChain(getDish('oran_stew')!)).toEqual(['crate', 'board', 'pot', 'plate', 'table']);
        // A bottle never touches a plate.
        expect(dishChain(getDish('dream_juice')!)).toEqual(['crate', 'press', 'table']);
    });

    it('walks a Sitrus Sizzle: the berry, the board, the pan (still next while it fries), the plate, the table', () => {
        const s = kitchen();
        expect(marks(s, 'sitrus_sizzle')).toBe('crate:next board:todo pan:todo plate:todo table:todo');
        const berry = add(s, { kind: 'ing', itemId: 'sitrus_berry', via: [] });
        expect(marks(s, 'sitrus_sizzle')).toBe('crate:done board:next pan:todo plate:todo table:todo');
        s.items[berry].via = ['chop'];
        expect(marks(s, 'sitrus_sizzle')).toBe('crate:done board:done pan:next plate:todo table:todo');
        // In the POT it is going nowhere: the pan is still next.
        const pan = Object.values(s.items).find(item => item.kind === 'pan')!;
        const pot = Object.values(s.items).find(item => item.kind === 'pot')!;
        pot.contents = [berry];
        pot.progress = R.boilSeconds * R.tickHz;
        expect(marks(s, 'sitrus_sizzle')).toBe('crate:done board:done pan:next plate:todo table:todo');
        pot.contents = [];
        pot.progress = 0;
        pan.contents = [berry];
        pan.progress = 1;
        expect(marks(s, 'sitrus_sizzle')).toBe('crate:done board:done pan:next plate:todo table:todo');
        pan.progress = R.frySeconds * R.tickHz;
        expect(marks(s, 'sitrus_sizzle')).toBe('crate:done board:done pan:done plate:next table:todo');
        pan.contents = [];
        const mix = add(s, { kind: 'mix', vessel: 'pan', contents: [berry] });
        add(s, { kind: 'plate', contents: [mix] });
        expect(marks(s, 'sitrus_sizzle')).toBe('crate:done board:done pan:done plate:done table:next');
    });

    it('counts: a stew needs both Oran Berries out of the crates before the crate step is done', () => {
        const s = kitchen();
        add(s, { kind: 'ing', itemId: 'oran_berry', via: [] });
        add(s, { kind: 'ing', itemId: 'apple_red', via: ['chop'] });
        expect(marks(s, 'oran_stew')).toBe('crate:next board:todo pot:todo plate:todo table:todo');
        add(s, { kind: 'ing', itemId: 'oran_berry', via: [] });
        expect(marks(s, 'oran_stew')).toBe('crate:done board:done pot:next plate:todo table:todo');
    });

    it('puts the chain, the grouped ingredients and the next station on each ticket', () => {
        const s = kitchen();
        s.customers = [{ id: 1, table: 5, phase: 'waiting', patience: 100, patienceMax: 100 } as KitchenState['customers'][number]];
        s.orders = [{ id: 1, group: 1, table: 5, dish: 'oran_stew', placed: 0, served: false, pay: 0, tip: 0 }];
        const [ticket] = hudTickets(s, [5]);
        // Two Oran Berries are one "2×" step; the apple is chopped.
        expect(ticket.steps.map(step => [step.label.key, step.done])).toEqual([
            ['story.restaurant.hud.step.raw', false],
            ['story.restaurant.hud.step.chopped', false],
        ]);
        expect(ticket.steps.map(step => step.label.params?.['item'])).toEqual([
            { ingredient: 'oran_berry', count: 2 },
            { ingredient: 'apple_red' },
        ]);
        expect(ticket.chain.map(step => step.label.key)).toEqual([
            'story.restaurant.station.crateOf',
            ...['board', 'pot', 'plate', 'table'].map(tag => `story.restaurant.station.tag.${tag}`),
        ]);
        // The crate step says what to fetch, not just "Crate" (owner playtest 2026-11-13).
        expect(ticket.next).toEqual({ key: 'story.restaurant.station.crateOf', params: { item: { ingredient: 'oran_berry' } } });
        expect(ticket.done).toBeUndefined();
    });

    it('a steak\'s ticket says the doneness asked for: its word, and an icon whose shape is the band', () => {
        const s = kitchen();
        s.customers = [{ id: 1, table: 5, phase: 'waiting', patience: 100, patienceMax: 100 } as KitchenState['customers'][number]];
        s.orders = [0, 1, 2].map(done => ({ id: done + 1, group: 1, table: 5, dish: 'steak', placed: 0, served: false, pay: 0, tip: 0, done }));
        const tickets = hudTickets(s, [5]);
        expect(tickets.map(t => t.done?.word.key)).toEqual(
            ['rare', 'medium', 'well'].map(band => `story.restaurant.doneness.${band}`),
        );
        expect(tickets.map(t => t.done?.band)).toEqual([0, 1, 2]);
        // Three bands, three shapes — never colour alone — and the pan's own colours.
        expect(new Set(tickets.map(t => t.done?.icon)).size).toBe(3);
        expect(tickets.map(t => t.done?.colour)).toEqual(
            DONENESS_LOOKS['steak'].bands.map(c => `#${c.toString(16).padStart(6, '0')}`),
        );
        // No knife: crate, stove, plate, table. It cooks straight on a stove
        // (#4264 item 3), so the ticket says "Stove", not "Pan".
        expect(tickets[0].chain.map(step => step.stage)).toEqual(['crate', 'stove', 'plate', 'table']);
        expect(tickets[0].steps.map(step => step.label.params?.['item'])).toEqual([{ ingredient: 'steak' }]);
        expect(tickets[0].next).toEqual({ key: 'story.restaurant.station.crateOf', params: { item: { ingredient: 'steak' } } });
    });

    it('the crate step names the next ingredient still in its crate, then plain "Crate" once all are out', () => {
        const s = kitchen();
        const crate = (dish: string) => ticketChain(s, getDish(dish)!)[0].label;
        // Oran Stew: two Oran Berries and a chopped apple. One berry out leaves the second.
        add(s, { kind: 'ing', itemId: 'oran_berry', via: [] });
        expect(crate('oran_stew')).toEqual({ key: 'story.restaurant.station.crateOf', params: { item: { ingredient: 'oran_berry' } } });
        add(s, { kind: 'ing', itemId: 'oran_berry', via: [] });
        expect(crate('oran_stew')).toEqual({ key: 'story.restaurant.station.crateOf', params: { item: { ingredient: 'apple_red' } } });
        add(s, { kind: 'ing', itemId: 'apple_red', via: ['chop'] });
        expect(crate('oran_stew')).toEqual({ key: 'story.restaurant.station.tag.crate' });
    });
});

describe('railPlan: every open order is on the rail', () => {
    const orders = (n: number, critic?: number) =>
        Array.from({ length: n }, (_, i) => ({ id: i + 1, critic: i + 1 === critic }) as HudTicket);
    const whole = (n: number, critic?: number, folded = false) => [...railPlan(orders(n, critic), RAIL_SIZES, folded).whole];

    it('all whole while they fit, then the oldest, with one line each for the rest', () => {
        expect([0, 1, 2, 3, 4, 5, 6, 7].map(n => whole(n))).toEqual([[], [1], [1, 2], [1], [1], [1], [], []]);
        for (let n = 0; n <= 7; n++) expect(railPlan(orders(n), RAIL_SIZES).shown, `${n} orders`).toBe(n);
    });

    it('what it draws fits the rail, at every size of rail and slip', () => {
        for (const sizes of [RAIL_SIZES, { rail: 320, whole: 346, short: 102 }, { rail: 772, whole: 640, short: 190 }]) {
            for (let n = 1; n <= 12; n++) {
                const plan = railPlan(orders(n), sizes);
                const lines = plan.shown - plan.whole.size;
                const more = plan.shown < n ? 44 : 0;
                expect(plan.whole.size * sizes.whole + lines * sizes.short + more - RAIL_GAP, `${n} orders on ${sizes.rail}`).toBeLessThanOrEqual(sizes.rail);
            }
        }
    });

    it('past the last line that fits, a count of the rest', () => {
        expect(railPlan(orders(12), RAIL_SIZES)).toEqual({ whole: new Set(), shown: 7 });
        expect(railPlan(orders(3), { rail: 90, whole: 346, short: 102 }).shown, 'never nothing').toBe(1);
    });

    it('the critic’s is whole before an older one', () => {
        expect(whole(4, 3)).toEqual([3]);
        expect(whole(2, 2)).toEqual([2, 1]);
    });

    it('folded, every order is one line', () => {
        expect(whole(2, undefined, true)).toEqual([]);
        expect(railPlan(orders(2), RAIL_SIZES, true).shown).toBe(2);
    });
});
