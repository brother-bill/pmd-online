import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { RECIPES } from '../../../../../shared/config/recipes.config';
import { DONENESS_LOOKS, donenessWordKey } from '../../../../../shared/config/restaurant/doneness-look';
import { gridOf, initKitchen } from '../../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenItem, KitchenState, Order } from '../../../../../shared/lib/kitchen/kitchen-machine';
import { BLUEPRINTS } from '../../../../../shared/config/restaurant/blueprints';
import { CAFE_SURFACE_LIFT } from '../../../../../shared/config/restaurant/cafe-furniture';
import { ROOM_CELL_PX } from '../../restaurant-map';
import { DIAL, dialRect, donenessGauge, layoutGauges, wantedBands } from './doneness-gauge';
import type { GaugeAnchor, GaugeRect, GaugeSpot } from './doneness-gauge';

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

describe('the gauges of a row of stoves never print across each other (café item 11)', () => {
    const PX = ROOM_CELL_PX;
    /** Where `index.ts` centres a stove's dial: the middle of its block's top. */
    const centreOf = (c: number, w: number) => ({ x: (c % w) * PX + PX / 2, y: Math.floor(c / w) * PX + PX / 2 - CAFE_SURFACE_LIFT });
    const overlaps = (a: GaugeRect, b: GaugeRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const chip = (x: number, width: number, y = 18, height = 13): GaugeAnchor => ({ x, y, width, height });

    /** No two boxes touch; every dial is in its own cell; every chip's tail runs from it to its own dial. */
    function expectClear(anchors: readonly GaugeAnchor[], spots: readonly GaugeSpot[], what: string): void {
        const boxes = spots.flatMap((spot, i) => [
            { name: `dial ${i}`, box: spot.dial },
            { name: `chip ${i}`, box: spot.chip },
        ]);
        for (let a = 0; a < boxes.length; a++) {
            for (let b = a + 1; b < boxes.length; b++) {
                expect(overlaps(boxes[a].box, boxes[b].box), `${what}: ${boxes[a].name} × ${boxes[b].name}`).toBe(false);
            }
        }
        spots.forEach((spot, i) => {
            const { x, width, height } = anchors[i];
            const cellLeft = Math.floor(x / PX) * PX;
            expect(spot.dial.left, `${what}: dial ${i} in its cell`).toBeGreaterThanOrEqual(cellLeft);
            expect(spot.dial.right, `${what}: dial ${i} in its cell`).toBeLessThanOrEqual(cellLeft + PX);
            expect(spot.dial.bottom - spot.dial.top).toBeLessThanOrEqual(PX);
            expect(spot.chip.right - spot.chip.left).toBeCloseTo(width);
            expect(spot.chip.bottom - spot.chip.top).toBeCloseTo(height);
            // The tail: on the chip's bottom edge, pointing at the top of ITS dial.
            const { tail } = spot;
            expect(tail.y, `${what}: tail ${i}`).toBe(spot.chip.bottom);
            expect(tail.left, `${what}: tail ${i}`).toBeGreaterThanOrEqual(spot.chip.left);
            expect(tail.right, `${what}: tail ${i}`).toBeLessThanOrEqual(spot.chip.right);
            expect(tail.right - tail.left, `${what}: tail ${i}`).toBeGreaterThan(0);
            expect([tail.tipX, tail.tipY], `${what}: tail ${i}`).toEqual([x, spot.dial.top]);
            expect(tail.tipY, `${what}: tail ${i} runs down`).toBeGreaterThan(tail.y);
        });
        // In each row the tails keep the stoves' order, so no two cross.
        const order = anchors.map((anchor, i) => i).sort((a, b) => anchors[a].y - anchors[b].y || anchors[a].x - anchors[b].x);
        for (let k = 1; k < order.length; k++) {
            const [p, q] = [order[k - 1], order[k]];
            if (anchors[p].y !== anchors[q].y) continue;
            expect(spots[p].tail.right, `${what}: tails ${p} and ${q}`).toBeLessThanOrEqual(spots[q].tail.left);
        }
    }

    it('keeps the whole dial — brackets, dividers, pip — inside half a cell', () => {
        expect(DIAL.extent).toBeLessThan(PX / 2);
        expect(DIAL.extent).toBeGreaterThanOrEqual(DIAL.bracketOut + DIAL.bracketWidth / 2);
        expect(DIAL.extent).toBeGreaterThanOrEqual(DIAL.radius + DIAL.track / 2);
        expect(DIAL.extent).toBeGreaterThanOrEqual(DIAL.radius + DIAL.pipRim);
        expect(DIAL.extent).toBeGreaterThanOrEqual(Math.hypot(DIAL.radius + DIAL.tickReach, 1));
        expect(DIAL.bracketIn - DIAL.bracketWidth / 2).toBeGreaterThan(0);
        expect(dialRect(40, 18)).toEqual({ left: 40 - DIAL.extent, top: 18 - DIAL.extent, right: 40 + DIAL.extent, bottom: 18 + DIAL.extent });
    });

    it('centres a lone chip, and chips that clear each other, over their own stoves', () => {
        const [lone] = layoutGauges([chip(40, 30)]);
        expect([lone.chip.left, lone.chip.right]).toEqual([25, 55]);
        expect(lone.tail.left + 2.5).toBe(40);
        const pair = layoutGauges([chip(40, 14), chip(56, 14)]);
        expect(pair.map(spot => (spot.chip.left + spot.chip.right) / 2)).toEqual([40, 56]);
    });

    it('slides two wide chips apart, sharing the shift, each tail still on its own stove', () => {
        const anchors = [chip(56, 40), chip(40, 40)];
        const spots = layoutGauges(anchors, { gap: 1 });
        // Side by side on one line, one gap apart, centred on the pair of stoves.
        expect(spots[1].chip.right + 1).toBe(spots[0].chip.left);
        expect((spots[1].chip.left + spots[0].chip.right) / 2).toBe(48);
        expect(spots[0].chip.bottom).toBe(spots[1].chip.bottom);
        expectClear(anchors, spots, 'two wide');
    });

    it('keeps a run inside the room while it fits, and lets it out only when it cannot', () => {
        const anchors = [chip(24, 60), chip(40, 60)];
        const kept = layoutGauges(anchors, { bounds: { left: 0, right: 384 } });
        expect(kept[0].chip.left).toBe(0);
        expectClear(anchors, kept, 'at the wall');
        const wide = [chip(24, 300), chip(40, 300)];
        const out = layoutGauges(wide, { bounds: { left: 0, right: 384 } });
        expectClear(wide, out, 'wider than the room');
    });

    it('lays out each row of stoves on its own', () => {
        const spots = layoutGauges([chip(40, 40, 18), chip(40, 40, 98)]);
        expect(spots[0].chip.left).toBe(spots[1].chip.left);
        expect(spots[0].chip.bottom).toBe(18 - DIAL.extent - 4);
    });

    it('every launch blueprint, every stove cooking at once: no dial or chip touches another, each chip points at its stove', () => {
        // A chip is the food (9 px), the word and a 3.5 px pad and frame each side:
        // from the phone's Glance (no word) to "Well done ✓ !" raised by the readable floor.
        const widths = [16, 24, 40, 56, 72, 104, 160];
        const heights = [13, 26];
        for (const blueprint of BLUEPRINTS) {
            const s = initKitchen({
                seed: 7,
                blueprintId: blueprint.id,
                menu: [...blueprint.defaultMenu],
                appliances: ['second_stove'],
                chefs: [{ peer: 'me', species: '0025' }],
                countdownSeconds: 0,
            });
            const grid = gridOf(s);
            const stoves: number[] = [];
            grid.stations.forEach((station, at) => {
                if (station.kind !== 'stove') return;
                // A steak in every stove's vessel, at medium: every one shows a gauge.
                const vessel = s.items[s.cells[at].holds[0]];
                vessel.kind = 'pan';
                const id = s.nextId++;
                s.items[id] = { id, kind: 'ing', itemId: 'steak', via: [], progress: 0 };
                vessel.contents = [id];
                vessel.progress = R.doneness['steak'].bandSeconds[1] * R.tickHz;
                expect(donenessGauge(s, vessel)?.ring, `${blueprint.id} stove ${station.c}`).not.toBeNull();
                stoves.push(station.c);
            });
            // The second stove is in: every launch layout cooks on a row of at least three side by side.
            expect(stoves.length, blueprint.id).toBeGreaterThanOrEqual(3);
            const bounds = { left: 0, right: grid.w * PX };
            const sets: number[][] = [
                ...widths.map(width => stoves.map(() => width)),
                stoves.map((c, i) => widths[(i * 3) % widths.length]),
                stoves.map((c, i) => widths[widths.length - 1 - ((i * 2) % widths.length)]),
            ];
            for (const set of sets) {
                for (const height of heights) {
                    const anchors = stoves.map((c, i) => ({ ...centreOf(c, grid.w), width: set[i], height }));
                    const spots = layoutGauges(anchors, { gap: 1, drop: 4, tailHalf: 2.5, tailInset: 2, bounds });
                    const what = `${blueprint.id} [${set.join(', ')}]×${height}`;
                    expectClear(anchors, spots, what);
                    for (const spot of spots) {
                        if (set.reduce((sum, w) => sum + w + 1, -1) <= bounds.right) {
                            expect(spot.chip.left, `${what} in the room`).toBeGreaterThanOrEqual(0);
                            expect(spot.chip.right, `${what} in the room`).toBeLessThanOrEqual(bounds.right);
                        }
                    }
                }
            }
        }
    });
});
