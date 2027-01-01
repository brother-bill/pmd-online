import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { PAGE_DIED, stopAtWrite } from '../../../../../testing/stop-at-write';
import { useBagLimits } from '../../../../../testing/bag-limits-switch';
import { provideFakeAuthSession } from '../../../../../testing/fake-auth-session';
import { provideFakePmdSave } from '../../../../../testing/fake-pmd-save';
import { PIT_ID } from '../../../../shared/config/pit-config';
import { PAGE_RELOAD } from '../../../../shared/lib/page/page-reload';
import { rankForRp } from '../../../../shared/lib/rank/rank-engine';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DatabaseService, type PmdPitPartyMember, type PmdRunState } from '../../../../core/services/database/database.service';
import type { FakeCollection as WritableCollection } from '../../../../core/services/database/database.testing';
import { ownHandItems } from '../../../../core/services/save/parked-hands';
import { SaveService } from '../../../../core/services/save/save.service';
import { bagWayHome, parkedRunItemsFlag, suspendedRunKey } from '../../../../core/services/save/suspended-runs';
import { FakeCollection, FakeDatabaseService } from '../../../../core/services/sync/restore-db.testing';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { returnParkedGoods } from './parked-run-guard';

/**
 * A cloud save built while a finished run's bag is on its way home holds every
 * copy once, and a device that restores it ends with every copy once.
 *
 * The page "dies" before each write of a return in turn. `buildSaveBlob`
 * then cannot finish the return first, as it does on a healthy page, and
 * builds the save from what is down. The real `SyncService` and `SaveService`
 * on both devices.
 */
type Bag = Record<string, number>;
type Way = 'clear' | 'collapse' | 'guard';

const DUNGEON = 'sky-tower';
const SEED = 4242;
/** What the run was parked with, and what the clear brings home beside it. */
const PARKED: PmdRunState['inventory'] = [
    { itemKey: 'oran_berry', count: 3 },
    { itemKey: 'gold_ribbon', count: 1, sticky: true },
    { itemKey: 'gold_ribbon', count: 2 },
    { itemKey: 'apple_red', count: 2 },
];
const PARKED_BAG: Bag = { oran_berry: 3, gold_ribbon: 3, apple_red: 2 };
const LEFT_BY_COLLAPSE: Bag = { oran_berry: 1, apple_red: 1 };
const CLEARED_BAG: Bag = { ...PARKED_BAG, joy_ribbon: 2 };
const AT_HOME: Bag = { oran_berry: 5 };

const sum = (...bags: Bag[]): Bag => {
    const all: Bag = {};
    for (const bag of bags) for (const [itemId, qty] of Object.entries(bag)) if (qty > 0) all[itemId] = (all[itemId] ?? 0) + qty;
    return all;
};
const homeOf = (rows: readonly { itemId: string; qty: number; lockedQty?: number }[]): Bag =>
    sum(...rows.map(({ itemId, qty, lockedQty = 0 }) => ({ [itemId]: qty + lockedQty })));
const runBag = (runs: readonly PmdRunState[]): Bag =>
    sum(...runs.flatMap(run => [...run.inventory.map(({ itemKey, count }) => ({ [itemKey]: count })), ...ownHandItems(run).map(itemId => ({ [itemId]: 1 }))]));
const without = (bag: Bag, other: Bag): Bag => sum(Object.fromEntries(Object.entries(bag).map(([itemId, qty]) => [itemId, qty - (other[itemId] ?? 0)])));

/** One page over a device's database. */
function open(db: FakeDatabaseService): { save: SaveService; sync: SyncService } {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            provideRouter([]),
            ...provideFakeAuthSession({ user: null, refreshStatus: 401 }),
            ...provideFakePmdSave(() => ({ status: 200, body: {} })),
            { provide: PAGE_RELOAD, useValue: vi.fn() },
            { provide: DatabaseService, useValue: db },
        ],
    });
    vi.spyOn(TestBed.inject(CrashReportService), 'reportRejection').mockReturnValue(() => undefined);
    return { save: TestBed.inject(SaveService), sync: TestBed.inject(SyncService) };
}

function device() {
    const db = new FakeDatabaseService();
    db.extras['pmdTownRecords'] = new FakeCollection('id');
    return db;
}

const rows = <T>(db: FakeDatabaseService, name: string) => db.store[name].rows as unknown as T[];
const homeRows = (db: FakeDatabaseService) => [...rows<{ itemId: string; qty: number }>(db, 'pmdBag'), ...rows<{ itemId: string; qty: number }>(db, 'pmdStorage')];
const owedBy = (db: FakeDatabaseService): Bag =>
    homeOf(rows<{ itemId: string; qty: number; status: string }>(db, 'pmdPendingGrants').filter(row => row.status !== 'settled'));
const everything = (db: FakeDatabaseService) => JSON.stringify(Object.entries(db.store).map(([name, collection]) => [name, collection.rows]));

interface Stage {
    way: Way;
    /** One free bag slot and room for one more item in storage. */
    tight?: boolean;
    pitParty?: PmdPitPartyMember[];
}

/** The device with the run parked and its home as it stands, and a page that can die. */
async function stage({ tight = false, pitParty }: Stage) {
    const db = device();
    const { save, sync } = open(db);
    await save.updateProfile({ teamName: 'Team', quizCompletedAt: '2026-11-01T10:00:00.000Z', money: 1000 });
    await db.getProgress();
    for (const [itemId, qty] of Object.entries(AT_HOME)) await save.addToBag(itemId, qty);
    if (tight) {
        const tier = rankForRp(0);
        for (let i = 1; i < tier.bagSlots - 1; i++) await db.store['pmdBag'].insert({ itemId: `filler_${i}`, qty: 1 });
        await db.store['pmdStorage'].insert({ itemId: 'rubble', qty: tier.storageCap - 1 });
    }
    await db.saveRunState({
        dungeonId: pitParty ? PIT_ID : DUNGEON, runSeed: SEED, floorNumber: 12, belly: 61, inventory: PARKED, status: 'active', rescueJobId: null,
        money: 250, ...(pitParty ? { mode: 'pit' as const, pitParty } : {}),
    });
    const parked = rows<PmdRunState>(db, 'pmdRunState')[0];
    const before = homeOf(homeRows(db));
    const page = stopAtWrite(['pmdBag', 'pmdStorage', 'pmdProfile', 'pmdPendingGrants', 'pmdRunState']
        .map(name => db.store[name] as unknown as WritableCollection<Record<string, unknown>>));
    return { db, save, sync, page, parked: structuredClone(parked), before };
}

/** What the run hands over at its end. */
const handedOver = (way: Way): Bag => (way === 'clear' ? CLEARED_BAG : way === 'collapse' ? LEFT_BY_COLLAPSE : PARKED_BAG);

async function bringHome(save: SaveService, db: FakeDatabaseService, parked: PmdRunState, way: Way): Promise<void> {
    if (way === 'guard') {
        await returnParkedGoods(parked, {
            returnParkedItems: state => save.returnParkedItems(state, 'bag'),
            creditParkedRunMoney: state => save.creditParkedRunMoney(state),
            clearRunState: id => db.clearRunState(id),
        });
        return;
    }
    await save.settleRunBag(
        parked,
        Object.entries(handedOver(way)).map(([itemId, qty]) => ({ itemId, qty, ...(way === 'clear' && itemId === 'gold_ribbon' ? { stickyQty: 1 } : {}) })),
        { to: way === 'collapse' ? 'storage' : 'bag', round: 1, pay: { money: 250, stolenValue: 0 } },
    );
}

interface Point {
    at: string;
    stopped: boolean;
    first: Awaited<ReturnType<typeof stage>>;
    blob: PmdSaveBlob;
    /** The uploaded runs. */
    runs: PmdRunState[];
    /** Every copy there is at this point: the run's old bag until it was settled, then what it handed over. */
    all: Bag;
}

/** Stop the return before each of its writes, and build the save each time. */
async function atEveryWrite(options: Stage, check: (point: Point) => Promise<void> | void): Promise<number> {
    for (let write = 1; ; write++) {
        const first = await stage(options);
        first.page.dieAt(write);
        await bringHome(first.save, first.db, first.parked, options.way).catch((error: unknown) => expect(error).toBe(PAGE_DIED));
        const stopped = first.page.died();
        const local = everything(first.db);
        const row = rows<PmdRunState>(first.db, 'pmdRunState').at(0);
        const settled = options.way === 'guard' || row?.updatedAt !== first.parked.updatedAt;

        const blob = JSON.parse(JSON.stringify(await first.sync.buildSaveBlob())) as PmdSaveBlob;
        const at = `${options.way}, stopped at write ${write}`;
        expect(everything(first.db), `${at}: the device's own save is not touched`).toBe(local);
        await check({
            at, stopped, first, blob, runs: blob.suspendedRuns as PmdRunState[],
            all: sum(first.before, settled ? handedOver(options.way) : PARKED_BAG, runBag([{ ...first.parked, inventory: [] }])),
        });
        if (!stopped) return write;
    }
}

/** Every copy on a second device that took this save and went into town. */
async function restoredElsewhere(blob: PmdSaveBlob): Promise<Bag> {
    const db = device();
    const { save } = open(db);
    await save.importBlob(blob);
    await save.finishBagReturns();
    const { storyFlags } = await save.getProfile();
    const runs = rows<PmdRunState>(db, 'pmdRunState');
    expect(runs.filter(run => bagWayHome(storyFlags, run) !== null)).toEqual([]);
    expect(homeRows(db).flatMap(row => Object.keys((row as { tutorialSkipReceipts?: object }).tutorialSkipReceipts ?? {}))).toEqual([]);
    return sum(homeOf(homeRows(db)), owedBy(db), runBag(runs));
}

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
});
afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    localStorage.clear();
    sessionStorage.clear();
});

describe.each([false, true])('the cloud save of a bag on its way home (bag limits %s)', limitsOn => {
    useBagLimits(limitsOn);

    describe.each<Way>(['clear', 'collapse', 'guard'])('%s', way => {
        it.each([false, true])('holds every copy once at every write of the return, here and restored (home nearly full: %s)', async tight => {
            let owedInTheRun = 0;
            const writes = await atEveryWrite({ way, tight }, async ({ at, first, blob, runs, all }) => {
                if (runs.length > 0 && Object.keys(owedBy(first.db)).length > 0) owedInTheRun++;
                // With the row gone, what had no room is on this device's grant ledger alone
                const ledgerOnly = runs.length === 0 ? owedBy(first.db) : {};
                const uploaded = sum(homeOf(blob.bag), homeOf(blob.storage ?? []), runBag(runs));
                expect(uploaded, `${at}: the uploaded copy`).toEqual(without(all, ledgerOnly));
                expect(await restoredElsewhere(blob), `${at}: restored`).toEqual(without(all, ledgerOnly));
            });
            expect(writes).toBeGreaterThan(6);
            // A collapse locks what has no room in storage, and owes nothing
            expect(owedInTheRun > 0).toBe(tight && way !== 'collapse');
        });

        it('an item that landed and was used up since is home too', async () => {
            await atEveryWrite({ way }, async ({ at, first, runs, all }) => {
                const landed = rows<{ itemId: string; tutorialSkipReceipts?: object }>(first.db, 'pmdBag').some(row => row.itemId === 'apple_red' && row.tutorialSkipReceipts);
                if (!landed || runs.length === 0) return;
                first.page.revive();
                await first.save.removeFromBag('apple_red', all['apple_red']);
                first.page.dieAt(1);
                const blob = await first.sync.buildSaveBlob();
                expect(runBag(blob.suspendedRuns as PmdRunState[])['apple_red'], at).toBeUndefined();
                expect(blob.bag.some(row => row.itemId === 'apple_red'), at).toBe(false);
            });
        });

        it('is finished on this device as before: every copy once, whatever was uploaded', async () => {
            await atEveryWrite({ way, tight: true }, async ({ at, first, all }) => {
                first.page.revive();
                const { save } = open(first.db);
                await save.finishBagReturns();
                expect(sum(homeOf(homeRows(first.db)), owedBy(first.db), runBag(rows(first.db, 'pmdRunState'))), at).toEqual(all);
            });
        });
    });

    it.each<Way>(['clear', 'guard'])('what the Pit\'s copies held of their own is once in it too (%s)', async way => {
        const copy = (over: Partial<PmdPitPartyMember>): PmdPitPartyMember =>
            ({ rosterId: 'released', species: 'Eevee', dexNo: 133, level: 9, xp: 1, moves: ['Tackle'], heldItem: 'apple_red', handOwn: true, ...over });
        const pitParty = [copy({ fallenHands: ['apple_red', 'power_band'] }), copy({ rosterId: 'other', heldItem: 'power_band' })];
        await atEveryWrite({ way, pitParty }, async ({ at, blob, runs, all }) => {
            expect(sum(homeOf(blob.bag), homeOf(blob.storage ?? []), runBag(runs)), at).toEqual(all);
            expect(await restoredElsewhere(blob), `${at}: restored`).toEqual(all);
        });
    });

    it('the save restored over this device\'s own brings home what is missing, and no more', async () => {
        await atEveryWrite({ way: 'clear', tight: true }, async ({ at, first, blob, all }) => {
            first.page.revive();
            const { save } = open(first.db);
            await save.importBlob(blob);
            await save.finishBagReturns();
            expect(sum(homeOf(homeRows(first.db)), owedBy(first.db), runBag(rows(first.db, 'pmdRunState'))), at).toEqual(all);
        });
    });

    /**
     * KNOWN GAP (doc 09, "What a cloud save does not know of items on their
     * way home"): nothing failed here. The run is over, its row is deleted,
     * and what had no room is on this device's grant ledger alone.
     */
    it.fails.each<Way>(['clear', 'guard'])('what had no room at home comes with the save to another device (%s)', async way => {
        const first = await stage({ way, tight: true });
        await bringHome(first.save, first.db, first.parked, way);
        const blob = JSON.parse(JSON.stringify(await first.sync.buildSaveBlob())) as PmdSaveBlob;
        expect(await restoredElsewhere(blob)).toEqual(sum(first.before, handedOver(way)));
    });

    describe.each<Way>(['clear', 'collapse', 'guard'])('"Use the cloud save" on this device (%s)', way => {
        /** The save taken back, runs merged, by a device that was told of the runs in `heard`. */
        async function takenBack(db: FakeDatabaseService, blob: PmdSaveBlob, heard: readonly string[]): Promise<Bag> {
            const { save } = open(db);
            await save.importBlob(blob, { keepSuspendedRuns: true, acceptedRuns: new Set(heard) });
            expect(rows(db, 'pmdRunState')).toHaveLength((blob.suspendedRuns as PmdRunState[]).length);
            await save.finishBagReturns();
            return sum(homeOf(homeRows(db)), owedBy(db), runBag(rows(db, 'pmdRunState')));
        }

        it.each([false, true])('brings every copy once, though the device never heard it was stored (home nearly full: %s)', async tight => {
            await atEveryWrite({ way, tight }, async ({ at, first, blob, all }) => {
                first.page.revive();
                expect(await takenBack(first.db, blob, []), at).toEqual(all);
            });
        });

        it.each([false, true])('and once the device has put the rest away itself, with what had no room owed (heard: %s)', async heard => {
            await atEveryWrite({ way, tight: true }, async ({ at, first, blob, runs, all }) => {
                first.page.revive();
                await open(first.db).save.finishBagReturns();
                // A run that was over when the save was built left what it is owed on this device alone
                expect(await takenBack(first.db, blob, heard ? runs.map(suspendedRunKey) : []), at).toEqual(all);
            });
        });
    });

    it('a save from a build that left what is owed out of it does not take it off this device', async () => {
        await atEveryWrite({ way: 'guard', tight: true }, async ({ at, first, blob, all }) => {
            const [row] = rows<PmdRunState>(first.db, 'pmdRunState');
            const { storyFlags } = rows<{ storyFlags: Record<string, boolean> }>(first.db, 'pmdProfile')[0];
            if (!row || !storyFlags[parkedRunItemsFlag(row)]) return;
            first.page.revive();
            const before = { ...blob, profile: { ...blob.profile, storyFlags }, suspendedRuns: [JSON.parse(JSON.stringify(row))] };
            const { save } = open(first.db);
            await save.importBlob(before, { keepSuspendedRuns: true });
            await save.finishBagReturns();
            expect(sum(homeOf(homeRows(first.db)), owedBy(first.db)), at).toEqual(all);
        });
    });
});
