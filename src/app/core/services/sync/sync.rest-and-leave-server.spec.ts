import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PmdSaveBlobSchema, SuspendedRunStateSchema } from '@singularity/pmd-contracts';
import type { PmdSaveBlob, SuspendedRunRecord, SuspendedRunState } from '@singularity/pmd-contracts';
import { DatabaseService, type PmdRunState } from '../database/database.service';
import { RunStateEvents } from '../database/run-state-events';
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
 * Rest and leave's server copy (#6247, the client half; api-time keeps it per
 * account and save slot). Rest and leave uploads ONE full save with the
 * suspended run beside it (`PutSaveRequest.suspendedRun`); the next load on
 * any device reads it back with the GET (`SaveResponse.suspendedRun`) and,
 * when that device holds no run of its own there, rebuilds it BEFORE any
 * cloud-sync prompt, so the expedition board offers to rejoin it with its
 * bag. A run that ends is forgotten (`DELETE /pmd/save/suspended-run`) after
 * the push that ends it, never during floor play.
 *
 * Over the real `SyncService` and `SaveService` (the in-memory database of
 * `restore-db.testing.ts` with the real park, `saveRunState`), the real
 * cookie session, and a fake api-time that keeps a save and a suspended run
 * per account exactly as the contract says.
 */

const A = { id: 696, email: 'a@example.com' };

/** Later than anything this run's clock stamps locally: the cloud copy reads as newer. */
const CLOUD_AT = '2099-01-01T00:00:00.000Z';
const RUN_KEY = '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e01'; // gitleaks:allow (a fixture run key, not a secret)

/** What Rest and leave parks for Sky Tower B12F: the run bag the team carried in and found. */
const SKY_TOWER: Omit<PmdRunState, 'id' | 'updatedAt'> = {
    dungeonId: 'sky-tower',
    runSeed: 4242,
    floorNumber: 12,
    belly: 61,
    inventory: [
        { itemKey: 'oran_berry', count: 9, sticky: false },
        { itemKey: 'reviver_seed', count: 2, sticky: false },
        { itemKey: 'power_band', count: 1, sticky: false },
    ],
    party: [{ rosterId: 'leader', hp: 40, maxHp: 52, pp: [10, 12] }],
    turnCount: 812,
    turnsOnFloor: 40,
    status: 'active',
    rescueJobId: null,
    lootedTiles: ['3,4', '8,9'],
    money: 1250,
};
/** The loadout its entry sent with the run grant: the loot is the rest of the bag. */
const CARRIED_IN = [{ itemId: 'oran_berry', qty: 6 }, { itemId: 'power_band', qty: 1 }];
const BAG = [{ itemId: 'oran_berry', qty: 9 }, { itemId: 'reviver_seed', qty: 2 }, { itemId: 'power_band', qty: 1 }];
const LOOT = [{ itemId: 'oran_berry', qty: 3 }, { itemId: 'reviver_seed', qty: 2 }];

interface SaveCall {
    method: string;
    url: string;
    body: Record<string, unknown> | null;
}

describe('SyncService: Rest and leave keeps the suspended run on the server (#6247)', () => {
    let server: FakeAuthServer;
    let db: FakeDatabaseService;
    let events: RunStateEvents;
    let clouds: Map<number, PmdSaveBlob | null>;
    let runs: Map<number, SuspendedRunRecord>;
    let calls: SaveCall[];
    /** Answers for the next PUTs, in order; a 200 that stores the save once they run out. */
    let putStatuses: number[];
    /** Is a PUT stored and its answer lost on the way back? */
    let answersLost: boolean;
    /** Answers for the next DELETEs, in order; a 200 once they run out. */
    let deleteStatuses: number[];
    /** What `RUN_IN_PLAY` answers. */
    let playing: boolean;

    const json = (status: number, body: unknown): PmdApiAnswer => ({ status, body });
    const puts = () => calls.filter(call => call.method === 'PUT');
    const deletes = () => calls.filter(call => call.method === 'DELETE');

    function serve({ method, url, body }: SaveApiRequest): PmdApiAnswer {
        if (!url.includes('/pmd/save')) return json(200, {});
        const sent = body as Record<string, unknown> | null;
        calls.push({ method, url, body: sent });
        const as = server.user?.id ?? null;
        if (as === null) return json(401, {});
        if (method === 'GET') {
            return json(200, { blob: clouds.get(as) ?? null, slot: 1, suspendedRun: runs.get(as) ?? null });
        }
        if (method === 'DELETE') {
            const status = deleteStatuses.shift();
            if (status !== undefined && status !== 200) return json(status, {});
            const cleared = runs.delete(as);
            return json(200, { slot: 1, cleared });
        }
        const status = putStatuses.shift();
        if (status !== undefined && status !== 200) return json(status, {});
        const { suspendedRun, basedOnRevision: _base, expectedAccountId: _account, ...blob } = sent ?? {};
        clouds.set(as, blob as unknown as PmdSaveBlob);
        if (suspendedRun === undefined) return answersLost ? json(503, {}) : json(200, { savedAt: blob['savedAt'], slot: 1 });
        // As api-time: validated by the contract, stored per account and slot, answered.
        const state = SuspendedRunStateSchema.parse(suspendedRun);
        const record: SuspendedRunRecord = { ...state, slot: 1, storedAt: new Date().toISOString() };
        runs.set(as, record);
        return answersLost ? json(503, {}) : json(200, { savedAt: blob['savedAt'], slot: 1, suspendedRun: record });
    }

    /** One page load: a fresh injector over the same device (database, localStorage) and the same cloud. */
    function configure(): void {
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                ...provideFakeAuthSession(server),
                ...provideFakePmdSave(serve),
                { provide: PAGE_RELOAD, useValue: vi.fn() },
                { provide: DatabaseService, useValue: db },
                { provide: RunStateEvents, useValue: events },
                { provide: RUN_IN_PLAY, useValue: { inPlay: () => playing } },
            ],
        });
    }

    /** Close the page and open it again: the device keeps its database and storage. */
    function reload(): void {
        TestBed.resetTestingModule();
        configure();
    }

    /** This device's database, with the real park and the change events a real one sends. */
    function freshDevice(): void {
        db = new FakeDatabaseService();
        db.extras['pmdTownRecords'] = new FakeCollection('id');
        events = new RunStateEvents();
        Object.assign(db, {
            saveRunState: DatabaseService.prototype.saveRunState,
            writeRunState: (DatabaseService.prototype as unknown as { writeRunState: unknown }).writeRunState,
            runStateEvents: events,
        });
    }

    /** Another device of the same player: its own empty database and storage, the same cloud. */
    function secondDevice(): void {
        TestBed.resetTestingModule();
        localStorage.clear();
        sessionStorage.clear();
        freshDevice();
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
        answersLost = false;
        playing = false;
        freshDevice();
        configure();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        localStorage.clear();
        sessionStorage.clear();
    });

    function save(): SaveService {
        return TestBed.inject(SaveService);
    }

    function database(): DatabaseService {
        return TestBed.inject(DatabaseService);
    }

    /** A team past the quiz with dungeons cleared (a game, not a new one). */
    async function seedLocal(teamName: string): Promise<void> {
        await save().updateProfile({ teamName, quizCompletedAt: '2026-11-01T10:00:00.000Z' });
        const progress = await db.getProgress();
        await db.store['pmdProgress'].upsert({ ...progress, clearedIds: ['tiny-woods', 'stormy-sea', 'magma-cavern'] });
    }

    /** Signed in as A from boot (the last-user hint), the way the app starts. */
    function boot(): SyncService {
        server.user = A;
        localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: A.id }));
        TestBed.inject(PmdAuthService);
        TestBed.runInInjectionContext(startPmdAuth);
        return TestBed.inject(SyncService);
    }

    /** A synced game on this device, booted: its boot reconcile's push has landed. */
    async function syncedGame(): Promise<SyncService> {
        await seedLocal('Team 696');
        writeSaveOwner(A.id);
        const sync = boot();
        expect(await sync.settled()).toBe(true);
        await vi.waitFor(() => expect(puts()).toHaveLength(1));
        return sync;
    }

    /** Rest and leave on Sky Tower B12F, as `DungeonScene` does it: park, then the one upload. */
    async function restAndLeave(sync: SyncService): Promise<boolean> {
        await database().saveRunState(SKY_TOWER);
        await save().updateProfile({ money: 77 });
        return sync.pushSuspendedRun({ dungeonId: 'sky-tower', runKey: RUN_KEY, carriedIn: CARRIED_IN });
    }

    async function parkedSkyTower(): Promise<PmdRunState | undefined> {
        return (await database().listRunStates()).find(row => row.dungeonId === 'sky-tower');
    }

    function expectRejoinable(run: PmdRunState | undefined): void {
        expect(run, 'the expedition board lists the run, so it offers to rejoin it').toBeDefined();
        expect(run!.status).toBe('active');
        expect(run!.floorNumber).toBe(SKY_TOWER.floorNumber);
        expect(run!.belly).toBe(SKY_TOWER.belly);
        expect(run!.runSeed).toBe(SKY_TOWER.runSeed);
        expect(run!.inventory).toEqual(SKY_TOWER.inventory);
        expect(run!.money).toBe(SKY_TOWER.money);
        expect(run!.lootedTiles).toEqual(SKY_TOWER.lootedTiles);
        expect(run!.party).toEqual(SKY_TOWER.party);
    }

    describe('the upload', () => {
        it('is ONE save, and the run rides it: floor, belly, loot and bag', async () => {
            const sync = await syncedGame();

            expect(await restAndLeave(sync)).toBe(true);

            expect(puts()).toHaveLength(2);
            const sent = puts()[1].body!['suspendedRun'] as SuspendedRunState;
            expect(sent).toMatchObject({ dungeonId: 'sky-tower', floor: 12, belly: 61, bag: BAG, loot: LOOT, runKey: RUN_KEY });
            expect(clouds.get(A.id)?.profile.money, 'with the save it suspends').toBe(77);
            expect(runs.get(A.id)?.bag).toEqual(BAG);
            expectRejoinable(await parkedSkyTower());
        });

        it('stored with its answer lost, and the run over since: it is not rebuilt, and the server forgets it', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            const sync = await syncedGame();
            answersLost = true;
            expect(await restAndLeave(sync)).toBe(false);
            expect(runs.get(A.id), 'the server has it').toBeDefined();
            await database().clearRunState('sky-tower');
            answersLost = false;

            reload();
            await boot().settled();
            await vi.waitFor(() => expect(runs.has(A.id)).toBe(false));
            expect(await parkedSkyTower(), 'its bag is home').toBeUndefined();
            expect(deletes()).toHaveLength(1);

            reload();
            await boot().settled();
            expect(await parkedSkyTower()).toBeUndefined();
        });

        it('a failed upload is tried again, keeps the run on the device, and the next page sends it with its first push', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            let sync = await syncedGame();
            putStatuses = SAVE_SYNC.restRetryMs.map(() => 503).concat(503);

            expect(await restAndLeave(sync)).toBe(false);
            for (const wait of SAVE_SYNC.restRetryMs) await vi.advanceTimersByTimeAsync(wait);
            const tries = puts().slice(1);
            expect(tries).toHaveLength(1 + SAVE_SYNC.restRetryMs.length);
            for (const call of tries) expect(call.body!['suspendedRun'], 'every try carries the run').toMatchObject({ bag: BAG });
            expect(runs.has(A.id)).toBe(false);
            expectRejoinable(await parkedSkyTower());
            vi.clearAllTimers();
            vi.useRealTimers();

            // The page closed; the next one's reconcile pushes the newer save, the run with it.
            reload();
            sync = boot();
            expect(await sync.settled()).toBe(true);
            await vi.waitFor(() => expect(runs.get(A.id)?.bag).toEqual(BAG));
            expect(puts().at(-1)!.body!['suspendedRun']).toMatchObject({ dungeonId: 'sky-tower', floor: 12 });
            expectRejoinable(await parkedSkyTower());

            // Landed: the push after it carries no run.
            await save().updateProfile({ money: 78 });
            expect(await sync.pushSnapshot()).toBe(true);
            expect(puts().at(-1)!.body!['suspendedRun']).toBeUndefined();
        });

        it('a Rest of a run that could not be read back uploads the save without one', async () => {
            const sync = await syncedGame();
            expect(await sync.pushSuspendedRun({ dungeonId: 'magma-cavern' })).toBe(true);
            expect(puts().at(-1)!.body!['suspendedRun']).toBeUndefined();
        });
    });

    describe('the next load on a second device', () => {
        it('rebuilds the run with its bag, and the expedition board offers to rejoin it', async () => {
            expect(await restAndLeave(await syncedGame())).toBe(true);

            // The iPad: nothing on it yet. The cloud save comes down, and the run with it.
            secondDevice();
            const sync = boot();
            expect(await sync.settled()).toBe(true);

            expect((await save().getProfile()).money).toBe(77);
            expectRejoinable(await parkedSkyTower());
            expect(deletes(), 'a rebuilt run is not an ended one').toHaveLength(0);

            // And it stays rebuilt once, not twice: the next load finds it in place.
            reload();
            boot();
            await TestBed.inject(SyncService).settled();
            expect((await database().listRunStates()).filter(row => row.dungeonId === 'sky-tower')).toHaveLength(1);
        });

        it('rebuilds it BEFORE the cloud-sync prompt, which names it and keeps it either way', async () => {
            expect(await restAndLeave(await syncedGame())).toBe(true);
            const cloud = clouds.get(A.id)!;

            // The iPad has its own copy of the game, played on since: the two differ.
            secondDevice();
            await seedLocal('Team 696');
            writeSaveOwner(A.id);
            clouds.set(A.id, PmdSaveBlobSchema.parse({ ...cloud, savedAt: CLOUD_AT }));
            const sync = boot();
            expect(await sync.settled(), 'asked').toBe(false);

            expect(sync.conflict()?.suspendedRuns).toEqual([
                { dungeonId: 'sky-tower', floor: 12, items: 12, keptOnCloudChoice: true },
            ]);
            expectRejoinable(await parkedSkyTower());

            await sync.keepServerSave();
            expectRejoinable(await parkedSkyTower());
        });

        it('a run of that dungeon the device parked itself is not replaced by the server\'s', async () => {
            expect(await restAndLeave(await syncedGame())).toBe(true);

            secondDevice();
            await seedLocal('Team 696');
            writeSaveOwner(A.id);
            await database().saveRunState({ ...SKY_TOWER, floorNumber: 3, inventory: [{ itemKey: 'apple', count: 1, sticky: false }] });
            const sync = boot();
            await sync.settled();

            const runsHere = (await database().listRunStates()).filter(row => row.dungeonId === 'sky-tower');
            expect(runsHere.map(row => row.floorNumber)).toEqual([3]);
        });
    });

    describe('floor play, and the run\'s end', () => {
        it('asks nothing during floor play, and forgets the server\'s copy after the run\'s exit push', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            const sync = await syncedGame();
            expect(await restAndLeave(sync)).toBe(true);
            const before = calls.length;

            // Resumed: the entry park rewrites the row; then floors, then the end.
            playing = true;
            await database().saveRunState({ ...SKY_TOWER, floorNumber: 13 });
            await save().updateProfile({ money: 90 });
            sync.markDirty();
            await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
            await database().saveRunState({ ...SKY_TOWER, floorNumber: 14 });
            await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
            expect(calls.slice(before), 'no request at all while the run is played').toEqual([]);

            // The run ends (cleared): its row goes, and the exit push lands.
            await database().clearRunState('sky-tower');
            playing = false;
            expect(await sync.pushSuspendedRun()).toBe(true);
            await vi.waitFor(() => expect(deletes()).toHaveLength(1));
            expect(calls.slice(before).map(call => call.method)).toEqual(['PUT', 'DELETE']);
            expect(puts().at(-1)!.body!['suspendedRun'], 'the exit push carries no ended run').toBeUndefined();
            expect(runs.has(A.id)).toBe(false);
        });

        it('a run that ended here is never rebuilt from the server\'s stale copy, and is forgotten on the next load', async () => {
            const sync = await syncedGame();
            expect(await restAndLeave(sync)).toBe(true);

            // Resumed and ended; the DELETE after the exit push gets no answer,
            // and neither does the next load's.
            await database().saveRunState({ ...SKY_TOWER, floorNumber: 13 });
            await database().clearRunState('sky-tower');
            deleteStatuses = [503, 503];
            expect(await sync.pushSnapshot()).toBe(true);
            await vi.waitFor(() => expect(deletes()).toHaveLength(1));
            expect(runs.has(A.id), 'the server still holds the run').toBe(true);

            reload();
            await boot().settled();
            await vi.waitFor(() => expect(deletes()).toHaveLength(2));
            expect(runs.has(A.id), 'still there').toBe(true);
            expect(await parkedSkyTower(), 'its bag already came home once').toBeUndefined();

            // The load after that gets its answer.
            reload();
            await boot().settled();
            await vi.waitFor(() => expect(deletes()).toHaveLength(3));
            await vi.waitFor(() => expect(runs.has(A.id)).toBe(false));
            expect(await parkedSkyTower()).toBeUndefined();
        });

        it('a second Rest of the resumed run replaces the server\'s copy, and nothing is deleted', async () => {
            const sync = await syncedGame();
            expect(await restAndLeave(sync)).toBe(true);
            await database().saveRunState({ ...SKY_TOWER, floorNumber: 13 });

            await database().saveRunState({ ...SKY_TOWER, floorNumber: 15 });
            expect(await sync.pushSuspendedRun({ dungeonId: 'sky-tower', carriedIn: CARRIED_IN })).toBe(true);
            await Promise.resolve();

            expect(runs.get(A.id)?.floor).toBe(15);
            expect(deletes()).toHaveLength(0);
        });
    });
});
