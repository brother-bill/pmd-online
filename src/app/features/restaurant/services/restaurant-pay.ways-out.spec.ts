import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { BALANCE } from '../../../shared/config/balance.config';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DatabaseService, saveCollections } from '../../../core/services/database/database.service';
import { validatedSaveStorage } from '../../../core/services/database/save-validation';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { SaveService, owedPokeFlag } from '../../../core/services/save/save.service';
import { writeSaveOwner } from '../../../core/services/sync/save-owner';
import { StoryStateService } from '../../story/services/story-state.service';
import { restaurantRecordOf } from '../lib/economy/restaurant-records';
import { initKitchen, type KitchenState } from '../lib/kitchen/kitchen-machine';
import { checkpointOf, runSeedOf } from '../lib/kitchen/kitchen-run';
import { UNRECORDED_DAYS_KEY } from './unrecorded-days';
import { RestaurantRecordsService } from './restaurant-records.service';

/**
 * Every way out of the café, and where its Poké is afterwards (doc 45 §16.4;
 * owner, 2026-12-24: "The spinda cafe minigames should pay out after every
 * day"). Over the REAL `RestaurantRecordsService` and `SaveService` on an
 * in-memory save, so "the wallet" is the profile's carried `money`, what the
 * shops spend, and a reload is a new pair of services over the same save.
 */

addRxPlugin(RxDBMigrationSchemaPlugin);

const RUN = BALANCE.restaurant.run;
const MENU = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];
const DAY_ONE = new Date('2026-12-10T17:00:00Z');
let opened: RxDatabase | undefined;

async function cafe() {
    opened = await createRxDatabase({
        name: `cafe_pay_${randomToken(10)}`, storage: validatedSaveStorage(getRxStorageMemory()), multiInstance: false,
    });
    await opened.addCollections(saveCollections({ info: () => {} }));
    const now = { at: DAY_ONE };
    let save!: SaveService;
    let records!: RestaurantRecordsService;
    /** A reload: nothing in memory survives, the save does. */
    const reload = () => {
        TestBed.resetTestingModule();
        const db = Object.assign(Object.create(DatabaseService.prototype), {
            database: opened, ready: Promise.resolve(), saveEpoch: signal(0), saveOperations: Promise.resolve(),
        }) as DatabaseService;
        TestBed.configureTestingModule({
            providers: [
                { provide: DatabaseService, useValue: db },
                { provide: ServerClock, useValue: { now: () => now.at } },
                { provide: ItemGrantService, useValue: { grant: async () => 'bag' } },
                { provide: StoryStateService, useValue: {} },
                { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            ],
        });
        save = TestBed.inject(SaveService);
        records = TestBed.inject(RestaurantRecordsService);
    };
    reload();
    await save.updateProfile({ money: 0 });
    return {
        reload,
        now,
        get records() { return records; },
        wallet: async () => (await save.getProfile()).money,
        flags: async () => (await save.getProfile()).storyFlags,
        record: async () => restaurantRecordOf((await save.getTownRecords()).restaurant),
        store: async (restaurant: unknown) => save.updateTownRecords({ restaurant: restaurant as never }),
        setFlag: async (flag: string) => save.setStoryFlag(flag, true),
        /** Every write to the town ledger fails until the next reload: a save the browser closed. */
        breakSave: () =>
            vi.spyOn(save as unknown as { mutateTownRecords: () => Promise<unknown> }, 'mutateTownRecords')
                .mockRejectedValue(new Error('closed')),
        /** The next write to the profile (where the wallet is) fails, as a tab closed on it would. */
        loseNextCredit: () =>
            vi.spyOn(save as unknown as { mutateProfile: () => Promise<unknown> }, 'mutateProfile')
                .mockRejectedValueOnce(new Error('closed')),
    };
}

const NEW_RUN = initKitchen({ seed: 7, blueprintId: 'diner', menu: MENU, chefs: [{ peer: 'me', species: 'Pikachu' }], run: { dishes: MENU } });

function ledger(days: number, takings: number): NonNullable<KitchenState['run']>['ledger'] {
    return Array.from({ length: days }, (_, i) => ({ day: i + 1, takings, served: 5, lost: 0, limit: 4, stars: 1, mods: [] }));
}

/** Day `day` of run `id` just closed on `takings`, the run `status` after it. */
function closed(day: number, takings: number, status: 'on' | 'lost' | 'complete' = 'on', id = 'rn1'): KitchenState {
    return {
        ...NEW_RUN,
        phase: 'ended',
        score: { ...NEW_RUN.score, takings, stars: 1 },
        run: { ...NEW_RUN.run!, id, seed: runSeedOf(id), day, status, ledger: ledger(day, takings) },
    };
}

/** *Close the café* in the planning after `days` days. */
function retired(days: number, takings: number, id = 'rn1'): KitchenState {
    return { ...NEW_RUN, phase: 'over', run: { ...NEW_RUN.run!, id, seed: runSeedOf(id), day: days + 1, status: 'retired', ledger: ledger(days, takings) } };
}

describe('every way out of the café, and where its Poké is', () => {
    afterEach(async () => {
        TestBed.resetTestingModule();
        await opened?.remove();
        opened = undefined;
    });

    it('a run day is in the wallet when it closes: leaving by the door, on the results or in planning, loses nothing', async () => {
        const c = await cafe();
        await c.records.settle(closed(1, 400), 'unused');
        expect(await c.wallet()).toBe(400);
    });

    it('a reload on the results: paid, and looking again pays nothing more', async () => {
        const c = await cafe();
        await c.records.settle(closed(1, 400), 'unused');
        c.reload();
        const again = await c.records.settle(closed(1, 400), 'unused');
        expect(again).toMatchObject({ fresh: false, paid: 0 });
        expect(await c.wallet()).toBe(400);
    });

    it('starting a new run: the old one is already in the wallet before the new one’s first day closes', async () => {
        const c = await cafe();
        await c.records.settle(closed(1, 400), 'unused');
        await c.records.settle(closed(2, 400), 'unused');
        c.reload();
        await c.records.payOwed();
        expect(await c.wallet()).toBe(800);
    });

    it('Close the café: the days served are in the wallet already, and closing never pays them again', async () => {
        const c = await cafe();
        for (const day of [1, 2, 3]) await c.records.settle(closed(day, 400), 'unused');
        const before = await c.wallet();
        expect(before).toBe(1200);
        await c.records.settleRetired(retired(3, 400));
        await c.records.settleRetired(retired(3, 400));
        expect(await c.wallet()).toBe(before);
    });

    it('losing a day pays that day too', async () => {
        const c = await cafe();
        await c.records.settle(closed(1, 400), 'unused');
        await c.records.settle(closed(2, 400, 'lost'), 'unused');
        expect(await c.wallet()).toBe(800);
    });

    it('day 10: the end pays the completion bonus and nothing of the base again', async () => {
        const c = await cafe();
        for (let day = 1; day <= 9; day++) await c.records.settle(closed(day, 200), 'unused');
        expect(await c.wallet()).toBe(1800);
        const end = await c.records.settle(closed(10, 200, 'complete'), 'unused');
        expect(await c.wallet()).toBe(Math.round(2000 * RUN.completeMult));
        expect(end.paid).toBe(Math.round(2000 * RUN.completeMult) - 1800);
    });

    it('resuming a checkpoint and closing at once: the run is over and off the Continue row, and pays nothing twice', async () => {
        const c = await cafe();
        await c.records.settle(closed(1, 400), 'unused');
        const planning = checkpointOf(
            { ...NEW_RUN, phase: 'planning', run: { ...NEW_RUN.run!, id: 'rn1', day: 2, status: 'on', ledger: ledger(1, 400) } },
            { savedAt: 1, palette: { tileset: 't', variant: 'v' } },
        );
        await c.records.saveCheckpoint(planning!);
        // Another run's day in between.
        await c.records.settle(closed(1, 100, 'on', 'rn2'), 'unused');
        const before = await c.wallet();
        await c.records.settleRetired(retired(1, 400));
        expect(await c.wallet()).toBe(before);
        expect((await c.record()).runs).toEqual([]);
    });

    it('a run left early has nothing more to pay, however long it is left', async () => {
        const c = await cafe();
        await c.records.settle(closed(1, 400), 'unused');
        c.now.at = new Date(DAY_ONE.getTime() + 30 * 86_400_000);
        expect(await c.records.payOwed()).toBe(0);
        expect((await c.records.settle(closed(1, 100, 'on', 'rn2'), 'unused')).stale).toBe(0);
        expect(await c.wallet()).toBe(500);
    });

    it('ten days come to ×1.2 of every share, however slowly they are played and whatever is played between', async () => {
        const c = await cafe();
        for (let day = 1; day <= 10; day++) {
            c.now.at = new Date(DAY_ONE.getTime() + day * 3 * 86_400_000);
            await c.records.settle(closed(day, 200, day === 10 ? 'complete' : 'on'), 'unused');
            if (day === 5) await c.records.settle(closed(1, 100, 'lost', 'rn2'), 'unused');
        }
        expect(await c.wallet()).toBe(2400 + 100);
    });

    it('the save cannot be written as the day closes: late, never “already paid”, and paid once on the next walk in', async () => {
        const c = await cafe();
        c.breakSave();
        const day = await c.records.settle(closed(1, 400), 'unused');
        expect(day).toMatchObject({ fresh: true, late: true, paid: 400, share: 400, starItem: null });
        // Still closed on the next walk in: nothing is paid, and nothing is forgotten.
        await expect(c.records.payOwed()).rejects.toThrow('closed');
        expect(await c.wallet()).toBe(0);
        c.reload();
        expect(await c.records.payOwed()).toBe(400);
        expect(await c.wallet()).toBe(400);
        expect(await c.records.payOwed()).toBe(0);
        expect((await c.record()).paidServices).toEqual(['rn1:1']);
        expect(localStorage.getItem(UNRECORDED_DAYS_KEY)).toBeNull();
    });

    it('two days on a save that comes back between them: the next closed day settles the first', async () => {
        const c = await cafe();
        c.breakSave();
        await c.records.settle(closed(1, 400), 'unused');
        c.reload();
        const second = await c.records.settle(closed(2, 300), 'unused');
        expect(second).toMatchObject({ paid: 300, runTotal: 700 });
        expect(await c.wallet()).toBe(700);
    });

    it('a device that will not store the day either still pays it while the tab is open', async () => {
        const c = await cafe();
        const broken = c.breakSave();
        const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
        await c.records.settle(closed(1, 400), 'unused');
        full.mockRestore();
        broken.mockRestore();
        expect(await c.records.payOwed()).toBe(400);
        expect(await c.records.payOwed()).toBe(0);
        expect(await c.wallet()).toBe(400);
    });

    it('a day kept for one account’s save is not paid into another’s', async () => {
        const c = await cafe();
        writeSaveOwner(1);
        c.breakSave();
        await c.records.settle(closed(1, 400), 'unused');
        c.reload();
        writeSaveOwner(2);
        expect(await c.records.payOwed()).toBe(0);
        writeSaveOwner(1);
        expect(await c.records.payOwed()).toBe(400);
    });

    it('a one-day service pays when it closes', async () => {
        const c = await cafe();
        const state: KitchenState = { ...closed(1, 400), run: undefined };
        expect((await c.records.settle(state, 'ck1')).paid).toBe(400);
        expect(await c.wallet()).toBe(400);
    });

    it('the daily budget used up: half pay, in the wallet the same way', async () => {
        const c = await cafe();
        await c.records.settle({ ...closed(1, RUN.fullPayPokePerDay), run: undefined }, 'ck1');
        const before = await c.wallet();
        const day = await c.records.settle(closed(1, 400), 'unused');
        expect(day).toMatchObject({ share: 200, capped: 200 });
        expect((await c.wallet()) - before).toBe(200);
    });

    it('the ledger written and the credit then failing: the Poké is there on the next walk in, once', async () => {
        const c = await cafe();
        c.loseNextCredit();
        const day = await c.records.settle({ ...closed(1, 400), run: undefined }, 'ck1');
        expect(day).toMatchObject({ paid: 400, late: true });
        expect(await c.wallet()).toBe(0);
        c.reload();
        expect(await c.records.payOwed()).toBe(400);
        expect(await c.wallet()).toBe(400);
        expect(await c.records.payOwed()).toBe(0);
        expect(await c.wallet()).toBe(400);
    });

    it('a tab closed after the credit but before the ledger is cleared: the receipt stops a second payment, then goes', async () => {
        const c = await cafe();
        const day = { ...closed(1, 400), run: undefined };
        await c.records.settle(day, 'ck1');
        // The state such a tab leaves: the Poké and its receipt in the profile, the row still owed.
        await c.store({ ...(await c.record()), owed: [{ id: 'x1', amount: 400 }] });
        await c.setFlag(owedPokeFlag('x1'));
        c.reload();
        expect(await c.records.payOwed()).toBe(0);
        expect(await c.wallet()).toBe(400);
        expect((await c.record()).owed).toEqual([]);
        expect(await c.flags()).toEqual({});
    });

    it('an old bank, however young, pays in full once on walking in', async () => {
        const c = await cafe();
        await c.store({ v: 1, xp: 3, dishes: [], blueprints: [], best: {}, paidServices: ['rnOld:1', 'rnOld:2'],
            bank: [{ runId: 'rnOld', since: '2026-12-10', days: [{ day: 1, share: 400 }, { day: 2, share: 350 }] }] });
        expect(await c.records.payOwed()).toBe(750);
        expect(await c.wallet()).toBe(750);
        c.reload();
        expect(await c.records.payOwed()).toBe(0);
        expect(await c.wallet()).toBe(750);
        // The run goes on, and finishing it adds the bonus on those days and never their base again.
        const end = await c.records.settle(closed(10, 100, 'complete', 'rnOld'), 'unused');
        expect(end.run?.total).toBe(Math.round(850 * RUN.completeMult));
        expect(await c.wallet()).toBe(Math.round(850 * RUN.completeMult));
    });
});
