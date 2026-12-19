import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { initKitchen, type KitchenState } from '../lib/kitchen/kitchen-machine';
import { restaurantRecordOf } from '../lib/economy/restaurant-records';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../core/services/save/save.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { RestaurantRecordsService } from './restaurant-records.service';

/**
 * Where a café run's pay goes (doc 45 §16.4, Discord #bugs 2026-12-18:
 * "I see what I am supposed to be paid, but it consistently has not given
 * me any"). A run day's share is BANKED on the save, not paid: the Poké
 * reaches the wallet when the run ends. A run the player walked away from
 * pays at ×1.0 once its bank is `staleBankDays` game days old, and that
 * check used to run only inside another day's settle, so a player who
 * stopped cooking never got it. Walking in pays it now.
 *
 * Over the REAL `RestaurantRecordsService` and a save played by hand.
 */

const MENU = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];
const STALE_DAYS = BALANCE.restaurant.run.staleBankDays;

function harness() {
    let money = 0;
    let town: Record<string, unknown> = {};
    const now = { at: new Date('2026-12-10T17:00:00Z') };
    const save = {
        getTownRecords: vi.fn(async () => town),
        earnMoney: vi.fn(async (amount: number) => (money += amount)),
        mutateTownRecords: vi.fn(
            async <T>(fn: (current: Record<string, unknown>) => { patch: Record<string, unknown>; result: T }) => {
                const { patch, result } = fn(town);
                town = { ...town, ...patch };
                return result;
            },
        ),
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: save },
            { provide: ServerClock, useValue: { now: () => now.at } },
            { provide: ItemGrantService, useValue: { grant: vi.fn(async () => 'bag') } },
            { provide: StoryStateService, useValue: {} },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
        ],
    });
    return {
        records: TestBed.inject(RestaurantRecordsService),
        save,
        now,
        money: () => money,
        record: () => restaurantRecordOf(town['restaurant']),
    };
}

/** Day `day` of run `rn1` just ended, with `takings`, the run `status` after it. */
function dayEnded(day: number, takings: number, status: 'on' | 'lost' = 'on'): KitchenState {
    const s = initKitchen({ seed: 7, blueprintId: 'diner', menu: MENU, chefs: [{ peer: 'me', species: 'Pikachu' }], run: { dishes: MENU } });
    const run = s.run!;
    const ledger = Array.from({ length: day }, (_, i) => ({ ...(run.ledger[0] ?? {}), day: i + 1, takings, stars: 1 }));
    return {
        ...s,
        phase: 'ended',
        score: { ...s.score, takings, stars: 1 },
        run: { ...run, id: 'rn1', day, status, ledger: ledger as typeof run.ledger },
    };
}

describe('the café run’s pay (doc 45 §16.4)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('banks a run day’s share on the save, and pays nothing into the wallet yet', async () => {
        const h = harness();
        const payout = await h.records.settle(dayEnded(1, 400), 'unused');
        expect(payout.share).toBeGreaterThan(0);
        expect(payout.paid).toBe(0);
        expect(payout.bank).toBe(payout.share);
        expect(h.save.earnMoney).not.toHaveBeenCalled();
        expect(h.record().bank).toEqual([expect.objectContaining({ runId: 'rn1', days: [{ day: 1, share: payout.share }] })]);
    });

    it('pays the bank when the run ends (a lost day)', async () => {
        const h = harness();
        const first = await h.records.settle(dayEnded(1, 400), 'unused');
        const end = await h.records.settle(dayEnded(2, 400, 'lost'), 'unused');
        expect(end.run?.banked).toBe(first.share + end.share);
        expect(end.paid).toBe(end.run?.pay);
        expect(h.money()).toBe(end.run?.pay);
        expect(h.record().bank).toEqual([]);
    });

    it('walking in pays a walked-away bank once it is old enough, once, and leaves a young one for the run’s end', async () => {
        const h = harness();
        const day = await h.records.settle(dayEnded(1, 400), 'unused');
        // Save & leave, and back the next day: still the run's to pay.
        h.now.at = new Date('2026-12-11T17:00:00Z');
        expect(await h.records.payWalkedAwayBanks()).toBe(0);
        expect(h.save.earnMoney).not.toHaveBeenCalled();
        expect(h.record().bank).toHaveLength(1);
        // A week of game days without cooking: Spinda pays it at ×1.0.
        h.now.at = new Date(Date.parse('2026-12-10T17:00:00Z') + STALE_DAYS * 86_400_000);
        expect(await h.records.payWalkedAwayBanks()).toBe(day.share);
        expect(h.money()).toBe(day.share);
        expect(h.record().bank).toEqual([]);
        // A second walk-in finds nothing left to pay.
        expect(await h.records.payWalkedAwayBanks()).toBe(0);
        expect(h.money()).toBe(day.share);
    });
});
