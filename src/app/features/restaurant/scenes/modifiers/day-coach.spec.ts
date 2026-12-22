import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DAY_MODIFIER_KINDS } from '../../config/restaurant/days.config';
import type { DayModifierKind } from '../../config/restaurant/days.config';
import { initKitchen } from '../../lib/kitchen/kitchen-machine';
import type { CustomerState, KitchenState } from '../../lib/kitchen/kitchen-machine';
import { enInstant, esInstant } from '../../../../../testing/en-pack';
import { DayCoach, dayCoachKey, kindLive, newKinds, newTimedDishes } from './day-coach';

const R = BALANCE.restaurant;
const SOLO = [{ peer: 'aaa', species: 'Pikachu' }];
const MENU = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];

/** A run's service on `day`, with the ledger of a plain run's earlier days. */
function serviceOn(day: number): KitchenState {
    const s = initKitchen({ seed: 7, blueprintId: 'diner', menu: MENU, chefs: SOLO, countdownSeconds: 0, run: {} });
    s.phase = 'service';
    s.run!.day = day;
    s.run!.ledger = [];
    const plain: DayModifierKind[][] = [[], ['picky'], ['outage'], ['critic'], ['courses'], ['rush'], ['spills'], ['shortage'], ['offMenu']];
    for (let d = 1; d < day; d++) {
        s.run!.ledger.push({ day: d, takings: 100, served: 5, lost: 0, limit: 4, stars: 1, mods: plain[d - 1] ?? [] });
    }
    return s;
}

function group(over: Partial<CustomerState>): CustomerState {
    return {
        id: 99,
        phase: 'ordered',
        members: [{ species: 'Bidoof', dish: 'apple_slices', x: 0, y: 0, path: [], seat: -1 }],
        table: -1,
        patience: 100,
        patienceMax: 100,
        timer: 0,
        angry: false,
        ...over,
    };
}

describe('newKinds — a coach mark only for what the run has not met', () => {
    it('is nothing on day 1, and the day\'s one mechanic on days 2–9', () => {
        expect(newKinds(serviceOn(1))).toEqual([]);
        expect(newKinds(serviceOn(2))).toEqual(['picky']);
        expect(newKinds(serviceOn(7))).toEqual(['spills']);
    });

    it('is nothing on day 10 of a plain run: every kind came in on its own day', () => {
        expect(newKinds(serviceOn(10))).toEqual([]);
    });

    it('is every kind of day 10 that a run somehow never met (a resumed or remixed ledger)', () => {
        const s = serviceOn(10);
        s.run!.ledger = s.run!.ledger.filter(row => !row.mods.includes('critic'));
        expect(newKinds(s)).toEqual(['critic']);
    });

    it('keys a line for every kind', () => {
        for (const kind of DAY_MODIFIER_KINDS) expect(dayCoachKey(kind)).toBe(`story.restaurant.coach.${kind}`);
    });
});

describe('kindLive — the moment each card explains', () => {
    it('picky: an ordered group with a change still to come', () => {
        const s = serviceOn(2);
        expect(kindLive(s, 'picky')).toBe(false);
        s.customers = [group({ members: [{ species: 'Bidoof', dish: 'apple_slices', x: 0, y: 0, path: [], seat: -1, change: { dish: 'oran_stew', after: 100 } }] })];
        expect(kindLive(s, 'picky')).toBe(true);
    });

    it('critic, rush and courses: the group that carries them', () => {
        const s = serviceOn(4);
        s.customers = [group({ critic: true })];
        expect(kindLive(s, 'critic')).toBe(true);
        s.customers = [group({ rush: true, phase: 'queue' })];
        expect(kindLive(s, 'rush')).toBe(true);
        s.customers = [group({ course: 2 })];
        expect(kindLive(s, 'courses')).toBe(true);
    });

    it('spills: the first puddle', () => {
        const s = serviceOn(7);
        expect(kindLive(s, 'spills')).toBe(false);
        s.puddles = [{ c: 40, dry: 999, mop: 0 }];
        expect(kindLive(s, 'spills')).toBe(true);
    });
});

describe('DayCoach — one card a mechanic, once a day', () => {
    function picky(s: KitchenState): void {
        s.customers = [group({ members: [{ species: 'Bidoof', dish: 'apple_slices', x: 0, y: 0, path: [], seat: -1, change: { dish: 'oran_stew', after: 100 } }] })];
    }

    it('shows nothing until the mechanic happens, then shows it', () => {
        const coach = new DayCoach();
        const s = serviceOn(2);
        expect(coach.update(s)).toBeNull();
        picky(s);
        expect(coach.update(s)).toBe('picky');
    });

    it('goes away when dismissed and does not come back that day', () => {
        const coach = new DayCoach();
        const s = serviceOn(2);
        picky(s);
        coach.update(s);
        coach.dismiss();
        expect(coach.current).toBeNull();
        s.tick += 1;
        expect(coach.update(s)).toBeNull();
    });

    it('goes away on its own after coachMarkSeconds of service', () => {
        const coach = new DayCoach();
        const s = serviceOn(2);
        picky(s);
        coach.update(s);
        s.tick += R.coachMarkSeconds * R.tickHz - 1;
        expect(coach.update(s)).toBe('picky');
        s.tick += 1;
        expect(coach.update(s)).toBeNull();
    });

    it('says nothing outside service, and nothing on a day that brings nothing new', () => {
        const coach = new DayCoach();
        const s = serviceOn(10);
        s.customers = [group({ critic: true })];
        expect(coach.update(s)).toBeNull();
        const planning = serviceOn(2);
        picky(planning);
        planning.phase = 'planning';
        expect(coach.update(planning)).toBeNull();
    });

    it('names the rationed ingredient on Short Supply', () => {
        const coach = new DayCoach();
        const s = serviceOn(8);
        s.run!.today = { outages: [], spills: [], nextSpill: 0, short: 'oran_berry', restockAt: 0, restock: 0, request: '' };
        expect(coach.update(s)).toBe('shortage');
        expect(coach.line('shortage', enInstant)).toEqual({ key: 'story.restaurant.coach.shortage', params: { item: 'Oran Berry' } });
        expect(coach.line('shortage', esInstant).params['item']).toBe('Baya Aranja');
    });
});

describe('DayCoach — a timed dish\'s first ticket (owner 2026-11-06)', () => {
    function ticket(s: KitchenState, dish: string): void {
        s.orders.push({ id: s.nextId++, group: 99, table: 0, dish, placed: s.tick, served: false, pay: 0, tip: 0, done: 1 });
    }
    const t = (key: string) => `<${key.replace('story.restaurant.', '')}>`;

    it('day 1: the first steak ticket explains the pan, the ring and its three bands', () => {
        const coach = new DayCoach();
        const s = serviceOn(1);
        expect(newTimedDishes(s)).toEqual(['steak']);
        expect(coach.update(s)).toBeNull();
        ticket(s, 'steak');
        expect(coach.update(s)).toBe('timed:steak');
        expect(coach.line('timed:steak', t)).toEqual({
            key: 'story.restaurant.coach.timedFirst',
            params: { dish: '<dish.steak>', b0: '<doneness.rare>', b1: '<doneness.medium>', b2: '<doneness.well>' },
        });
        coach.dismiss();
        expect(coach.update(s)).toBeNull();
    });

    it('day 2: the hotcakes get the short card, before the picky eater\'s', () => {
        const coach = new DayCoach();
        const s = serviceOn(2);
        expect(newTimedDishes(s)).toEqual(['hotcakes']);
        ticket(s, 'steak');
        expect(coach.update(s)).toBeNull();
        ticket(s, 'hotcakes');
        s.customers = [group({ members: [{ species: 'Bidoof', dish: 'hotcakes', x: 0, y: 0, path: [], seat: -1, change: { dish: 'steak', after: 100 } }] })];
        expect(coach.update(s)).toBe('timed:hotcakes');
        expect(coach.line('timed:hotcakes', t).key).toBe('story.restaurant.coach.timedNext');
        coach.dismiss();
        expect(coach.update(s)).toBe('picky');
        expect(coach.line('picky', t)).toEqual({ key: 'story.restaurant.coach.picky', params: { item: '' } });
    });

    it('day 3 brings no timed dish the run has not cooked', () => {
        expect(newTimedDishes(serviceOn(3))).toEqual([]);
    });
});
