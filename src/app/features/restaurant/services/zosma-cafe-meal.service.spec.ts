import { TestBed } from '@angular/core/testing';
import type { CafeOrder } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import type { CafeServedEvent } from '../lib/kitchen/zosma-cafe';
import { restaurantRecordOf } from '../lib/economy/restaurant-records';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../core/services/save/save.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { ZosmaCafeMealService } from './zosma-cafe-meal.service';
import { ZosmaCafeService } from './zosma-cafe.service';

/**
 * A Zosma café order turning served, on this client (#4189, doc 75 §2.6):
 * the visitor pays the price into a sink and then eats; the crew earns a
 * capped wage for a dish served to someone else. Over the REAL
 * `RestaurantRecordsService` and a save played by hand, so the Poké and
 * the stamps read back are the ones the game would write.
 */

const PRICE = BALANCE.cafeMeal.price;
const WAGE = BALANCE.cafeMeal.wage;

function harness(opts: { money?: number; failTownWrite?: boolean } = {}) {
    let money = opts.money ?? 500;
    let town: Record<string, unknown> = {};
    const now = { at: new Date('2026-11-15T17:00:00Z') };
    const reported: unknown[] = [];
    const save = {
        getProfile: vi.fn(async () => ({ money })),
        getTownRecords: vi.fn(async () => town),
        spendMoney: vi.fn(async (amount: number) => {
            if (money < amount) return false;
            money -= amount;
            return true;
        }),
        earnMoney: vi.fn(async (amount: number) => (money += amount)),
        mutateTownRecords: vi.fn(
            async <T>(fn: (current: Record<string, unknown>) => { patch: Record<string, unknown>; result: T }) => {
                if (opts.failTownWrite) throw new Error('save closed');
                const { patch, result } = fn(town);
                town = { ...town, ...patch };
                return result;
            },
        ),
    };
    const cafe: { onServed?: (event: CafeServedEvent) => void } = {};
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: save },
            { provide: ZosmaCafeService, useValue: cafe },
            { provide: ServerClock, useValue: { now: () => now.at } },
            { provide: ItemGrantService, useValue: {} },
            { provide: StoryStateService, useValue: {} },
            { provide: CrashReportService, useValue: { reportRejection: () => (error: unknown) => reported.push(error) } },
        ],
    });
    const meals = TestBed.inject(ZosmaCafeMealService);
    return {
        meals,
        cafe,
        save,
        now,
        reported,
        money: () => money,
        record: () => restaurantRecordOf(town['restaurant']),
    };
}

const order = (over: Partial<CafeOrder> = {}): CafeOrder => ({ id: 'o1', from: 'w-me', dish: 'steak', st: 'served', ...over });

describe('ZosmaCafeMealService (doc 75 §2.6)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('listens to the café’s served events from the moment it exists', () => {
        const h = harness();
        expect(h.cafe.onServed).toBeTypeOf('function');
    });

    it('my order served: the price goes to a sink, then the meal is eaten', async () => {
        const h = harness({ money: 500 });
        await h.meals.served({ order: order(), mine: true, crew: false });
        expect(h.money()).toBe(500 - PRICE);
        expect(h.save.earnMoney).not.toHaveBeenCalled(); // nobody is paid it
        expect(h.record().meal).toEqual({ dish: 'steak', day: '2026-11-15' });
        expect(h.meals.lastMeal()).toEqual({ order: 'o1', dish: 'steak', outcome: 'eaten' });
        expect(h.meals.money()).toBe(500 - PRICE);
    });

    it('a second meal replaces the first, at a second price', async () => {
        const h = harness({ money: 500 });
        await h.meals.served({ order: order(), mine: true, crew: false });
        await h.meals.served({ order: order({ id: 'o2', dish: 'wonder_parfait' }), mine: true, crew: false });
        expect(h.money()).toBe(500 - 2 * PRICE);
        expect(h.record().meal).toEqual({ dish: 'wonder_parfait', day: '2026-11-15' });
    });

    it('no meal when the balance no longer covers the price, and nothing is paid', async () => {
        const h = harness({ money: PRICE - 1 });
        await h.meals.served({ order: order(), mine: true, crew: false });
        expect(h.money()).toBe(PRICE - 1);
        expect(h.record().meal).toBeUndefined();
        expect(h.meals.lastMeal()?.outcome).toBe('short');
    });

    it('a meal that fails to write hands the Poké back, and is reported', async () => {
        const h = harness({ money: 500, failTownWrite: true });
        await h.meals.served({ order: order(), mine: true, crew: false });
        expect(h.money()).toBe(500);
        expect(h.meals.lastMeal()?.outcome).toBe('failed');
        expect(h.reported).toHaveLength(1);
    });

    it('a dish served to someone else pays each crew member a wage, under the day’s cap', async () => {
        const h = harness({ money: 0 });
        const theirs: CafeServedEvent = { order: order({ from: 'w-amy' }), mine: false, crew: true };
        await h.meals.served(theirs);
        expect(h.money()).toBe(WAGE);
        const dishes = BALANCE.cafeMeal.wageDailyCap / WAGE + 5;
        for (let n = 1; n < dishes; n++) await h.meals.served(theirs);
        expect(h.money()).toBe(BALANCE.cafeMeal.wageDailyCap);
        h.now.at = new Date('2026-11-16T17:00:00Z');
        await h.meals.served(theirs);
        expect(h.money()).toBe(BALANCE.cafeMeal.wageDailyCap + WAGE);
    });

    it('a visitor watching someone else’s order served gets nothing', async () => {
        const h = harness({ money: 100 });
        await h.meals.served({ order: order({ from: 'w-amy' }), mine: false, crew: false });
        expect(h.money()).toBe(100);
        expect(h.save.mutateTownRecords).not.toHaveBeenCalled();
    });

    it('offers Order only once the carried Poké is known to cover the price', async () => {
        const h = harness({ money: PRICE });
        expect(h.meals.canAfford()).toBe(false); // not read yet
        await h.meals.refreshMoney();
        expect(h.meals.canAfford()).toBe(true);
        await h.meals.served({ order: order(), mine: true, crew: false });
        expect(h.meals.canAfford()).toBe(false);
    });
});
