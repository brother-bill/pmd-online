import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { weeklyShiftFor } from '../config/weekly-shift.config';
import { restaurantRecordOf, weeklyServiceKey } from '../lib/economy/restaurant-records';
import { NO_ASSISTS, initKitchen, type KitchenState } from '../lib/kitchen/kitchen-machine';
import { weeklyShiftSetup } from '../lib/kitchen/weekly-shift';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../core/services/save/save.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { RestaurantRecordsService } from './restaurant-records.service';

/**
 * Settling the Weekly Shift (doc 45 §20.5) over the REAL
 * `RestaurantRecordsService` and a save played by hand: one payment a week,
 * the best kept, and nothing at all from a shift Dev tools touched.
 */

const WEEK = '2026-W52';
const KEY = weeklyServiceKey(WEEK);

function harness() {
    let money = 0;
    let town: Record<string, unknown> = {};
    const grant = vi.fn(async () => 'bag');
    TestBed.configureTestingModule({
        providers: [
            {
                provide: SaveService,
                useValue: {
                    getTownRecords: async () => town,
                    creditOwedPoke: async (rows: { amount: number }[]) => (money += rows.reduce((sum, row) => sum + row.amount, 0)),
                    dropOwedPokeReceipts: async () => undefined,
                    mutateTownRecords: async <T>(fn: (current: Record<string, unknown>) => { patch: Record<string, unknown>; result: T }) => {
                        const { patch, result } = fn(town);
                        town = { ...town, ...patch };
                        return result;
                    },
                },
            },
            { provide: ServerClock, useValue: { now: () => new Date('2026-12-23T17:00:00Z') } },
            { provide: ItemGrantService, useValue: { grant } },
            { provide: StoryStateService, useValue: {} },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
        ],
    });
    return {
        records: TestBed.inject(RestaurantRecordsService),
        grant,
        money: () => money,
        record: () => restaurantRecordOf(town['restaurant']),
    };
}

/** The week's shift, finished with these takings. */
function finished(takings: number, served: number, stars = 1): KitchenState {
    const s = initKitchen(weeklyShiftSetup(weeklyShiftFor(WEEK)!, { peer: 'me', species: 'Pikachu' }, NO_ASSISTS));
    return { ...s, phase: 'ended', score: { ...s.score, takings, served, stars } };
}

describe('settling the Weekly Shift', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('pays the first finish into the wallet, counts the day’s quests, and grants its star item once', async () => {
        const h = harness();
        const payout = await h.records.settle(finished(500, 10, 3), KEY, { week: WEEK, devTouched: false });
        expect(payout).toMatchObject({ fresh: true, paid: 500, weekly: { kept: true, newBest: true, best: { takings: 500, served: 10 } } });
        expect(h.money()).toBe(500);
        expect(h.record().quests).toBeDefined();
        expect(h.grant).toHaveBeenCalledWith(expect.objectContaining({ id: `restaurant:${KEY}:stars` }));
        const grants = h.grant.mock.calls.length;

        const again = await h.records.settle(finished(300, 6, 3), KEY, { week: WEEK, devTouched: false });
        expect(again).toMatchObject({ fresh: false, paid: 0, starItem: null, weekly: { kept: true, newBest: false, best: { takings: 500, served: 10 } } });
        expect(h.money()).toBe(500);
        expect(h.grant).toHaveBeenCalledTimes(grants);
    });

    it('pays a replay nothing even after 50 other services', async () => {
        const h = harness();
        await h.records.settle(finished(500, 10), KEY, { week: WEEK, devTouched: false });
        for (let i = 0; i < BALANCE.restaurant.run.paidKeysKept; i++) await h.records.settle(finished(0, 0, 0), `ck${i}`);
        expect(h.record().paidServices).not.toContain(KEY);
        const replay = await h.records.settle(finished(700, 13), KEY, { week: WEEK, devTouched: false });
        expect(replay).toMatchObject({ fresh: false, paid: 0, weekly: { newBest: true, best: { takings: 700, served: 13 } } });
        expect(h.money()).toBe(500);
    });

    it('keeps nothing of a shift Dev tools touched, and leaves the week’s paid try unspent', async () => {
        const h = harness();
        const touched = await h.records.settle(finished(9_999, 99, 3), KEY, { week: WEEK, devTouched: true });
        expect(touched).toMatchObject({ fresh: false, paid: 0, starItem: null, weekly: { kept: false, best: null } });
        expect(h.record().weekly).toBeUndefined();
        expect(h.record().xp).toBe(0);
        expect(h.grant).not.toHaveBeenCalled();

        await h.records.settle(finished(500, 10), KEY, { week: WEEK, devTouched: false });
        expect(h.money()).toBe(500);
        // A touched try after a real one leaves the real best standing, and says so.
        const later = await h.records.settle(finished(9_999, 99), KEY, { week: WEEK, devTouched: true });
        expect(later.weekly).toEqual({ kept: false, newBest: false, best: { takings: 500, served: 10 } });
        expect(h.record().weekly).toEqual({ week: WEEK, takings: 500, served: 10, paid: true });
    });
});
