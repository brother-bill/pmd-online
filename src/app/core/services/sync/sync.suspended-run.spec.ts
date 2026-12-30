import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PmdSaveBlobSchema } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService, TUTORIAL_SKIP_ACTIVITY, type PmdRunState } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { LAST_USER_HINT_KEY, PmdAuthService } from '../auth/pmd-auth.service';
import { startPmdAuth } from '../auth/pmd-auth.providers';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { SAVE_SYNC } from '../../../shared/config/balance.config';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../testing/fake-auth-session';
import { provideFakePmdSave, type SaveApiRequest } from '../../../../testing/fake-pmd-save';
import type { PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { FakeCollection, FakeDatabaseService } from './restore-db.testing';
import { readGuestSave, writeSaveOwner } from './save-owner';
import { RUN_IN_PLAY } from './run-in-play';
import { SyncService } from './sync.service';
import { TransferNoticeService } from '../transfer/transfer-notice.service';

/**
 * Rest and leave, then the cloud-save prompt (Discord report 2026-12-09,
 * user 696, in-game #0055): Sky Tower, Rest and leave, the page closed,
 * the prompt on return, "Use the cloud save", and the player was in town
 * with one Cherry Berry. The run, its floor and its bag were gone, and the
 * expedition board never offered to rejoin it.
 *
 * Reproduced over the real `SyncService` and `SaveService` (an in-memory
 * database, `restore-db.testing.ts`), the real cookie session, and
 * api-time's save routes answered by `serve`. The run is parked through the
 * real `DatabaseService.saveRunState`, as `DungeonScene.quicksaveRun` parks
 * it: the bag the team carried in is IN the run, and the home bag holds
 * what was left behind. The cloud copy held no run then (the blob had no
 * field for one), so the restore's run-state wipe threw the run and its bag
 * away without a word. Since job 9023 the blob carries the device's parked
 * runs (`PmdSaveBlob.suspendedRuns`): the last describe block covers that,
 * and the cloud copies above are ones that never heard of the run (`[]`).
 *
 * The expedition board (`HubWorldScene.reviewFrozenRuns`) offers to rejoin
 * whatever `DatabaseService.listRunStates` lists on the way into town, so a
 * run still listed after the restore is the rejoin offer.
 */

const A = { id: 696, email: 'a@example.com' };
const B = { id: 8, email: 'b@example.com' };

/** Later than anything this run's clock stamps locally: the cloud copy reads as newer. */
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
        { itemKey: 'gold-ribbon', count: 1, sticky: true },
    ],
    party: [{ rosterId: 'leader', hp: 40, maxHp: 52, pp: [10, 12] }],
    turnCount: 812,
    turnsOnFloor: 40,
    status: 'active',
    rescueJobId: null,
    lootedTiles: ['3,4', '8,9'],
    money: 1250,
};

/** Items in SKY_TOWER's bag, every stack counted. */
const SKY_TOWER_ITEMS = 9;

interface SaveCall {
    method: string;
    as: number | null;
    body: PmdSaveBlob | null;
}

describe('SyncService: a suspended run survives the cloud-save prompt (Discord report 2026-12-09)', () => {
    let server: FakeAuthServer;
    let db: FakeDatabaseService;
    let clouds: Map<number, PmdSaveBlob | null>;
    let calls: SaveCall[];
    /** Answers for the next PUTs, in order; a 200 that stores the blob once they run out. */
    let putStatuses: number[];
    /** What `RUN_IN_PLAY` answers. */
    let playing: boolean;
    /** While set, every PUT's answer waits for it (the PUT is stored and counted at once). */
    let putAnswerHeld: Promise<void> | null;

    const json = (status: number, body: unknown): PmdApiAnswer => ({ status, body });
    const puts = () => calls.filter(call => call.method === 'PUT');

    function serve(request: SaveApiRequest): PmdApiAnswer | Promise<PmdApiAnswer> {
        const answer = answerSave(request);
        const held = request.method === 'PUT' ? putAnswerHeld : null;
        return held ? held.then(() => answer) : answer;
    }

    function answerSave({ method, url, body }: SaveApiRequest): PmdApiAnswer {
        if (!url.includes('/pmd/save')) return json(200, {});
        const as = server.user?.id ?? null;
        calls.push({ method, as, body: method === 'PUT' ? (body as PmdSaveBlob) : null });
        if (as === null) return json(401, {});
        if (method === 'GET') return json(200, { blob: clouds.get(as) ?? null });
        const status = putStatuses.shift();
        if (status !== undefined && status !== 200) return json(status, {});
        const sent = body as PmdSaveBlob;
        clouds.set(as, sent);
        return json(200, { savedAt: sent.savedAt });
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
                { provide: RUN_IN_PLAY, useValue: { inPlay: () => playing } },
            ],
        });
    }

    /** Close the page and open it again: the device keeps its database and storage. */
    function reload(): void {
        TestBed.resetTestingModule();
        configure();
    }

    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        server = { user: A, refreshStatus: 401 };
        clouds = new Map();
        calls = [];
        putStatuses = [];
        playing = false;
        putAnswerHeld = null;
        db = deviceDatabase();
        configure();
    });

    /** A device's own database, empty: the real park (`saveRunState`) and the sync prompt's adoption (`adoptRunStates`). */
    function deviceDatabase(): FakeDatabaseService {
        const fresh = new FakeDatabaseService();
        fresh.extras['pmdTownRecords'] = new FakeCollection('id');
        // The real park, as `DungeonScene.quicksaveRun` writes it.
        Object.assign(fresh, {
            saveRunState: DatabaseService.prototype.saveRunState,
            writeRunState: (DatabaseService.prototype as unknown as { writeRunState: unknown }).writeRunState,
        });
        return fresh;
    }

    /** Another device of the same player: its own empty database and storage, the same cloud. */
    function secondDevice(): void {
        TestBed.resetTestingModule();
        localStorage.clear();
        sessionStorage.clear();
        db = deviceDatabase();
        configure();
    }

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

    /** A team past the quiz with dungeons cleared (a game, not a new one), holding `bag` at home. */
    async function seedLocal(teamName: string, bag: Record<string, number> = {}): Promise<void> {
        await save().updateProfile({ teamName, quizCompletedAt: '2026-11-01T10:00:00.000Z' });
        const progress = await db.getProgress();
        await db.store['pmdProgress'].upsert({ ...progress, clearedIds: ['tiny-woods', 'stormy-sea', 'magma-cavern'] });
        for (const [itemId, qty] of Object.entries(bag)) await save().addToBag(itemId, qty);
    }

    /** Rest and leave on Sky Tower B12F: the park (`saveRunState`), with the carried bag in it. */
    async function restOnSkyTower(): Promise<void> {
        await database().saveRunState(SKY_TOWER);
    }

    /**
     * The local save as the wire carries it, with another bag and money,
     * stamped `CLOUD_AT`: the cloud copy. It carries `runs` as its parked
     * runs: none by default, a cloud copy that never heard of this device's.
     */
    async function cloudCopy(changes: {
        bag: Record<string, number>;
        money?: number;
        teamName?: string;
        runs?: readonly PmdRunState[];
    }): Promise<PmdSaveBlob> {
        const wire = JSON.parse(JSON.stringify(await TestBed.inject(SyncService).buildSaveBlob())) as PmdSaveBlob;
        return PmdSaveBlobSchema.parse({
            ...wire,
            profile: {
                ...wire.profile,
                teamName: changes.teamName ?? wire.profile.teamName,
                money: changes.money ?? wire.profile.money,
            },
            bag: Object.entries(changes.bag).map(([itemId, qty]) => ({ itemId, qty })),
            suspendedRuns: JSON.parse(JSON.stringify(changes.runs ?? [])),
            savedAt: CLOUD_AT,
        });
    }

    /** Signed in as `who` from boot (the last-user hint), the way the app starts. */
    function boot(who: typeof A): SyncService {
        server.user = who;
        localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: who.id }));
        TestBed.inject(PmdAuthService);
        TestBed.runInInjectionContext(startPmdAuth);
        return TestBed.inject(SyncService);
    }

    /** The parked Sky Tower run as the expedition board lists it, or undefined. */
    async function parkedSkyTower(): Promise<PmdRunState | undefined> {
        return (await database().listRunStates()).find(row => row.dungeonId === 'sky-tower');
    }

    function expectSkyTowerIntact(run: PmdRunState | undefined): void {
        expect(run, 'the expedition board still lists the run, so it offers to rejoin it').toBeDefined();
        expect(run!.floorNumber).toBe(SKY_TOWER.floorNumber);
        expect(run!.belly).toBe(SKY_TOWER.belly);
        expect(run!.inventory).toEqual(SKY_TOWER.inventory);
        expect(run!.money).toBe(SKY_TOWER.money);
        expect(run!.lootedTiles).toEqual(SKY_TOWER.lootedTiles);
        expect(run!.status).toBe('active');
    }

    it('a save is never built with a finished run\'s bag half way home', async () => {
        await seedLocal('Team 696', { 'cherry-berry': 1 });
        await restOnSkyTower();
        const row = (await parkedSkyTower())!;
        const stopped = new Error('the page closed');
        const land = vi.spyOn(database(), 'clearRunState').mockRejectedValueOnce(stopped);
        await expect(save().settleRunBag(row, [{ itemId: 'oran-berry', qty: 4 }], { to: 'bag', round: 1 })).rejects.toBe(stopped);
        land.mockRestore();
        expect(await parkedSkyTower()).toBeDefined();

        const wire = await TestBed.inject(SyncService).buildSaveBlob();
        expect(wire.suspendedRuns).toEqual([]);
        expect(wire.bag.find(entry => entry.itemId === 'oran-berry')?.qty).toBe(4);
        expect(await parkedSkyTower()).toBeUndefined();
    });

    describe('Rest and leave, the page closed before the upload, then "Use the cloud save"', () => {
        it('keeps the run, its floor and its bag, and the prompt says so first', async () => {
            // The report, step by step. The bag went into the run at entry,
            // so the home bag holds one Cherry Berry; the cloud copy is older
            // and still has the bag from before the run.
            await seedLocal('Team 696', { 'cherry-berry': 1 });
            writeSaveOwner(A.id);
            await restOnSkyTower();
            clouds.set(A.id, await cloudCopy({ bag: { 'cherry-berry': 1, 'oran-berry': 4 }, money: 900 }));

            reload();
            const sync = boot(A);
            expect(await sync.settled(), 'the two saves differ: the player is asked').toBe(false);

            // What the prompt says: the run, where, and that it stays.
            expect(sync.conflict()?.suspendedRuns).toEqual([
                { dungeonId: 'sky-tower', floor: 12, items: SKY_TOWER_ITEMS, keptOnCloudChoice: true },
            ]);

            await sync.keepServerSave();

            expect((await save().getProfile()).money, 'the cloud save is the save now').toBe(900);
            expectSkyTowerIntact(await parkedSkyTower());

            // The next page load still has it: the board offers it on the way into town.
            reload();
            expectSkyTowerIntact(await parkedSkyTower());
        });

        it('keeps it under "Keep this device\'s save" too', async () => {
            await seedLocal('Team 696', { 'cherry-berry': 1 });
            writeSaveOwner(A.id);
            await restOnSkyTower();
            clouds.set(A.id, await cloudCopy({ bag: { 'cherry-berry': 1 }, money: 900 }));

            reload();
            const sync = boot(A);
            await sync.settled();
            expect(await sync.keepLocalSave()).toBe(true);

            expectSkyTowerIntact(await parkedSkyTower());
        });
    });

    describe('two devices (Edge on the desktop, Safari on the iPad)', () => {
        it('the desktop rests, its upload fails, the iPad pushes a newer save: the desktop keeps the run', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            // The desktop, synced with the cloud.
            await seedLocal('Team 696', { 'oran-berry': 6 });
            writeSaveOwner(A.id);
            let sync = boot(A);
            expect(await sync.settled()).toBe(true);
            await vi.waitFor(() => expect(puts()).toHaveLength(1));

            // Into Sky Tower (the bag goes into the run), then Rest and leave.
            // Every try of its upload fails: the page is closed with none landed.
            await save().removeFromBag('oran-berry', 6, { includeSticky: true });
            await restOnSkyTower();
            putStatuses = [503, 503, 503, 503];
            expect(await sync.pushSuspendedRun()).toBe(false);
            for (const wait of SAVE_SYNC.restRetryMs) await vi.advanceTimersByTimeAsync(wait);
            expect(puts().slice(1).map(call => call.as)).toEqual([A.id, A.id, A.id, A.id]);
            expectSkyTowerIntact(await parkedSkyTower());
            vi.clearAllTimers();

            // Meanwhile the iPad played on from the cloud copy and pushed.
            clouds.set(A.id, await cloudCopy({ bag: { 'oran-berry': 6, 'big-apple': 1 }, money: 3000 }));

            // The desktop opens the game again and takes the iPad's save.
            reload();
            sync = boot(A);
            expect(await sync.settled()).toBe(false);
            expect(sync.conflict()?.suspendedRuns?.[0]?.keptOnCloudChoice).toBe(true);
            await sync.keepServerSave();

            expect((await save().getProfile()).money).toBe(3000);
            expectSkyTowerIntact(await parkedSkyTower());
        });

        it('a silent restore of the other device\'s newer save keeps the run too', async () => {
            await seedLocal('Team 696');
            writeSaveOwner(A.id);
            await restOnSkyTower();
            const sync = boot(A);
            await sync.settled();

            // The boot's push told the server about the run, so the other
            // device's newer save carries it (it came down with the save there).
            const told = await database().listRunStates();
            await sync.restoreFromServer(await cloudCopy({ bag: { 'big-apple': 1 }, money: 3000, runs: told }), A.id);

            expect((await save().getProfile()).money).toBe(3000);
            expectSkyTowerIntact(await parkedSkyTower());
        });
    });

    describe('what a restore still replaces', () => {
        it('a guest\'s save is kept aside whole, its run with it, and the account\'s cloud save is loaded', async () => {
            // Nobody owns the local save (a guest game, then a sign-in), and
            // the account has a cloud save: the guest's is kept, never pushed.
            await seedLocal('Team Guest');
            await restOnSkyTower();
            await save().updateProfile({ teamName: 'Team Guest' });
            clouds.set(A.id, await cloudCopy({ bag: {}, teamName: 'Team Cloud' }));

            reload();
            const sync = boot(A);
            expect(await sync.settled()).toBe(true);
            expect(sync.conflict()).toBeNull();

            expect(await parkedSkyTower(), 'the account’s save holds no run of the guest’s').toBeUndefined();
            const kept = PmdSaveBlobSchema.parse(readGuestSave()?.blob);
            expect(kept.profile.teamName).toBe('Team Guest');
            expect(JSON.stringify(kept.suspendedRuns), 'the guest’s run stays with the guest’s save').toContain('sky-tower');
        });

        it('another account\'s save is replaced whole, its run with it', async () => {
            await seedLocal('Team B');
            writeSaveOwner(B.id);
            await restOnSkyTower();
            const sync = boot(A);
            await sync.settled();

            await sync.restoreFromServer(await cloudCopy({ bag: {} }), A.id);

            expect(await parkedSkyTower()).toBeUndefined();
        });

        it('a run frozen awaiting rescue and the tutorial\'s recovery row are not kept', async () => {
            await seedLocal('Team 696');
            writeSaveOwner(A.id);
            await restOnSkyTower();
            await db.store['pmdRunState'].insert({
                ...SKY_TOWER, id: 'magma-cavern', dungeonId: 'magma-cavern', status: 'awaiting-rescue',
                collapseSettlementId: 'collapse-1', updatedAt: '2026-12-09T12:00:00.000Z',
            });
            await db.store['pmdRunState'].insert({
                id: TUTORIAL_SKIP_ACTIVITY, dungeonId: TUTORIAL_SKIP_ACTIVITY, runSeed: 0, floorNumber: 0,
                belly: 0, inventory: [], status: 'active', updatedAt: '2026-12-09T12:00:00.000Z',
                tutorialSkipSettlement: { id: 'skip-1', goods: [], members: [] },
            });
            const sync = boot(A);
            await sync.settled();

            const told = (await database().listRunStates()).filter(row => row.dungeonId === 'sky-tower');
            await sync.restoreFromServer(await cloudCopy({ bag: {}, runs: told }), A.id);

            const ids = (await db.store['pmdRunState'].find().exec()).map(doc => doc.toJSON()['id']);
            expect(ids).toEqual(['sky-tower']);
        });
    });

    describe('a run that sent an SOS ends with the save it is in, and the player is told (owner 2026-12-30)', () => {
        /** The team fell in Magma Cavern; `rescued` by a player on the board and not accepted yet reads the same. */
        const fallInMagmaCavern = () => database().saveRunState({
            ...SKY_TOWER, dungeonId: 'magma-cavern', floorNumber: 7, status: 'awaiting-rescue', rescueJobId: 41,
        });
        const SOS_NOTE = { dungeonId: 'magma-cavern', floor: 7, items: SKY_TOWER_ITEMS, keptOnCloudChoice: false, sos: true };
        const lost = () => TestBed.inject(TransferNoticeService).lostSosRuns();
        const parked = async () => (await database().listRunStates()).map(row => row.dungeonId);

        async function asked(): Promise<SyncService> {
            await seedLocal('Team 696', { 'cherry-berry': 1 });
            writeSaveOwner(A.id);
            await restOnSkyTower();
            await fallInMagmaCavern();
            clouds.set(A.id, await cloudCopy({ bag: {}, money: 900 }));
            reload();
            const sync = boot(A);
            expect(await sync.settled()).toBe(false);
            return sync;
        }

        it('the prompt names it first, beside a parked run that stays, and nothing is said twice', async () => {
            const sync = await asked();
            expect(sync.conflict()?.suspendedRuns).toEqual([
                SOS_NOTE,
                { dungeonId: 'sky-tower', floor: 12, items: SKY_TOWER_ITEMS, keptOnCloudChoice: true },
            ]);
            expect(await parked(), 'still there while the player is asked').toContain('magma-cavern');

            await sync.keepServerSave();
            expect(await parked()).toEqual(['sky-tower']);
            expect(lost()).toEqual([]);
        });

        it('"Keep this device\'s save" keeps it, and nothing is said', async () => {
            const sync = await asked();
            expect(await sync.keepLocalSave()).toBe(true);
            expect(await parked()).toContain('magma-cavern');
            expect(lost()).toEqual([]);
        });

        it('a sign-in that loads the cloud save over a guest\'s without a question says it after, also past a reload', async () => {
            await seedLocal('Team Guest');
            await fallInMagmaCavern();
            clouds.set(A.id, await cloudCopy({ bag: {}, teamName: 'Team Cloud' }));
            reload();
            const sync = boot(A);
            expect(await sync.settled()).toBe(true);
            expect(sync.conflict()).toBeNull();
            expect(await parked()).toEqual([]);
            expect(lost()).toEqual(['magma-cavern']);

            reload();
            expect(lost(), 'until the player dismisses it').toEqual(['magma-cavern']);
            TestBed.inject(TransferNoticeService).dismissLostSosRuns();
            reload();
            expect(lost()).toEqual([]);
        });

        it('so does an account\'s kept save coming back over another\'s', async () => {
            await seedLocal('Team 696');
            writeSaveOwner(A.id);
            clouds.set(B.id, await cloudCopy({ bag: {}, teamName: 'Team B' }));
            reload();
            await boot(B).settled();
            await fallInMagmaCavern();
            expect(lost()).toEqual([]);

            reload();
            await boot(A).settled();
            expect((await save().getProfile()).teamName).toBe('Team 696');
            expect(await parked()).toEqual([]);
            expect(lost()).toEqual(['magma-cavern']);
        });

        it('runs that cannot be read never hold a restore up', async () => {
            await seedLocal('Team 696');
            writeSaveOwner(A.id);
            const sync = boot(A);
            await sync.settled();
            const cloud = await cloudCopy({ bag: {}, money: 900 });
            vi.spyOn(database(), 'listRunStates').mockRejectedValueOnce(new Error('closed'));
            await sync.restoreFromServer(cloud, A.id);
            expect((await save().getProfile()).money).toBe(900);
            expect(lost()).toEqual([]);
        });
    });

    describe('uploads (owner, 2026-12-09)', () => {
        it('Rest and leave uploads once, and tries again only after a failed upload', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            await seedLocal('Team 696');
            writeSaveOwner(A.id);
            const sync = boot(A);
            await sync.settled();
            await vi.waitFor(() => expect(puts()).toHaveLength(1));
            await restOnSkyTower();
            await save().updateProfile({ money: 77 });

            putStatuses = [503];
            expect(await sync.pushSuspendedRun()).toBe(false);
            expect(puts()).toHaveLength(2);
            await vi.advanceTimersByTimeAsync(SAVE_SYNC.restRetryMs[0]);
            expect(puts(), 'one retry, and it landed').toHaveLength(3);
            expect(clouds.get(A.id)?.profile.money).toBe(77);
            for (const wait of SAVE_SYNC.restRetryMs) await vi.advanceTimersByTimeAsync(wait);
            expect(puts(), 'nothing more once one landed').toHaveLength(3);
        });

        it('a push built before the Rest that lands after it is not the Rest\'s upload (bump gate run 48668847144)', async () => {
            // The boot reconcile's PUT is still waiting for its answer when
            // the player rests. It carries the save from BEFORE the Rest, so
            // its 200 must not stand in for the Rest's own upload, which 503s.
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            let answerReconcile!: () => void;
            putAnswerHeld = new Promise(resolve => (answerReconcile = resolve));
            await seedLocal('Team 696');
            writeSaveOwner(A.id);
            const sync = boot(A);
            await vi.waitFor(() => expect(puts()).toHaveLength(1));
            putAnswerHeld = null;
            await restOnSkyTower();
            await save().updateProfile({ money: 77 });

            putStatuses = [503];
            const rest = sync.pushSuspendedRun();
            answerReconcile();
            expect(await rest, 'the Rest\'s own upload failed').toBe(false);
            expect(puts()).toHaveLength(2);
            expect(clouds.get(A.id)?.profile.money, 'the reconcile\'s save is from before the Rest').not.toBe(77);
            await vi.advanceTimersByTimeAsync(SAVE_SYNC.restRetryMs[0]);
            expect(puts(), 'the retry went').toHaveLength(3);
            expect(clouds.get(A.id)?.profile.money).toBe(77);
        });

        it('a landed Rest upload sends nothing more', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            await seedLocal('Team 696');
            writeSaveOwner(A.id);
            const sync = boot(A);
            await sync.settled();
            await vi.waitFor(() => expect(puts()).toHaveLength(1));
            await save().updateProfile({ money: 77 });

            expect(await sync.pushSuspendedRun()).toBe(true);
            for (const wait of SAVE_SYNC.restRetryMs) await vi.advanceTimersByTimeAsync(wait);
            expect(puts()).toHaveLength(2);
        });

        it('the background checkpoint never pushes during floor play, and the exit push covers it', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            await seedLocal('Team 696');
            writeSaveOwner(A.id);
            const sync = boot(A);
            await sync.settled();
            await vi.waitFor(() => expect(puts()).toHaveLength(1));

            playing = true;
            await save().updateProfile({ money: 77 });
            sync.markDirty();
            await vi.advanceTimersByTimeAsync(20 * 60 * 1000);
            expect(puts(), 'nothing while the run is in play').toHaveLength(1);

            // The run ends with its own checkpoint (a Rest, the results):
            // one PUT, and the held checkpoint goes with it.
            playing = false;
            expect(await sync.pushSuspendedRun()).toBe(true);
            await vi.advanceTimersByTimeAsync(20 * 60 * 1000);
            expect(puts()).toHaveLength(2);
            expect(clouds.get(A.id)?.profile.money).toBe(77);
        });

        it('a held checkpoint pushes once the run is over, when no exit push came', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            await seedLocal('Team 696');
            writeSaveOwner(A.id);
            const sync = boot(A);
            await sync.settled();
            await vi.waitFor(() => expect(puts()).toHaveLength(1));

            playing = true;
            await save().updateProfile({ money: 77 });
            sync.markDirty();
            await vi.advanceTimersByTimeAsync(6 * 60 * 1000);
            expect(puts()).toHaveLength(1);
            playing = false;
            await vi.advanceTimersByTimeAsync(6 * 60 * 1000);
            await vi.waitFor(() => expect(puts()).toHaveLength(2));
        });
    });
    describe('the parked runs ride the save (job 9023)', () => {
        /** The run as the cloud copy carries it: parked on another device, at that device's stamp. */
        const CLOUD_RUN: PmdRunState = { ...SKY_TOWER, id: 'sky-tower', updatedAt: '2026-12-09T13:40:00.000Z' };

        it('Rest on device A, restore on device B: the run shows on B, its bag and floor with it', async () => {
            // Device A: a synced game, into Sky Tower (the bag goes into the
            // run), Rest and leave, and its upload lands.
            await seedLocal('Team 696', { 'oran-berry': 6 });
            writeSaveOwner(A.id);
            const sync = boot(A);
            expect(await sync.settled()).toBe(true);
            await vi.waitFor(() => expect(puts()).toHaveLength(1));
            await save().removeFromBag('oran-berry', 6, { includeSticky: true });
            await restOnSkyTower();
            expect(await sync.pushSuspendedRun()).toBe(true);
            const pushed = clouds.get(A.id)!;
            expect((pushed.suspendedRuns as PmdRunState[]).map(row => row.dungeonId), 'the save carries the run').toEqual(['sky-tower']);

            // Device B: nothing on it. The cloud save comes down, and the run
            // with it (this api-time keeps no Rest record: the save alone).
            secondDevice();
            boot(A);
            expect(await TestBed.inject(SyncService).settled()).toBe(true);
            expectSkyTowerIntact(await parkedSkyTower());
            expect((await parkedSkyTower())!.updatedAt, 'the same run, by the same stamp').toBe((pushed.suspendedRuns as PmdRunState[])[0].updatedAt);
        });

        it('a Pit run on floor 1,500 comes down with the cloud save, its bag with it', async () => {
            const pit: Omit<PmdRunState, 'id' | 'updatedAt'> = { ...SKY_TOWER, dungeonId: 'the-pit', mode: 'pit', floorNumber: 1500 };
            await seedLocal('Team 696');
            writeSaveOwner(A.id);
            const sync = boot(A);
            expect(await sync.settled()).toBe(true);
            await vi.waitFor(() => expect(puts()).toHaveLength(1));
            await database().saveRunState(pit);
            expect(await sync.pushSuspendedRun({ dungeonId: 'the-pit' }), 'the Rest lands').toBe(true);

            secondDevice();
            boot(A);
            expect(await TestBed.inject(SyncService).settled()).toBe(true);
            const back = (await database().listRunStates()).find(row => row.dungeonId === 'the-pit');
            expect(back, 'the expedition board offers to rejoin it').toMatchObject({
                status: 'active', mode: 'pit', floorNumber: 1500, inventory: SKY_TOWER.inventory, money: SKY_TOWER.money,
            });
        });

        it('a prompt with the run only in the cloud: written into the device first, kept under "Use the cloud save"', async () => {
            await seedLocal('Team 696', { 'cherry-berry': 1 });
            writeSaveOwner(A.id);
            clouds.set(A.id, await cloudCopy({ bag: { 'cherry-berry': 1 }, money: 900, runs: [CLOUD_RUN] }));

            reload();
            const sync = boot(A);
            expect(await sync.settled(), 'the two saves differ: the player is asked').toBe(false);
            expectSkyTowerIntact(await parkedSkyTower());
            expect(sync.conflict()?.suspendedRuns, 'the prompt names it as kept whichever way').toEqual([
                { dungeonId: 'sky-tower', floor: 12, items: SKY_TOWER_ITEMS, keptOnCloudChoice: true },
            ]);

            await sync.keepServerSave();
            expect((await save().getProfile()).money).toBe(900);
            expectSkyTowerIntact(await parkedSkyTower());
        });

        it('…and under "Keep this device\'s save", which pushes it with the save', async () => {
            await seedLocal('Team 696', { 'cherry-berry': 1 });
            writeSaveOwner(A.id);
            clouds.set(A.id, await cloudCopy({ bag: { 'cherry-berry': 1 }, money: 900, runs: [CLOUD_RUN] }));

            reload();
            const sync = boot(A);
            expect(await sync.settled()).toBe(false);
            expect(await sync.keepLocalSave()).toBe(true);

            expect((await save().getProfile()).money, 'the device\'s save is the save').not.toBe(900);
            expectSkyTowerIntact(await parkedSkyTower());
            expect((clouds.get(A.id)!.suspendedRuns as PmdRunState[]).map(row => row.dungeonId)).toEqual(['sky-tower']);
        });

        it('a run the server was told about and the cloud copy no longer holds ended elsewhere: the prompt says so, and the cloud save ends it', async () => {
            // The run went up with a landed push, so the stamp names it.
            await seedLocal('Team 696');
            writeSaveOwner(A.id);
            await restOnSkyTower();
            let sync = boot(A);
            expect(await sync.settled()).toBe(true);
            await vi.waitFor(() => expect(puts()).toHaveLength(1));
            expect(clouds.get(A.id)!.suspendedRuns as PmdRunState[]).toHaveLength(1);

            // The iPad rejoined it, finished it, and pushed a newer save without it.
            clouds.set(A.id, await cloudCopy({ bag: { 'big-apple': 1 }, money: 3000, runs: [] }));
            await save().updateProfile({ money: 5 });

            reload();
            sync = boot(A);
            expect(await sync.settled()).toBe(false);
            expect(sync.conflict()?.suspendedRuns).toEqual([
                { dungeonId: 'sky-tower', floor: 12, items: SKY_TOWER_ITEMS, keptOnCloudChoice: false, endedElsewhere: true },
            ]);
            await sync.keepServerSave();
            expect(await parkedSkyTower(), 'its bag came home on the iPad, in the cloud save').toBeUndefined();
        });

        it('a run this device ended since the server was told about it is never written back before the prompt', async () => {
            await seedLocal('Team 696');
            writeSaveOwner(A.id);
            await restOnSkyTower();
            let sync = boot(A);
            expect(await sync.settled()).toBe(true);
            await vi.waitFor(() => expect(puts()).toHaveLength(1));
            const told = clouds.get(A.id)!.suspendedRuns as PmdRunState[];

            // Resumed and finished here; meanwhile another device pushed a newer
            // save that still carries the run as it was told.
            await database().clearRunState('sky-tower');
            await save().updateProfile({ money: 5 });
            clouds.set(A.id, await cloudCopy({ bag: {}, money: 3000, runs: told }));

            reload();
            sync = boot(A);
            expect(await sync.settled()).toBe(false);
            expect(await parkedSkyTower(), '"Keep this device\'s save" must not hand its bag out twice').toBeUndefined();
        });

        it('an account switch parks the save with its runs, and unparking brings them back', async () => {
            // A's game on this device, a run parked.
            await seedLocal('Team 696');
            writeSaveOwner(A.id);
            await restOnSkyTower();
            // B has a cloud save of its own, with no runs.
            clouds.set(B.id, await cloudCopy({ bag: {}, teamName: 'Team B' }));

            reload();
            let sync = boot(B);
            await sync.settled();
            expect((await save().getProfile()).teamName, 'B\'s save is the save').toBe('Team B');
            expect(await parkedSkyTower(), 'A\'s run is not B\'s').toBeUndefined();

            // A signs in again on this device: A's save comes back, its run with it.
            reload();
            sync = boot(A);
            await sync.settled();
            expect((await save().getProfile()).teamName).toBe('Team 696');
            expectSkyTowerIntact(await parkedSkyTower());
        });
    });
});
