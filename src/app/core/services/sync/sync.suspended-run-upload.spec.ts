import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PmdSaveBlobSchema, SuspendedRunStateSchema } from '@singularity/pmd-contracts';
import type { PmdSaveBlob, SuspendedRunRecord, SuspendedRunState } from '@singularity/pmd-contracts';
import { DatabaseService, type PmdRunState } from '../database/database.service';
import { RunStateCleared } from '../database/run-state-cleared';
import { SaveService } from '../save/save.service';
import { LAST_USER_HINT_KEY, PmdAuthService } from '../auth/pmd-auth.service';
import { startPmdAuth } from '../auth/pmd-auth.providers';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { SAVE_SYNC } from '../../../shared/config/balance.config';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../testing/fake-auth-session';
import { provideFakePmdSave, type SaveApiRequest } from '../../../../testing/fake-pmd-save';
import type { PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { FakeCollection, FakeDatabaseService } from './restore-db.testing';
import { writeSaveOwner } from './save-owner';
import { RUN_IN_PLAY } from './run-in-play';
import { SyncService } from './sync.service';

/**
 * Rest and leave uploads the run beside the save (#6247, owner 2026-12-09):
 * ONE full save plus the suspended run (floor, belly, loot, bag), retried
 * until it lands, and nothing during floor play. The next load on any device
 * takes the run from the server copy when the device has none, before any
 * cloud-sync prompt can be raised, so the expedition board offers to rejoin
 * it with its bag.
 *
 * Over the real `SyncService` and `SaveService` (an in-memory database per
 * device, `restore-db.testing.ts`), the real cookie session, and a fake
 * api-time that keeps the save AND the suspended run per account, as api-time
 * #834 does: a PUT carrying `suspendedRun` stores it and answers the record,
 * a GET answers it (or null), and `DELETE /pmd/save/suspended-run` forgets it.
 * Two devices are two databases and two localStorages over one cloud.
 */

const A = { id: 696, email: 'a@example.com' };

const CLOUD_AT = '2099-01-01T00:00:00.000Z';

/** What Rest and leave parks for Sky Tower: floor, belly, the run's bag, its Poké. */
const SKY_TOWER: Omit<PmdRunState, 'id' | 'updatedAt'> = {
    dungeonId: 'sky-tower',
    runSeed: 4242,
    floorNumber: 12,
    belly: 61,
    inventory: [
        { itemKey: 'oran-berry', count: 6 },
        { itemKey: 'reviver-seed', count: 2 },
        { itemKey: 'gold-ribbon', count: 1 },
    ],
    party: [{ rosterId: 'leader', hp: 40, maxHp: 52, pp: [10, 12] }],
    turnCount: 812,
    turnsOnFloor: 40,
    status: 'active',
    rescueJobId: null,
    lootedTiles: ['3,4', '8,9'],
    money: 1250,
};

/** The bag Sky Tower was entered with: the run's loot is the rest. */
const ENTRY = [
    { itemId: 'oran-berry', qty: 4 },
    { itemId: 'gold-ribbon', qty: 1 },
];

interface Call {
    method: string;
    url: string;
    as: number | null;
    body: Record<string, unknown> | null;
}

/** One browser: its database and its localStorage. */
interface Device {
    db: FakeDatabaseService;
    storage: Map<string, string>;
}

describe('SyncService: Rest and leave keeps the run on the server (#6247)', () => {
    let server: FakeAuthServer;
    let clouds: Map<number, PmdSaveBlob | null>;
    let runs: Map<number, SuspendedRunRecord>;
    let calls: Call[];
    let putStatuses: number[];
    let deleteStatuses: number[];
    let playing: boolean;
    let device: Device;

    const json = (status: number, body: unknown): PmdApiAnswer => ({ status, body });
    const puts = () => calls.filter(call => call.method === 'PUT');
    const deletes = () => calls.filter(call => call.method === 'DELETE');

    function serve({ method, url, body }: SaveApiRequest): PmdApiAnswer {
        if (!url.includes('/pmd/save')) return json(200, {});
        const as = server.user?.id ?? null;
        calls.push({ method, url, as, body: (body as Record<string, unknown> | null) ?? null });
        if (as === null) return json(401, {});
        if (method === 'GET') return json(200, { blob: clouds.get(as) ?? null, suspendedRun: runs.get(as) ?? null });
        if (method === 'DELETE') {
            const status = deleteStatuses.shift();
            if (status !== undefined && status !== 200) return json(status, {});
            const cleared = runs.delete(as);
            return json(200, { slot: 1, cleared });
        }
        const status = putStatuses.shift();
        if (status !== undefined && status !== 200) return json(status, {});
        const { suspendedRun, basedOnRevision: _b, expectedAccountId: _e, ...blob } = body as Record<string, unknown>;
        clouds.set(as, blob as unknown as PmdSaveBlob);
        if (suspendedRun === undefined) return json(200, { savedAt: blob['savedAt'] });
        // api-time validates the state as the contract does.
        const state = SuspendedRunStateSchema.parse(suspendedRun);
        const record: SuspendedRunRecord = { ...state, slot: 1, storedAt: new Date().toISOString() };
        runs.set(as, record);
        return json(200, { savedAt: blob['savedAt'], suspendedRun: record });
    }

    function newDevice(): Device {
        const db = new FakeDatabaseService();
        db.extras['pmdTownRecords'] = new FakeCollection('id');
        Object.assign(db, {
            saveRunState: DatabaseService.prototype.saveRunState,
            writeRunState: (DatabaseService.prototype as unknown as { writeRunState: unknown }).writeRunState,
        });
        return { db, storage: new Map() };
    }

    /** Switch browsers: this device's localStorage is the one the page sees. */
    function use(next: Device): void {
        if (device) {
            device.storage.clear();
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i)!;
                device.storage.set(key, localStorage.getItem(key)!);
            }
        }
        localStorage.clear();
        for (const [key, value] of next.storage) localStorage.setItem(key, value);
        device = next;
    }

    /** One page load on the current device. */
    function configure(): void {
        const cleared = new RunStateCleared();
        device.db.runStateCleared = cleared;
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                ...provideFakeAuthSession(server),
                ...provideFakePmdSave(serve),
                { provide: PAGE_RELOAD, useValue: vi.fn() },
                { provide: DatabaseService, useValue: device.db },
                { provide: RunStateCleared, useValue: cleared },
                { provide: RUN_IN_PLAY, useValue: { inPlay: () => playing } },
            ],
        });
    }

    function reload(): void {
        TestBed.resetTestingModule();
        configure();
    }

    /** Close this page and open the game on `other`. */
    function openOn(other: Device): void {
        TestBed.resetTestingModule();
        use(other);
        configure();
    }

    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        server = { user: A, refreshStatus: 401 };
        clouds = new Map();
        runs = new Map();
        calls = [];
        putStatuses = [];
        deleteStatuses = [];
        playing = false;
        device = undefined as unknown as Device;
        use(newDevice());
        configure();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        localStorage.clear();
        sessionStorage.clear();
    });

    const save = () => TestBed.inject(SaveService);
    const database = () => TestBed.inject(DatabaseService);

    async function seedLocal(teamName: string, bag: Record<string, number> = {}): Promise<void> {
        await save().updateProfile({ teamName, quizCompletedAt: '2026-11-01T10:00:00.000Z' });
        const progress = await device.db.getProgress();
        await device.db.store['pmdProgress'].upsert({ ...progress, clearedIds: ['tiny-woods', 'stormy-sea', 'magma-cavern'] });
        for (const [itemId, qty] of Object.entries(bag)) await save().addToBag(itemId, qty);
    }

    function boot(): SyncService {
        localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: A.id }));
        TestBed.inject(PmdAuthService);
        TestBed.runInInjectionContext(startPmdAuth);
        return TestBed.inject(SyncService);
    }

    /** A signed-in device, synced with the cloud. */
    async function syncedDevice(): Promise<SyncService> {
        await seedLocal('Team 696', { 'cherry-berry': 1 });
        writeSaveOwner(A.id);
        const sync = boot();
        expect(await sync.settled()).toBe(true);
        await vi.waitFor(() => expect(puts().length).toBeGreaterThan(0));
        return sync;
    }

    /** Rest and leave on Sky Tower B12F: the park, then the scene's one upload. */
    async function restOnSkyTower(sync: SyncService): Promise<boolean> {
        await database().saveRunState(SKY_TOWER);
        return sync.pushSuspendedRun({ runId: 'sky-tower', entry: ENTRY });
    }

    async function parkedSkyTower(): Promise<PmdRunState | undefined> {
        return (await database().listRunStates()).find(row => row.dungeonId === 'sky-tower');
    }

    function expectSkyTower(run: PmdRunState | undefined): void {
        expect(run, 'the expedition board lists the run, so it offers to rejoin it').toBeDefined();
        expect(run!.status).toBe('active');
        expect(run!.floorNumber).toBe(12);
        expect(run!.belly).toBe(61);
        expect(run!.inventory).toEqual(SKY_TOWER.inventory);
        expect(run!.money).toBe(1250);
        expect(run!.lootedTiles).toEqual(['3,4', '8,9']);
    }

    it('Rest and leave is ONE PUT: the save and the run, floor, belly, loot and bag', async () => {
        const sync = await syncedDevice();
        const before = puts().length;

        expect(await restOnSkyTower(sync)).toBe(true);

        expect(puts()).toHaveLength(before + 1);
        const sent = puts().at(-1)!.body!['suspendedRun'] as SuspendedRunState;
        expect(sent).toMatchObject({
            dungeonId: 'sky-tower',
            floor: 12,
            belly: 61,
            bag: [
                { itemId: 'oran-berry', qty: 6 },
                { itemId: 'reviver-seed', qty: 2 },
                { itemId: 'gold-ribbon', qty: 1 },
            ],
            loot: [
                { itemId: 'oran-berry', qty: 2 },
                { itemId: 'reviver-seed', qty: 2 },
            ],
        });
        expect(runs.get(A.id)?.floor).toBe(12);
        // The next ordinary push carries no run: it was owed once, and landed.
        await save().updateProfile({ money: 5 });
        await sync.pushSnapshot();
        expect(puts().at(-1)!.body!['suspendedRun']).toBeUndefined();
    });

    it('Rest and leave, then a second device: the run comes back with its bag, and the board offers it', async () => {
        const sync = await syncedDevice();
        await restOnSkyTower(sync);

        // The iPad holds this account's save and has never seen this run.
        openOn(newDevice());
        await seedLocal('Team 696', { 'cherry-berry': 1 });
        writeSaveOwner(A.id);
        await boot().settled();

        expectSkyTower(await parkedSkyTower());
    });

    it('a second device whose save differs gets the run back BEFORE the cloud-sync prompt, which names it as kept', async () => {
        const sync = await syncedDevice();
        await restOnSkyTower(sync);
        // The cloud copy is newer than anything on the iPad.
        clouds.set(A.id, PmdSaveBlobSchema.parse({ ...clouds.get(A.id)!, savedAt: CLOUD_AT }));

        openOn(newDevice());
        await seedLocal('Team 696', { 'big-apple': 3 });
        await save().updateProfile({ money: 4242 });
        writeSaveOwner(A.id);
        const second = boot();
        expect(await second.settled(), 'two different saves: the player is asked').toBe(false);

        expect(second.conflict()?.suspendedRuns).toEqual([
            { dungeonId: 'sky-tower', floor: 12, items: 9, keptOnCloudChoice: true },
        ]);
        await second.keepServerSave();
        expectSkyTower(await parkedSkyTower());
    });

    it('a fresh install restores the save and then the run', async () => {
        const sync = await syncedDevice();
        await restOnSkyTower(sync);

        openOn(newDevice());
        const second = boot();
        await second.settled();

        expectSkyTower(await parkedSkyTower());
    });

    it('a failed upload keeps the run on the device, is retried, and the retry carries the run', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const sync = await syncedDevice();
        const before = puts().length;
        putStatuses = [503];

        expect(await restOnSkyTower(sync)).toBe(false);
        expect(runs.has(A.id)).toBe(false);
        expectSkyTower(await parkedSkyTower());

        await vi.advanceTimersByTimeAsync(SAVE_SYNC.restRetryMs[0]);
        expect(puts()).toHaveLength(before + 2);
        expect(puts().at(-1)!.body!['suspendedRun']).toMatchObject({ dungeonId: 'sky-tower', floor: 12 });
        expect(runs.get(A.id)?.floor).toBe(12);
        expectSkyTower(await parkedSkyTower());
    });

    it('every try failing, the page closed: the next load uploads it, and the run never left the device', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const sync = await syncedDevice();
        putStatuses = [503, 503, 503, 503];
        expect(await restOnSkyTower(sync)).toBe(false);
        for (const wait of SAVE_SYNC.restRetryMs) await vi.advanceTimersByTimeAsync(wait);
        vi.clearAllTimers();
        expect(runs.has(A.id)).toBe(false);
        expectSkyTower(await parkedSkyTower());

        reload();
        const next = boot();
        await next.settled();
        await vi.waitFor(() => expect(runs.get(A.id)?.floor).toBe(12));
        expectSkyTower(await parkedSkyTower());
    });

    it('nothing is uploaded during floor play: an owed run waits for the run in play to end', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const sync = await syncedDevice();
        putStatuses = [503];
        await restOnSkyTower(sync);
        const before = calls.length;

        // Back in a dungeon before the first retry is due.
        playing = true;
        await save().updateProfile({ money: 77 });
        sync.markDirty();
        await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
        expect(calls.slice(before), 'no request at all while the floor is played').toEqual([]);

        // The run ends with its own push, which carries the owed run.
        playing = false;
        expect(await sync.pushSuspendedRun()).toBe(true);
        expect(puts().at(-1)!.body!['suspendedRun']).toMatchObject({ dungeonId: 'sky-tower' });
    });

    it('a run that ends is forgotten on the server once, and no other device is offered it', async () => {
        const sync = await syncedDevice();
        await restOnSkyTower(sync);
        expect(runs.has(A.id)).toBe(true);

        // Resumed, played out and cleared: the scene clears the parked row.
        await database().clearRunState('sky-tower');
        await vi.waitFor(() => expect(deletes()).toHaveLength(1));
        expect(runs.has(A.id)).toBe(false);

        openOn(newDevice());
        boot();
        await TestBed.inject(SyncService).settled();
        expect(await parkedSkyTower()).toBeUndefined();
        expect(deletes(), 'one DELETE for the one run').toHaveLength(1);
    });

    it('a DELETE that got no answer is asked again on the next load, and the run is not put back', async () => {
        const sync = await syncedDevice();
        await restOnSkyTower(sync);
        deleteStatuses = [503];
        await database().clearRunState('sky-tower');
        await vi.waitFor(() => expect(deletes()).toHaveLength(1));
        expect(runs.has(A.id)).toBe(true);

        reload();
        await boot().settled();
        expect(deletes()).toHaveLength(2);
        expect(runs.has(A.id)).toBe(false);
        expect(await parkedSkyTower(), 'the run that ended here does not come back').toBeUndefined();
    });

    it('a copy of a run another device ended is dropped, so its bag cannot be played out twice', async () => {
        const sync = await syncedDevice();
        await restOnSkyTower(sync);
        const desktop = device;

        // The iPad takes the run, plays it out, and it is cleared there.
        openOn(newDevice());
        const ipad = boot();
        await ipad.settled();
        expectSkyTower(await parkedSkyTower());
        await database().clearRunState('sky-tower');
        await vi.waitFor(() => expect(runs.has(A.id)).toBe(false));

        // Back on the desktop: its own copy was the one the server held.
        openOn(desktop);
        await boot().settled();
        expect(await parkedSkyTower()).toBeUndefined();
    });

    it('a run on this device the server never had is kept whatever the server says', async () => {
        await syncedDevice();
        await database().saveRunState(SKY_TOWER);
        reload();
        await boot().settled();
        expectSkyTower(await parkedSkyTower());
    });
});
