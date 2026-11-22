import { BALANCE } from '../balance.config';
import { HOME_TIER_COUNT } from '../home.config';
import { exteriorSize } from '../../lib/home-layout/placement';
import {
    YARD_PLOTS,
    YARD_PLOT_LARGEST,
    YARD_PLOT_MAX_SIDE,
    yardHolds,
    yardPlotExteriorSlots,
    yardPlotPrice,
} from './yard-plots.config';

const tiers = Array.from({ length: HOME_TIER_COUNT }, (_, tier) => tier);

describe('YARD_PLOTS (#4606)', () => {
    it('lists the four sizes, every one on sale since the 3D camp draws the largest (#4606)', () => {
        expect(YARD_PLOTS.map(plot => [plot.id, plot.w, plot.h, plot.offered])).toEqual([
            ['ring', 9, 9, true],
            ['farm-strip', 13, 9, true],
            ['wide', 13, 13, true],
            ['full', 15, 15, true],
        ]);
        expect(new Set(YARD_PLOTS.map(plot => plot.id)).size).toBe(YARD_PLOTS.length);
    });

    it('has odd sides of at most 15, so the door keeps a centre and the contract its 16', () => {
        for (const plot of YARD_PLOTS) {
            for (const side of [plot.w, plot.h]) {
                expect(Number.isInteger(side) && side % 2 === 1, `${plot.id} side ${side} is odd`).toBe(true);
                expect(side, plot.id).toBeGreaterThan(0);
                expect(side, plot.id).toBeLessThanOrEqual(YARD_PLOT_MAX_SIDE);
            }
        }
        expect(YARD_PLOT_MAX_SIDE).toBeLessThan(16);
    });

    it('has every size contain the one before it, and grow', () => {
        for (let i = 1; i < YARD_PLOTS.length; i++) {
            const before = YARD_PLOTS[i - 1];
            const plot = YARD_PLOTS[i];
            expect(yardHolds(plot, before), `${plot.id} holds ${before.id}`).toBe(true);
            expect(plot.w * plot.h, plot.id).toBeGreaterThan(before.w * before.h);
        }
    });

    it('names its largest row, which holds every other row and every tier\'s own yard', () => {
        expect(YARD_PLOT_LARGEST).toEqual({ id: 'full', w: 15, h: 15, offered: true });
        for (const plot of YARD_PLOTS) expect(yardHolds(YARD_PLOT_LARGEST, plot), plot.id).toBe(true);
        for (const tier of tiers) expect(yardHolds(YARD_PLOT_LARGEST, exteriorSize(tier)), `tier ${tier}`).toBe(true);
    });

    it('is bigger than any tier default it is sold over today', () => {
        // The default is the tier's, not a row: no row is smaller than the
        // smallest default, or buying it would buy nothing anywhere.
        const smallest = Math.min(...tiers.map(tier => exteriorSize(tier).w * exteriorSize(tier).h));
        for (const plot of YARD_PLOTS) expect(plot.w * plot.h, plot.id).toBeGreaterThan(smallest);
    });
});

describe('BALANCE.yardPlots (#4606)', () => {
    it('has one row per size and no other, and none ends in ByTier', () => {
        expect(Object.keys(BALANCE.yardPlots).sort()).toEqual(YARD_PLOTS.map(plot => plot.id).sort());
        for (const key of Object.keys(BALANCE.yardPlots)) expect(key.endsWith('ByTier')).toBe(false);
    });

    it('prices climb between Change of Ground and the last deed', () => {
        let last: number = BALANCE.terrainRepickPrice;
        for (const plot of YARD_PLOTS) {
            const price = yardPlotPrice(plot.id);
            expect(Number.isInteger(price), plot.id).toBe(true);
            expect(price, plot.id).toBeGreaterThan(last);
            last = price;
        }
        expect(last).toBeLessThan(BALANCE.homeLoanTier4);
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
