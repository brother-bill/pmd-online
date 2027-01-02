import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { IDBDatabase as FakeIDBDatabase, IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { OPEN_COLLECTIONS } from 'rxdb';
import type { Subscription } from 'rxjs';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../testing/fake-auth-session';
import { provideFakePmdSave, type SaveApiRequest } from '../../../../testing/fake-pmd-save';
import { BALANCE } from '../../../shared/config/balance.config';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { defaultRosterFilters } from '../../../shared/lib/roster/roster-query';
import { startPmdAuth } from '../auth/pmd-auth.providers';
import { CrashReportService } from '../crash-report/crash-report.service';
import { PendingGrantStore } from '../grant/pending-grant.store';
import { ProgressService } from '../progress/progress.service';
import { SaveService } from '../save/save.service';
import { writeLastSynced } from '../sync/last-synced';
import { RECONCILE_LEASE_KEY } from '../sync/reconcile-lease';
import { readSetAsideSave, writeSaveOwner } from '../sync/save-owner';
import { SyncService } from '../sync/sync.service';
import { DatabaseService } from './database.service';
import { SAVE_INDEXED_DB } from './save-indexed-db';
import { uniqueDbName } from './save-database.testing';

/**
 * One read of the save fails during play, once. RxDB answered every later
 * read of the same query with that failure until the page was reloaded
 * (`failed-save-read.ts`). The real database, save, progress and sync
 * services over fake-indexeddb, whose next transaction on one collection is
 * refused once.
 */

const ACCOUNT = { id: 7, email: 'player@example.com' };
const PLAYED_AT = '2026-12-31T20:00:00.000Z';
const POKEMON = 12;

function playedSave(): PmdSaveBlob {
    return {
        profile: {
            id: 'profile',
            teamName: 'Team Played',
            quizCompletedAt: '2026-10-01T10:00:00.000Z',
            money: 120,
            bankMoney: 3471,
            rankPoints: 640,
            storyFlags: {},
            updatedAt: PLAYED_AT,
        },
        roster: Array.from({ length: POKEMON }, (_, i) => ({
            id: `mon-${i}`,
            species: 'Bulbasaur',
            dexNo: 1,
            level: 20,
            xp: 0,
            moves: ['Tackle'],
            partySlot: i < 2 ? i : -1,
            isBossRecruit: false,
            recruitedAt: PLAYED_AT,
        })),
        bag: [{ itemId: 'apple', qty: 2 }],
        storage: [{ itemId: 'oran-berry', qty: 5 }],
        progress: {
            id: 'main',
            highestUnlockedIndex: 6,
            clearedIds: ['tiny-woods-tutorial', 'tiny-woods'],
            unlockedIds: ['tiny-woods-tutorial', 'tiny-woods'],
            arrivedRegionIds: [],
            updatedAt: PLAYED_AT,
        },
        missions: [],
        home: [{ id: 'main', tier: 1 }],
        savedAt: PLAYED_AT,
        schemaVersion: SAVE_SCHEMA_VERSION,
    } as unknown as PmdSaveBlob;
}

describe('a read of the save that failed once', () => {
    let disk: IDBFactory;
    let name: string;
    let server: FakeAuthServer;
    let cloud: PmdSaveBlob | null;
    let sent: SaveApiRequest[];
    /** The transactions to refuse: how many of `collection`'s to let through first, and how many to refuse then. */
    let refuse: { collection: string; after: number; times: number } | null;
    let refused: number;
    /** The save an admin put in place of the cloud's: every PUT is refused for it until this device adopted it. */
    let superseded: PmdSaveBlob | null;
    const subscriptions: Subscription[] = [];

    function failNextRead(collection: string, { after = 0, times = 1 } = {}): void {
        refuse = { collection, after, times };
        refused = 0;
    }

    function loadPage() {
        TestBed.resetTestingModule();
        OPEN_COLLECTIONS.clear();
        localStorage.removeItem(RECONCILE_LEASE_KEY);
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                ...provideFakeAuthSession(server),
                ...provideFakePmdSave(request => {
                    sent.push(request);
                    if (request.method === 'GET') {
                        return { status: 200, body: superseded ? { blob: superseded, revision: 3 } : { blob: cloud } };
                    }
                    if (!request.url.includes('/pmd/save')) return { status: 200, body: {} };
                    if (superseded && (request.body as { basedOnRevision?: number }).basedOnRevision !== 3) {
                        return { status: 409, body: { statusCode: 409, code: 'save.superseded', message: 'save.superseded' } };
                    }
                    cloud = request.body as PmdSaveBlob;
                    return { status: 200, body: { savedAt: cloud.savedAt } };
                }),
                { provide: PAGE_RELOAD, useValue: vi.fn() },
                { provide: SAVE_INDEXED_DB, useValue: { name, indexedDB: disk, IDBKeyRange } },
            ],
        });
        const reports = TestBed.inject(CrashReportService);
        vi.spyOn(reports, 'captureDegradation').mockImplementation(() => undefined);
        vi.spyOn(reports, 'captureException').mockImplementation(() => undefined);
        return {
            db: TestBed.inject(DatabaseService),
            save: TestBed.inject(SaveService),
            sync: TestBed.inject(SyncService),
            signIn: () => TestBed.runInInjectionContext(startPmdAuth),
        };
    }

    async function closePage(db: DatabaseService): Promise<void> {
        const closed = (db as unknown as { database: { close(): Promise<unknown> } | null }).database?.close().catch(() => undefined);
        await Promise.race([closed, new Promise(resolve => setTimeout(resolve, 500))]);
    }

    /** A page over the played save, once the reads the open makes behind `ready` are done. */
    async function play() {
        const page = loadPage();
        await page.db.ready;
        await vi.waitFor(() => {
            const { instances } = (page.db as unknown as { reopen: { instances: Set<{ revisions: unknown }> } }).reopen;
            expect([...instances].every(({ revisions }) => revisions !== null)).toBe(true);
        });
        return page;
    }

    beforeEach(async () => {
        localStorage.clear();
        sessionStorage.clear();
        for (const method of ['warn', 'info', 'error', 'log'] as const) vi.spyOn(console, method).mockImplementation(() => undefined);
        disk = new IDBFactory();
        name = uniqueDbName('failed-read');
        server = { user: null, refreshStatus: 401 };
        cloud = playedSave();
        sent = [];
        refuse = null;
        refused = 0;
        superseded = null;
        const transaction = FakeIDBDatabase.prototype.transaction;
        vi.spyOn(FakeIDBDatabase.prototype, 'transaction').mockImplementation(function (this: InstanceType<typeof FakeIDBDatabase>, ...args) {
            if (refuse && this.name.startsWith(`rxdb-dexie-${name}--`) && this.name.endsWith(`--${refuse.collection}`)) {
                if (refuse.after > 0) refuse.after -= 1;
                else if (refuse.times > 0) {
                    refuse.times -= 1;
                    refused += 1;
                    throw new DOMException('The read failed', 'UnknownError');
                }
            }
            return transaction.apply(this, args);
        });
        const page = loadPage();
        await page.db.ready;
        await page.save.importBlob(playedSave());
        await closePage(page.db);
        writeSaveOwner(ACCOUNT.id);
        writeLastSynced({ savedAt: PLAYED_AT, userId: ACCOUNT.id, contentHash: null });
    });

    afterEach(async () => {
        for (const subscription of subscriptions.splice(0)) subscription.unsubscribe();
        refuse = null;
        await closePage(TestBed.inject(DatabaseService));
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        OPEN_COLLECTIONS.clear();
        localStorage.clear();
        sessionStorage.clear();
    });

    type Page = Awaited<ReturnType<typeof play>>;
    // One Pokémon that IS there is read from memory once the open's repairs have read the roster.
    const reads: [what: string, collection: string, read: (page: Page) => Promise<unknown>, answer: unknown][] = [
        ['the profile', 'pmdProfile', async ({ save }) => (await save.getProfile()).teamName, 'Team Played'],
        ['a Pokémon that is not there', 'pmdRoster', async ({ db }) => (await (await db.collections()).pmdRoster.findOne('nobody').exec()) === null, true],
        ['the roster count', 'pmdRoster', ({ save }) => save.getRosterCount(), POKEMON],
        ['the bag', 'pmdBag', async ({ save }) => (await save.getBag()).map(({ itemId, qty }) => [itemId, qty]), [['apple', 2]]],
        ['storage', 'pmdStorage', async ({ save }) => (await save.getStorage()).map(({ itemId, qty }) => [itemId, qty]), [['oran-berry', 5]]],
                ['the home', 'pmdHome', async ({ save }) => (await save.getHome()).tier, 1],
        ['the town records', 'pmdTownRecords', async ({ save }) => (await save.getTownRecords()).id, 'main'],
        ['the progress', 'pmdProgress', async ({ db }) => (await db.getProgress()).highestUnlockedIndex, 6],
        ['the waiting grants', 'pmdLocal', async () => (await TestBed.inject(PendingGrantStore).all()).length, 0],
    ];
    for (const [what, collection, read, answer] of reads) {
        it(`${what}: the next read answers`, async () => {
            const page = await play();
            failNextRead(collection);

            // A failed read is a failure, never an empty answer.
            await expect(read(page)).rejects.toMatchObject({ name: 'UnknownError' });
            expect(refused).toBe(1);
            expect(await read(page)).toEqual(answer);
        });
    }

    it('the missions: the session’s first read is its repair, which takes the failure', async () => {
        const { save } = await play();
        failNextRead('pmdMissions');
        await save.getMissions().catch(() => undefined);
        expect(refused).toBe(1);
        expect(await save.getMissions()).toEqual([]);
    });

    it('the whole roster and the parked runs, whose first read is the open’s own repair', async () => {
        for (const collection of ['pmdRoster', 'pmdRunState']) {
            // Dexie's own as it opens, the open's first read, then the repair's.
            failNextRead(collection, { after: 2 });
            const page = loadPage();
            await page.db.ready;
            expect(refused).toBe(1);

            expect((await page.save.getRoster()).length).toBe(POKEMON);
            expect(await page.db.listRunStates()).toEqual([]);
            await closePage(page.db);
        }
    });

    it('a read that goes on failing goes on saying so, and asks the disk each time', async () => {
        const { save } = await play();
        failNextRead('pmdBag', { times: 3 });
        for (let nth = 1; nth <= 3; nth++) {
            await expect(save.getBag()).rejects.toMatchObject({ name: 'UnknownError' });
            expect(refused).toBe(nth);
        }
        expect((await save.getBag()).length).toBe(1);
    });

    it('reads waiting on the one that failed fail with it, and the next one answers', async () => {
        const { save } = await play();
        failNextRead('pmdBag');
        const together = await Promise.allSettled([save.getBag(), save.getBag(), save.getBag()]);
        expect(together.map(({ status }) => status)).toEqual(['rejected', 'rejected', 'rejected']);
        expect((await save.getBag()).length).toBe(1);
    });

    it('a query that fails when it is run AGAIN never answers with what it held before', async () => {
        const { save } = await play();
        const page = () =>
            save.queryRoster({ filters: defaultRosterFilters(), sort: 'dex-asc', page: 0, pageSize: 5 });
        const before = (await page()).rows.map(({ id }) => id);
        expect(before).toHaveLength(5);
        // Everything on the page goes, so RxDB has to ask the disk for the next ones.
        await save.removeFromRoster(before.filter(id => id !== 'mon-0' && id !== 'mon-1'));
        const fresh = () => page().then(({ rows }) => rows.map(({ id }) => id));
        failNextRead('pmdRoster');
        const first = await fresh().catch(() => 'refused');
        expect([first, refused]).toEqual(['refused', 1]);
        const after = await fresh();
        expect(after).toHaveLength(5);
        const left = new Set((await save.getRoster()).map(({ id }) => id));
        expect(after.every(id => left.has(id))).toBe(true);
    });

    it('the save uploads again, whole, and nothing went up or was written from the failed read', async () => {
        server.user = ACCOUNT;
        const page = loadPage();
        page.signIn();
        await page.db.ready;
        await page.sync.readyForPlay();
        // A change to send, and a read RxDB has not made yet in this page.
        await page.save.mutateProfile(({ money }) => ({ patch: { money: money + 1 }, result: null }));
        sent = [];
        const bag = (await page.db.collections()).pmdBag;
        (bag as unknown as { _queryCache: { _map: Map<string, unknown> } })._queryCache._map.clear();
        failNextRead('pmdBag');

        expect(await page.sync.pushSnapshot()).toBe(false);
        expect(refused).toBe(1);
        expect(sent.filter(({ method }) => method === 'PUT')).toEqual([]);

        expect(await page.sync.pushSnapshot()).toBe(true);
        expect(cloud).toMatchObject({ profile: { money: 121 }, bag: [{ itemId: 'apple', qty: 2 }] });
        expect(cloud!.roster).toHaveLength(POKEMON);
    });

    it('an upload still carries the parked runs when one read of them fails', async () => {
        server.user = ACCOUNT;
        const page = loadPage();
        page.signIn();
        await page.db.ready;
        await page.sync.readyForPlay();
        await page.db.saveRunState({
            dungeonId: 'tiny-woods', runSeed: 77, floorNumber: 2, belly: 50, status: 'active',
            inventory: [{ itemKey: 'heal_seed', count: 2, sticky: false }],
        });
        const runs = (await page.db.collections()).pmdRunState;
        (runs as unknown as { _queryCache: { _map: Map<string, unknown> } })._queryCache._map.clear();
        failNextRead('pmdRunState');

        expect(await page.sync.pushSnapshot()).toBe(true);
        expect(refused).toBe(1);
        expect(cloud!.suspendedRuns).toMatchObject([{ dungeonId: 'tiny-woods', inventory: [{ itemKey: 'heal_seed', count: 2 }] }]);
    });

    it('no upload goes without the parked runs: refused while they cannot be read, owed, and whole at the next try', async () => {
        server.user = ACCOUNT;
        const page = loadPage();
        page.signIn();
        await page.db.ready;
        await page.sync.readyForPlay();
        await page.db.saveRunState({
            dungeonId: 'tiny-woods', runSeed: 77, floorNumber: 2, belly: 50, status: 'active',
            inventory: [{ itemKey: 'heal_seed', count: 2, sticky: false }],
        });
        expect(await page.sync.pushSnapshot()).toBe(true);
        expect(cloud!.suspendedRuns).toHaveLength(1);
        await page.save.mutateProfile(({ money }) => ({ patch: { money: money + 1 }, result: null }));
        sent = [];
        const runs = (await page.db.collections()).pmdRunState;
        (runs as unknown as { _queryCache: { _map: Map<string, unknown> } })._queryCache._map.clear();
        // Every read of them this upload makes: the bag returns', before the roster's rows go up and
        // again before the save is read, and the two around the profile.
        failNextRead('pmdRunState', { times: 4 });

        expect(await page.sync.pushSnapshot()).toBe(false);
        expect(refused).toBe(4);
        expect(sent.filter(({ method }) => method === 'PUT')).toEqual([]);
        expect(cloud!.suspendedRuns).toHaveLength(1);
        expect(page.sync['pushTimer']).not.toBeNull();

        expect(await page.sync.pushSnapshot()).toBe(true);
        expect(cloud).toMatchObject({ profile: { money: 121 }, suspendedRuns: [{ dungeonId: 'tiny-woods' }] });
    });

    describe('a restore that could not read the save it replaces', () => {
        const teamHere = async ({ save }: Page) => (await save.getProfile()).teamName;
        const forget = async ({ db }: Page) => {
            const { pmdBag } = await db.collections();
            (pmdBag as unknown as { _queryCache: { _map: Map<string, unknown> } })._queryCache._map.clear();
        };

        it('"Use the cloud save" replaces nothing, asks again, and keeps the copy as it is at the next answer', async () => {
            localStorage.clear();
            writeSaveOwner(ACCOUNT.id);
            cloud = { ...playedSave(), savedAt: '2026-12-01T20:00:00.000Z' };
            cloud.profile.teamName = 'Team Elsewhere';
            server.user = ACCOUNT;
            const page = await play();
            page.signIn();
            await vi.waitFor(() => expect(page.sync.conflict()).not.toBeNull());
            // Played on while the question was up.
            await page.save.mutateProfile(({ money }) => ({ patch: { money: money + 30 }, result: null }));
            await forget(page);
            failNextRead('pmdBag');

            await page.sync.keepServerSave();
            expect(refused).toBe(1);
            expect(await teamHere(page)).toBe('Team Played');
            expect(page.sync.conflict()).not.toBeNull();

            await page.sync.keepServerSave();
            expect(await teamHere(page)).toBe('Team Elsewhere');
            expect(page.sync.conflict()).toBeNull();
            expect(readSetAsideSave()?.blob).toMatchObject({ profile: { teamName: 'Team Played', money: 150 } });
        });

        it('a save replaced on the server is adopted at the next try, with the copy', async () => {
            server.user = ACCOUNT;
            const page = await play();
            page.signIn();
            await page.sync.readyForPlay();
            superseded = { ...playedSave(), savedAt: '2026-12-31T21:00:00.000Z' };
            superseded.profile.teamName = 'Team Restored';
            await page.save.mutateProfile(({ money }) => ({ patch: { money: money + 30 }, result: null }));
            await page.save.getBag();
            // The PUT's own build reads the bag, then the copy's: the second one fails.
            const build = page.sync.buildSaveBlob.bind(page.sync);
            vi.spyOn(page.sync, 'buildSaveBlob').mockImplementationOnce(build)
                .mockRejectedValueOnce(new DOMException('The read failed', 'UnknownError'));

            expect(await page.sync.pushSnapshot()).toBe(false);
            expect(await teamHere(page)).toBe('Team Played');

            await page.sync.pushSnapshot();
            expect(await teamHere(page)).toBe('Team Restored');
            expect(readSetAsideSave()?.blob).toMatchObject({ profile: { teamName: 'Team Played', money: 150 } });
        });
    });

    it('a first sign-in that could not read this device’s save never pushes it over the cloud’s unasked', async () => {
        // No stamp, both saves played, and this device's clock the later one.
        localStorage.clear();
        writeSaveOwner(ACCOUNT.id);
        cloud = { ...playedSave(), savedAt: '2026-12-01T20:00:00.000Z' };
        cloud.profile.teamName = 'Team Elsewhere';
        server.user = ACCOUNT;
        const page = await play();
        failNextRead('pmdBag');
        page.signIn();
        await vi.waitFor(() => expect(refused).toBe(1));
        await page.sync.settled();

        expect(sent.filter(({ method }) => method === 'PUT')).toEqual([]);
        expect(cloud.profile.teamName).toBe('Team Elsewhere');
        // Asked at the next try, with both saves in hand.
        await page.sync.pushSnapshot();
        expect(page.sync.conflict()).not.toBeNull();
        expect(sent.filter(({ method }) => method === 'PUT')).toEqual([]);
    });

    it('a failed read of the profile never makes a new one', async () => {
        const { save } = await play();
        failNextRead('pmdProfile');
        await expect(save.mutateProfile(({ money }) => ({ patch: { money: money + 1 }, result: null }))).rejects.toMatchObject({ name: 'UnknownError' });
        await save.mutateProfile(({ money }) => ({ patch: { money: money + 1 }, result: null }));
        expect(await save.getProfile()).toMatchObject({ teamName: 'Team Played', money: 121 });
    });

    describe('what follows the save', () => {
        const firstMs = () => BALANCE.saveReadRetry.firstMs;

        it('the profile’s followers hear the next change', async () => {
            const { save } = await play();
            const names: string[] = [];
            const failed = vi.fn();
            failNextRead('pmdProfile');
            subscriptions.push(save.profileChanges().subscribe({ next: ({ teamName }) => names.push(teamName), error: failed }));
            await vi.waitFor(() => expect(names).toEqual(['Team Played']), { timeout: firstMs() + 2_000 });
            expect(refused).toBe(1);

            await save.mutateProfile(() => ({ patch: { teamName: 'Team Renamed' }, result: null }));
            await vi.waitFor(() => expect(names.at(-1)).toBe('Team Renamed'));
            expect(failed).not.toHaveBeenCalled();
        });

        it('progress loads on the next ask, and a door opened then keeps the ones the save had', async () => {
            const { db } = await play();
            failNextRead('pmdProgress', { times: 2 });
            const progress = TestBed.inject(ProgressService);
            await expect(progress.whenLoaded()).rejects.toMatchObject({ name: 'UnknownError' });
            await vi.waitFor(async () => {
                await progress.whenLoaded();
                expect(progress.isCleared('tiny-woods')).toBe(true);
            });
            await progress.applyUnlocks(['thunderwave-cave'], []);
            expect((await db.getProgress()).unlockedIds).toEqual(expect.arrayContaining(['tiny-woods-tutorial', 'tiny-woods', 'thunderwave-cave']));
        });
    });
});
