import { HOME_LIMITS } from '@singularity/pmd-contracts';
import { BALANCE } from '../balance.config';
import { HOME_TIER_COUNT } from '../home.config';
import { CAMP_IDS } from '../terrain-registry';
import type { BaseTerrainId } from '../terrain-registry';
import { exteriorSize } from '../../lib/home-layout/placement';
import {
    YARD_LIMIT_BY_CAMP,
    YARD_PLOTS,
    YARD_PLOT_LARGEST,
    YARD_PLOT_MAX_SIDE,
    campStopsYard,
    campYardLimit,
    yardHolds,
    yardPlotExteriorSlots,
    yardPlotPrice,
    yardPlotsUpTo,
    type YardPlotId,
} from './yard-plots.config';

const tiers = Array.from({ length: HOME_TIER_COUNT }, (_, tier) => tier);

describe('YARD_PLOTS (#4606)', () => {
    it('lists the six sizes, the two past 15×15 sold only where a camp holds them (#4606, #6142)', () => {
        expect(YARD_PLOTS.map(plot => [plot.id, plot.w, plot.h, plot.offered])).toEqual([
            ['ring', 9, 9, true],
            ['farm-strip', 13, 9, true],
            ['wide', 13, 13, true],
            ['full', 15, 15, true],
            ['broad', 17, 17, true],
            ['grand', 19, 19, true],
        ]);
        expect(new Set(YARD_PLOTS.map(plot => plot.id)).size).toBe(YARD_PLOTS.length);
    });

    it('has odd sides under the contract\'s room side, so the door keeps a centre and the wire carries every row', () => {
        for (const plot of YARD_PLOTS) {
            for (const side of [plot.w, plot.h]) {
                expect(Number.isInteger(side) && side % 2 === 1, `${plot.id} side ${side} is odd`).toBe(true);
                expect(side, plot.id).toBeGreaterThan(0);
                expect(side, plot.id).toBeLessThanOrEqual(YARD_PLOT_MAX_SIDE);
            }
        }
        expect(YARD_PLOT_MAX_SIDE).toBe(HOME_LIMITS.maxRoomSide - 1);
        expect(YARD_PLOT_MAX_SIDE).toBe(23);
    });

    it('has every size contain the one before it, and grow', () => {
        for (let i = 1; i < YARD_PLOTS.length; i++) {
            const before = YARD_PLOTS[i - 1];
            const plot = YARD_PLOTS[i];
            expect(yardHolds(plot, before), `${plot.id} holds ${before.id}`).toBe(true);
            expect(plot.w * plot.h, plot.id).toBeGreaterThan(before.w * before.h);
        }
    });

    it('names its largest row: the largest any camp sells, which holds every camp\'s limit and every tier\'s own yard', () => {
        expect(YARD_PLOT_LARGEST).toEqual({ id: 'grand', w: 19, h: 19, offered: true });
        for (const id of CAMP_IDS) expect(yardHolds(YARD_PLOT_LARGEST, campYardLimit(id)), id).toBe(true);
        expect(CAMP_IDS.some(id => campYardLimit(id) === YARD_PLOT_LARGEST)).toBe(true);
        for (const tier of tiers) expect(yardHolds(YARD_PLOT_LARGEST, exteriorSize(tier)), `tier ${tier}`).toBe(true);
    });

    it('is bigger than any tier default it is sold over today', () => {
        // The default is the tier's, not a row: no row is smaller than the
        // smallest default, or buying it would buy nothing anywhere.
        const smallest = Math.min(...tiers.map(tier => exteriorSize(tier).w * exteriorSize(tier).h));
        for (const plot of YARD_PLOTS) expect(plot.w * plot.h, plot.id).toBeGreaterThan(smallest);
    });
});

describe('YARD_LIMIT_BY_CAMP (#6142)', () => {
    it('has one row per camp and no other: Forest, Snow, Cliff, Canyon and Cave Stop at 19×19, the Spring at 17×17, the Garden at 15×15', () => {
        expect(Object.keys(YARD_LIMIT_BY_CAMP).sort()).toEqual([...CAMP_IDS].sort());
        const grand: readonly BaseTerrainId[] = ['forest', 'snow', 'cliff', 'canyon', 'cavestop'];
        for (const id of CAMP_IDS) {
            const row = grand.includes(id) ? { id: 'grand', w: 19, h: 19, offered: true }
                : id === 'spring' ? { id: 'broad', w: 17, h: 17, offered: true }
                    : { id: 'full', w: 15, h: 15, offered: true };
            expect(YARD_LIMIT_BY_CAMP[id], id).toBe(row.id);
            expect(campYardLimit(id), id).toEqual(row);
        }
    });

    it('names an offered row for every camp, and none smaller than the first tier that has a yard', () => {
        for (const id of CAMP_IDS) {
            const limit = campYardLimit(id);
            expect(limit.offered, id).toBe(true);
            expect(yardHolds(limit, exteriorSize(HOME_TIER_COUNT - 1)), id).toBe(true);
        }
    });

    it('lists the rows up to a size in order, the size\'s own row included', () => {
        expect(yardPlotsUpTo(campYardLimit('garden')).map(plot => plot.id)).toEqual(['ring', 'farm-strip', 'wide', 'full']);
        expect(yardPlotsUpTo({ w: 13, h: 11 }).map(plot => plot.id)).toEqual(['ring', 'farm-strip']);
        expect(yardPlotsUpTo({ w: 19, h: 19 })).toEqual(YARD_PLOTS);
    });
});

describe('campStopsYard (#6142)', () => {
    const allFull: Record<BaseTerrainId, YardPlotId> = { forest: 'full', cliff: 'full', cavestop: 'full', snow: 'full', canyon: 'full', spring: 'full', garden: 'full' };
    const raised: Record<BaseTerrainId, YardPlotId> = { ...allFull, canyon: 'grand' };

    it('is false on every camp while they share one limit, at any size', () => {
        for (const id of CAMP_IDS) {
            for (const size of [exteriorSize(1), ...YARD_PLOTS]) expect(campStopsYard(size, id, allFull), `${id} ${size.w}×${size.h}`).toBe(false);
        }
    });

    it('names the ground on the 15×15 Garden and the 17×17 Spring at their limit, and never on the five 19×19 camps (the shipped table)', () => {
        for (const id of CAMP_IDS) {
            const limit = campYardLimit(id);
            const grand = limit.id === 'grand';
            expect(campStopsYard({ w: 15, h: 15 }, id), id).toBe(limit.id === 'full');
            expect(campStopsYard({ w: 17, h: 17 }, id), id).toBe(!grand);
            expect(campStopsYard({ w: 13, h: 13 }, id), id).toBe(false);
            expect(campStopsYard({ w: 19, h: 19 }, id), id).toBe(!grand);
        }
        // The Spring sells the 17×17, so its 15×15 is not where its ground stops it.
        expect(campYardLimit('spring').id).toBe('broad');
    });

    it('is true at a camp\'s limit once another camp holds more, and only there', () => {
        expect(campStopsYard({ w: 15, h: 15 }, 'forest', raised)).toBe(true);
        expect(campStopsYard({ w: 13, h: 13 }, 'forest', raised)).toBe(false);
        expect(campStopsYard({ w: 15, h: 13 }, 'forest', raised)).toBe(false);
        // A yard bought bigger on another camp is still stopped here.
        expect(campStopsYard({ w: 17, h: 17 }, 'forest', raised)).toBe(true);
        // The camp with the largest limit is never the one stopping it.
        expect(campStopsYard({ w: 19, h: 19 }, 'canyon', raised)).toBe(false);
        expect(campStopsYard({ w: 15, h: 15 }, 'canyon', raised)).toBe(false);
    });
});

describe('BALANCE.yardPlots (#4606)', () => {
    it('has one row per size and no other, and none ends in ByTier', () => {
        expect(Object.keys(BALANCE.yardPlots).sort()).toEqual(YARD_PLOTS.map(plot => plot.id).sort());
        for (const key of Object.keys(BALANCE.yardPlots)) expect(key.endsWith('ByTier')).toBe(false);
    });

    it('prices climb from Change of Ground, and the rows up to 15×15 stay under the last deed', () => {
        let last: number = BALANCE.terrainRepickPrice;
        for (const plot of YARD_PLOTS) {
            const price = yardPlotPrice(plot.id);
            expect(Number.isInteger(price), plot.id).toBe(true);
            expect(price, plot.id).toBeGreaterThan(last);
            last = price;
        }
        const full = YARD_PLOTS.find(plot => plot.id === 'full')!;
        for (const plot of yardPlotsUpTo(full)) expect(yardPlotPrice(plot.id), plot.id).toBeLessThan(BALANCE.homeLoanTier4);
        // Past 15×15 (#6142) the ladder goes on past the last deed: see the price rule's comment.
        for (const plot of YARD_PLOTS.filter(row => !yardHolds(full, row))) {
            expect(yardPlotPrice(plot.id), plot.id).toBeGreaterThan(BALANCE.homeLoanTier4);
        }
    });

    it('charges more for each added cell than the row before did, so a bigger yard is never cheaper ground', () => {
        let lastPerCell = 0;
        for (let i = 1; i < YARD_PLOTS.length; i++) {
            const before = YARD_PLOTS[i - 1];
            const plot = YARD_PLOTS[i];
            const perCell = (yardPlotPrice(plot.id) - yardPlotPrice(before.id)) / (plot.w * plot.h - before.w * before.h);
            expect(perCell, plot.id).toBeGreaterThan(lastPerCell);
            lastPerCell = perCell;
        }
    });

    it('outdoor slot caps rise with each size, from at least the first tier that has a yard', () => {
        let last = 0;
        for (const plot of YARD_PLOTS) {
            const slots = yardPlotExteriorSlots(plot.id);
            expect(Number.isInteger(slots), plot.id).toBe(true);
            expect(slots, plot.id).toBeGreaterThan(last);
            // Never more pieces than cells: there must be somewhere to put them.
            expect(slots, plot.id).toBeLessThan(plot.w * plot.h);
            last = slots;
        }
        expect(yardPlotExteriorSlots(YARD_PLOTS[0].id)).toBeGreaterThanOrEqual(BALANCE.homeExteriorSlotsByTier[1]);
    });
});
