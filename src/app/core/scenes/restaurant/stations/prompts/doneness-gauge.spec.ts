import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { RECIPES } from '../../../../../shared/config/recipes.config';
import { DONENESS_LOOKS, donenessWordKey } from '../../../../../shared/config/restaurant/doneness-look';
import { gridOf, initKitchen } from '../../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenItem, KitchenState, Order } from '../../../../../shared/lib/kitchen/kitchen-machine';
import { chipLanes, donenessGauge, wantedBands } from './doneness-gauge';

/**
 * The doneness gauge (owner playtest 2026-11-13: "The UI circle for the steak
 * cooking rare/medium/well done looked ugly and hard to tell what was going
 * on"): the chip atop the dial names the stage the dish is at NOW, marks the
 * bands the open orders want, and says when it is in one. On the Diner: the
 * pan at (8,1), the board at (13,1).
 */

const W = 24;
const at = (x: number, y: number) => y * W + x;
const R = BALANCE.restaurant;

function kitchen(): KitchenState {
    const s = initKitchen({
        seed: 7,
        blueprintId: 'diner',
        menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
        chefs: [{ peer: 'me', species: '0025' }],
        countdownSeconds: 0,
    });
    s.schedule = [];
    return s;
}

/** The Diner's pan with `itemId` in it, raw. */
function panWith(s: KitchenState, itemId: string): KitchenItem {
    const grid = gridOf(s);
    const pan = s.items[s.cells[grid.stationAt[at(8, 1)]].holds[0]];
    const id = s.nextId++;
    s.items[id] = { id, kind: 'ing', itemId, via: [], progress: 0 };
    pan.contents = [id];
    return pan;
}

function order(id: number, dish: string, done: number | undefined, served = false): Order {
    return { id, group: id, table: 0, dish, placed: 0, served, pay: 10, tip: 0, ...(done === undefined ? {} : { done }) };
}

describe('the doneness gauge (owner playtest 2026-11-13)', () => {
    it('names every stage of a steak — Raw, Rare, Medium, Well done, Burnt — as it cooks', () => {
        const s = kitchen();
        const pan = panWith(s, 'steak');
        const [rare, medium, well] = R.doneness['steak'].bandSeconds.map(sec => sec * R.tickHz);
        const words = (): [number | undefined, string | undefined] => {
            const gauge = donenessGauge(s, pan);
            return [gauge?.band, gauge?.word];
        };
        expect(words()).toEqual([-1, 'story.restaurant.doneness.raw']);
        pan.progress = rare;
        expect(words()).toEqual([0, 'story.restaurant.doneness.rare']);
        pan.progress = medium;
        expect(words()).toEqual([1, 'story.restaurant.doneness.medium']);
        pan.progress = well;
        expect(words()).toEqual([2, 'story.restaurant.doneness.well']);
        pan.burnt = true;
        expect(words()).toEqual([3, 'story.restaurant.doneness.burnt']);
        // Burnt: the word stays; the dial goes (the stove's smoke is the picture).
        expect(donenessGauge(s, pan)?.ring).toBeNull();
    });

    it('carries the dial while it cooks — the same ring the stove drew before', () => {
        const s = kitchen();
        const pan = panWith(s, 'steak');
        pan.progress = R.doneness['steak'].bandSeconds[1] * R.tickHz;
        expect(donenessGauge(s, pan)?.ring).toMatchObject({ dish: 'steak', band: 1, burns: true });
    });

    it('says "about to burn" in the last of its last band — the stove\'s ! — and not before', () => {
        const s = kitchen();
        const pan = panWith(s, 'steak');
        const row = R.doneness['steak'];
        const well = row.bandSeconds[2] * R.tickHz;
        const burn = row.burnSeconds * R.tickHz;
        pan.progress = well;
        expect(donenessGauge(s, pan)?.warning).toBe(false);
        pan.progress = burn - 1;
        expect(donenessGauge(s, pan)).toMatchObject({ band: 2, warning: true });
        pan.burnt = true;
        expect(donenessGauge(s, pan)?.warning).toBe(false);
    });

    it('is for timed dishes only: an empty pan, a pot of stew and a fry have none', () => {
        const s = kitchen();
        const grid = gridOf(s);
        const pan = s.items[s.cells[grid.stationAt[at(8, 1)]].holds[0]];
        expect(donenessGauge(s, pan)).toBeNull();
        const pot = s.items[s.cells[grid.stationAt[at(7, 1)]].holds[0]];
        const berry = s.nextId++;
        s.items[berry] = { id: berry, kind: 'ing', itemId: 'oran_berry', via: [], progress: 0 };
        pot.contents = [berry];
        expect(donenessGauge(s, pot)).toBeNull();
    });

    it('marks the bands the open orders for THIS dish want, and says when the dish is in one', () => {
        const s = kitchen();
        const pan = panWith(s, 'steak');
        s.orders = [
            order(1, 'steak', 2),
            order(2, 'steak', 1),
            order(3, 'steak', 2),
            // Served already, another dish, a dish with no band: none of these count.
            order(4, 'steak', 0, true),
            order(5, 'hotcakes', 0),
            order(6, 'apple_slices', undefined),
        ];
        expect(wantedBands(s, 'steak')).toEqual([1, 2]);
        expect(donenessGauge(s, pan)).toMatchObject({ wanted: [1, 2], onWanted: false });
        pan.progress = R.doneness['steak'].bandSeconds[0] * R.tickHz;
        expect(donenessGauge(s, pan)?.onWanted).toBe(false);
        pan.progress = R.doneness['steak'].bandSeconds[1] * R.tickHz;
        expect(donenessGauge(s, pan)?.onWanted).toBe(true);
        pan.burnt = true;
        expect(donenessGauge(s, pan)?.onWanted).toBe(false);
    });

    it('every timed dish has a look and a word for each of its five stages, in every pack', () => {
        const timed = RECIPES.filter(dish => dish.doneness);
        expect(timed.length).toBeGreaterThan(1);
        for (const dish of timed) {
            expect(DONENESS_LOOKS[dish.id], dish.id).toBeDefined();
            const keys = [-1, 0, 1, 2, 3].map(band => donenessWordKey(dish.id, band));
            expect(keys.every(key => key?.startsWith('story.restaurant.doneness.')), dish.id).toBe(true);
            // Five different words: no two stages read alike.
            expect(new Set(keys).size, dish.id).toBe(5);
        }
        expect(donenessWordKey('apple_slices', 0)).toBeNull();
    });
});

describe('chip lanes: two pans side by side never print their words across each other', () => {
    it('keeps a lone chip, and chips that do not touch, on the dial', () => {
        expect(chipLanes([{ x: 40, width: 30, row: 1 }])).toEqual([0]);
        expect(chipLanes([{ x: 40, width: 14, row: 1 }, { x: 56, width: 14, row: 1 }])).toEqual([0, 0]);
    });

    it('steps a chip that would overlap its left neighbour up a lane', () => {
        // Two adjacent stoves (16 px apart), "Well done" and "Medium" both wider than a cell.
        expect(chipLanes([{ x: 56, width: 38, row: 1 }, { x: 40, width: 40, row: 1 }])).toEqual([1, 0]);
        // Three in a row: the middle one up, the third back down beside the first if it clears it.
        expect(chipLanes([{ x: 24, width: 30, row: 1 }, { x: 40, width: 30, row: 1 }, { x: 72, width: 30, row: 1 }])).toEqual([0, 1, 0]);
        // …and up again when it does not.
        expect(chipLanes([{ x: 24, width: 30, row: 1 }, { x: 40, width: 30, row: 1 }, { x: 50, width: 30, row: 1 }])).toEqual([0, 1, 2]);
    });

    it('keeps the gap it is given between chips', () => {
        expect(chipLanes([{ x: 0, width: 10, row: 0 }, { x: 10.5, width: 10, row: 0 }], 1)).toEqual([0, 1]);
        expect(chipLanes([{ x: 0, width: 10, row: 0 }, { x: 11.5, width: 10, row: 0 }], 1)).toEqual([0, 0]);
    });

    it('lays out each row of stoves on its own', () => {
        expect(chipLanes([{ x: 40, width: 40, row: 1 }, { x: 40, width: 40, row: 5 }])).toEqual([0, 0]);
    });
});
