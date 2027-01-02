import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { IDBDatabase as FakeIDBDatabase, IDBFactory, IDBKeyRange, IDBObjectStore as FakeIDBObjectStore, IDBTransaction as FakeIDBTransaction } from 'fake-indexeddb';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { OPEN_COLLECTIONS, type RxCollectionCreator } from 'rxdb';
import { environment } from '../../../../environments/environment';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../testing/fake-auth-session';
import { provideFakePmdSave, type SaveApiRequest } from '../../../../testing/fake-pmd-save';
import { BALANCE } from '../../../shared/config/balance.config';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { startPmdAuth } from '../auth/pmd-auth.providers';
import { CrashReportService } from '../crash-report/crash-report.service';
import { SaveService } from '../save/save.service';
import { writeLastSynced } from '../sync/last-synced';
import { RECONCILE_LEASE_KEY } from '../sync/reconcile-lease';
import { writeSaveOwner } from '../sync/save-owner';
import { SyncService } from '../sync/sync.service';
import { DatabaseService, saveCollections } from './database.service';
import { OTHER_TAB_CODES, SAVE_MIGRATION_TIMEOUT_MS } from './open-save-database';
import { SAVE_INDEXED_DB } from './save-indexed-db';
import { uniqueDbName } from './save-database.testing';
import { SAVE_STORAGE_UNAVAILABLE_REPORT, isQuotaExceededError, isStorageDiskError } from './save-storage-unavailable';
import { TEST_SCHEMA_BUMP_GLOBAL } from './test-schema-bump';

/**
 * PMD-ONLINE-JH, -FH, -1J and -22 (one iPhone, 2027-01-01): the save opens,
 * then the browser cannot open the files its collections are in
 * (`save-unreadable.ts`). The real database, save and sync services over
 * fake-indexeddb, whose `open` is refused the way WebKit refuses it, and the
 * cloud answered by a stand-in that keeps what it is sent.
 *
 * Nothing here is imported from the fix, so the file runs on the code before
 * it too: there, every test but the one marked "held before the fix" fails
 * (one repair failing alone never blocked the open; its test counts on the
 * read the open now makes first).
 */

const ACCOUNT = { id: 7, email: 'player@example.com' };
const PLAYED_AT = '2026-12-31T20:00:00.000Z';
const POKEMON = 12;
/** What one `Dexie.open()` asks of the browser before it gives up on an `UnknownError`. */
const TRIES_PER_OPEN = 4;

const diskError = () => new DOMException('Unable to open database file on disk', 'UnknownError');
/** Not a `DOMException`: jsdom's is no `Error` here, as every browser's is, and the open's code is read off an `Error`. */
const fullError = () => Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });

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
        bag: [],
        storage: [],
        progress: { id: 'main', highestUnlockedIndex: 6, clearedIds: ['tiny-woods-tutorial', 'tiny-woods'], updatedAt: PLAYED_AT },
        missions: [],
        savedAt: PLAYED_AT,
        schemaVersion: SAVE_SCHEMA_VERSION,
    } as PmdSaveBlob;
}

/** One device's IndexedDB. A file `refuses` names is not opened, nor deleted, and stays as it is on the disk. */
class DeviceStorage {
    private readonly disk = new IDBFactory();
    private readonly asked = new Map<string, number>();
    /** Whether to refuse the `nth` try this page makes at the file of `collection` at that schema `version`. */
    refuses: (collection: string, nth: number, version: number) => boolean = () => false;
    /** Whether a request for that file is never answered at all. */
    ignores: (collection: string, version: number) => boolean = () => false;
    /** What a refused file is refused with. */
    refusal: () => Error = diskError;

    private pages = 0;

    /**
     * The name a new page opens `name` by; the file on the disk is `name`'s.
     * RxDB keeps every Dexie it built, one that failed or never answered
     * included, by name and for the life of the page. A name of its own is
     * what a reload is to it.
     */
    newPage(name: string): string {
        this.asked.clear();
        this.pages += 1;
        return `${name}-page${this.pages}`;
    }

    readonly factory = new Proxy(this.disk, {
        get: (disk, member) => {
            const value = Reflect.get(disk, member) as unknown;
            if (typeof value !== 'function') return value;
            return (...args: unknown[]) => {
                if (member === 'open' || member === 'deleteDatabase') {
                    args[0] = String(args[0]).replace(/-page\d+--/, '--');
                    const file = String(args[0]).split('--');
                    const collection = file.at(-1)!;
                    const version = Number(file.at(-2));
                    const nth = (this.asked.get(`${version}--${collection}`) ?? 0) + 1;
                    this.asked.set(`${version}--${collection}`, nth);
                    if (this.ignores(collection, version)) return {};
                    if (this.refuses(collection, nth, version)) return refusedRequest(this.refusal());
                }
                return (value as (...given: unknown[]) => unknown).apply(disk, args);
            };
        },
    });
}

function refusedRequest(error: Error): object {
    const request: { error: Error; onerror?: (event: unknown) => void } = { error };
    setImmediate(() => request.onerror?.({ target: request, preventDefault: () => undefined, stopPropagation: () => undefined }));
    return request;
}

/** Everything a played save is in, RxDB's own store left out: that one failing is a failed open already. */
const everyCollection = (collection: string) => collection.startsWith('pmd');

describe('a save that opens and cannot be read', () => {
    let device: DeviceStorage;
    let name: string;
    let server: FakeAuthServer;
    let cloud: PmdSaveBlob | null;
    let sent: SaveApiRequest[];
    let degradations: ReturnType<typeof vi.spyOn>;
    let errors: ReturnType<typeof vi.spyOn>;
    let reports: CrashReportService;

    /** A page load: every service anew, over the same device and the same cloud. */
    function loadPage() {
        TestBed.resetTestingModule();
        OPEN_COLLECTIONS.clear();
        const pageName = device.newPage(name);
        // The page before this one is gone, and so is its hold on the reconcile.
        localStorage.removeItem(RECONCILE_LEASE_KEY);
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                ...provideFakeAuthSession(server),
                ...provideFakePmdSave(request => {
                    sent.push(request);
                    if (request.method === 'GET') return { status: 200, body: { blob: cloud } };
                    // The unlock record and the like: accepted, and not the save.
                    if (request.method !== 'PUT') return { status: 200, body: {} };
                    cloud = request.body as PmdSaveBlob;
                    return { status: 200, body: { savedAt: cloud.savedAt } };
                }),
                { provide: PAGE_RELOAD, useValue: vi.fn() },
                { provide: SAVE_INDEXED_DB, useValue: { name: pageName, indexedDB: device.factory, IDBKeyRange } },
            ],
        });
        reports = TestBed.inject(CrashReportService);
        degradations = vi.spyOn(reports, 'captureDegradation').mockImplementation(() => undefined);
        errors = vi.spyOn(reports, 'captureException').mockImplementation(() => undefined);
        const db = TestBed.inject(DatabaseService);
        let ready = false;
        void db.ready.then(() => (ready = true));
        return {
            db,
            save: TestBed.inject(SaveService),
            sync: TestBed.inject(SyncService),
            isReady: () => ready,
            signIn: () => TestBed.runInInjectionContext(startPmdAuth),
            /** The open has ended, one way or the other. */
            opened: (timeout = 5_000) => vi.waitFor(() => expect(ready || db.openFailure() !== null).toBe(true), { timeout }),
        };
    }

    async function closePage(db: DatabaseService): Promise<void> {
        // A save with a file RxDB could not open never finishes closing, or throws.
        const closed = (db as unknown as { database: { close(): Promise<unknown> } | null }).database?.close().catch(() => undefined);
        await Promise.race([closed, new Promise(resolve => setTimeout(resolve, 500))]);
    }

    const puts = () => sent.filter(({ method }) => method === 'PUT');

    /** A device somebody played on, its save on the disk and in step with the cloud. */
    beforeEach(async () => {
        localStorage.clear();
        sessionStorage.clear();
        for (const method of ['warn', 'info', 'error', 'log'] as const) vi.spyOn(console, method).mockImplementation(() => undefined);
        device = new DeviceStorage();
        name = uniqueDbName('unreadable');
        server = { user: null, refreshStatus: 401 };
        cloud = playedSave();
        sent = [];
        const page = loadPage();
        await page.db.ready;
        await page.save.importBlob(playedSave());
        await closePage(page.db);
        writeSaveOwner(ACCOUNT.id);
        writeLastSynced({ savedAt: PLAYED_AT, userId: ACCOUNT.id, contentHash: null });
        server.user = ACCOUNT;
    });

    afterEach(async () => {
        await closePage(TestBed.inject(DatabaseService));
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        OPEN_COLLECTIONS.clear();
        localStorage.clear();
        sessionStorage.clear();
    });

    // The home alone is the silent one: Play worked, the square opened, and
    // the home's writes and every cloud save failed with nobody told.
    for (const [what, refused] of [
        ['any of it', everyCollection],
        ['only the home', (collection: string) => collection === 'pmdHome'],
        ['only the roster', (collection: string) => collection === 'pmdRoster'],
    ] as const) {
        it(`${what}: a failed open the player is told of, nothing uploaded, and the save whole once it can be read`, async () => {
            device.refuses = refused;
            const page = loadPage();
            page.signIn();
            await page.opened();

            // `openFailure` is what puts the save-failed dialog up (`SaveDatabaseFailureHostService`).
            expect(page.db.openFailure()).toMatchObject({ code: 'UnknownError', detail: expect.stringContaining('Unable to open database file on disk') as string, storageDeleted: false });
            expect(refused(page.db.openFailure()!.collection!)).toBe(true);
            // Play and the cloud save wait on `ready`: neither can take this for an empty save.
            expect(page.isReady()).toBe(false);
            expect(degradations.mock.calls.map((call: unknown[]) => [call[0], call[2]])).toEqual([
                [SAVE_STORAGE_UNAVAILABLE_REPORT.where, expect.objectContaining({ storage: 'disk', 'save_db.code': 'UnknownError' })],
            ]);
            expect(errors).not.toHaveBeenCalled();
            expect(puts()).toEqual([]);

            device.refuses = () => false;
            const next = loadPage();
            await next.opened();
            expect(next.db.openFailure()).toBeNull();
            expect((await next.save.getRoster()).length).toBe(POKEMON);
            expect((await next.save.getProfile()).teamName).toBe('Team Played');
        });
    }

    it('held before the fix: a read that fails is never an empty save, and nothing is uploaded from it', async () => {
        device.refuses = everyCollection;
        const page = loadPage();
        page.signIn();
        await page.opened();
        const settled = (read: Promise<unknown>) =>
            Promise.race([read.then(value => ({ value }), () => 'refused'), new Promise(resolve => setTimeout(() => resolve('waiting'), 200))]);

        // `refused` before the fix, `waiting` behind the dialog since.
        for (const answer of await Promise.all([page.save.isFreshInstall(), page.save.isQuizCompleted(), page.sync.pushSnapshot()].map(settled))) {
            expect(['refused', 'waiting']).toContain(answer);
        }
        expect(puts()).toEqual([]);
        expect(cloud).toEqual(playedSave());
    });

    it('opened on the second try: the save is played as it is, and the player sees nothing', async () => {
        device.refuses = (collection, nth) => everyCollection(collection) && nth <= TRIES_PER_OPEN;
        const page = loadPage();
        await page.opened();

        expect(page.db.openFailure()).toBeNull();
        expect(page.isReady()).toBe(true);
        expect((await page.save.getRoster()).length).toBe(POKEMON);
        await page.save.mutateProfile(({ money }) => ({ patch: { money: money + 1 }, result: null }));
        expect((await page.save.getProfile()).money).toBe(121);
        expect(degradations).not.toHaveBeenCalled();
        expect(errors).not.toHaveBeenCalled();
    });

    /**
     * Make one file's transactions fail where `breaks` says: on its nth
     * connection, at that connection's nth one. Returns what makes the disk
     * answer again.
     */
    function breakTransactions(
        file: (collection: string, version: number) => boolean,
        breaks: (connection: number, transaction: number) => boolean,
    ): () => void {
        const seen = new Map<unknown, { connection: number; transactions: number }>();
        const transaction = FakeIDBDatabase.prototype.transaction;
        const spy = vi.spyOn(FakeIDBDatabase.prototype, 'transaction').mockImplementation(function (this: InstanceType<typeof FakeIDBDatabase>, ...args) {
            const [database, version, collection] = this.name.split('--');
            if (database === `rxdb-dexie-${name}` && file(collection, Number(version))) {
                const at = seen.get(this) ?? { connection: seen.size + 1, transactions: 0 };
                seen.set(this, at);
                at.transactions += 1;
                if (breaks(at.connection, at.transactions)) throw diskError();
            }
            return transaction.apply(this, args);
        });
        return () => spy.mockRestore();
    }

    /**
     * No room left on the device: from its nth writing transaction on, what
     * goes into `file` is refused. Firefox and Safari fail the request,
     * Chrome often only the commit, once every request has succeeded. Reads
     * and deletes go on. Returns what frees the space again.
     */
    function fillStorage(file: (collection: string, version: number) => boolean, when: 'request' | 'commit', from = 1): () => void {
        const saveName = name;
        /** What the fake keeps to itself. */
        interface Running {
            _requests: { operation: () => unknown; request: { readyState: string } }[];
            _state: string;
            error: unknown;
            _abort(name: string): void;
            _start(): void;
        }
        const nth = new Map<unknown, number>();
        const writes = new Map<string, number>();
        const spies = (['put', 'add'] as const).map(name => {
            const write = FakeIDBObjectStore.prototype[name];
            return vi.spyOn(FakeIDBObjectStore.prototype, name).mockImplementation(function (this: InstanceType<typeof FakeIDBObjectStore>, ...args) {
                const transaction = this.transaction;
                const [database, version, collection] = transaction.db.name.split('--');
                const request = write.apply(this, args);
                if (database !== `rxdb-dexie-${saveName}` || !file(collection, Number(version))) return request;
                if (!nth.has(transaction)) {
                    const count = (writes.get(transaction.db.name) ?? 0) + 1;
                    writes.set(transaction.db.name, count);
                    nth.set(transaction, count);
                }
                if (when === 'request' && nth.get(transaction)! >= from) {
                    (transaction as unknown as Running)._requests.at(-1)!.operation = () => {
                        throw fullError();
                    };
                }
                return request;
            });
        });
        const running = FakeIDBTransaction.prototype as unknown as Running;
        const start = running._start;
        const commits = vi.spyOn(running, '_start').mockImplementation(function (this: Running) {
            const done = this._state !== 'finished' && this._requests.every(({ request }) => request.readyState === 'done');
            if (when !== 'commit' || !done || (nth.get(this) ?? 0) < from) return start.call(this);
            this._abort('QuotaExceededError');
            this.error = fullError();
        });
        return () => [...spies, commits].forEach(spy => spy.mockRestore());
    }

    const breakRosterTransactions = (breaks: (connection: number, transaction: number) => boolean) =>
        breakTransactions(collection => collection === 'pmdRoster', breaks);

    it('a file that opened and whose transactions fail is opened again too', async () => {
        // The first is Dexie's own, as it opens.
        breakRosterTransactions((connection, nth) => connection === 1 && nth > 1);
        const page = loadPage();
        await page.opened();

        expect(page.db.openFailure()).toBeNull();
        expect((await page.save.getRoster()).length).toBe(POKEMON);
    });

    it('one repair that fails still does not keep a save that reads and writes from being played', async () => {
        // Dexie's own, the open's first read, then a repair's.
        breakRosterTransactions((_, nth) => nth === 3);
        const page = loadPage();
        await page.opened();

        expect([page.db.levelCapRepair(), page.db.dexNoRepair()]).toContain(null);
        expect(page.db.openFailure()).toBeNull();
        expect(page.isReady()).toBe(true);
        await page.save.mutateProfile(({ money }) => ({ patch: { money: money + 1 }, result: null }));
        expect((await page.save.getProfile()).money).toBe(121);
    });

    it('RxDB\'s own store refused as the open starts is opened on the second try: the player sees nothing', async () => {
        device.refuses = (collection, nth) => collection === '_rxdb_internal' && nth <= TRIES_PER_OPEN;
        const page = loadPage();
        await page.opened();

        expect(page.db.openFailure()).toBeNull();
        expect(page.isReady()).toBe(true);
        expect((await page.save.getRoster()).length).toBe(POKEMON);
        await page.save.mutateProfile(({ money }) => ({ patch: { money: money + 1 }, result: null }));
        expect((await page.save.getProfile()).money).toBe(121);
        expect(degradations).not.toHaveBeenCalled();
        expect(errors).not.toHaveBeenCalled();
    });

    it('RxDB\'s own store refused for good: the failed open it always was, nothing uploaded, and the save whole once it opens', async () => {
        device.refuses = collection => collection === '_rxdb_internal';
        const page = loadPage();
        page.signIn();
        await page.opened();

        expect(page.db.openFailure()).toMatchObject({ code: 'UnknownError', storageFailed: true, storageDeleted: false });
        expect(page.isReady()).toBe(false);
        expect(degradations.mock.calls.map((call: unknown[]) => [call[0], call[2]])).toEqual([
            [SAVE_STORAGE_UNAVAILABLE_REPORT.where, expect.objectContaining({ storage: 'disk' })],
        ]);
        expect(puts()).toEqual([]);

        device.refuses = () => false;
        const next = loadPage();
        await next.opened();
        expect(next.db.openFailure()).toBeNull();
        expect((await next.save.getRoster()).length).toBe(POKEMON);
    });

    it('RxDB\'s own store opens by the time the player restores: the cloud save is on the device, and still in the cloud', async () => {
        device.refuses = collection => collection === '_rxdb_internal';
        const page = loadPage();
        page.signIn();
        await page.opened();
        expect(page.db.openFailure()).not.toBeNull();

        device.refuses = () => false;
        expect(await page.sync.restoreIntoRecreatedDatabase(playedSave())).toBe(true);
        expect(page.db.openFailure()).toBeNull();
        expect((await page.save.getProfile()).teamName).toBe('Team Played');
        expect((await page.save.getRoster()).length).toBe(POKEMON);
        expect(cloud?.roster.length).toBe(POKEMON);
    });

    /**
     * An update adds a collection and nothing needs migrating: making the new
     * file is the one write the full storage refuses, and the files already
     * there read as they did.
     */
    describe('no room to make the file of a collection this build adds', () => {
        const ADDED = 'pmdHome';

        beforeEach(async () => {
            // The save as the build before had it: no such file on the disk.
            await new Promise<void>((resolve, reject) => {
                const version = (saveCollections({ info: () => undefined }) as unknown as Record<string, RxCollectionCreator>)[ADDED].schema.version;
                const request = device.factory.deleteDatabase(`rxdb-dexie-${name}--${version}--${ADDED}`);
                request.onsuccess = () => resolve();
                request.onerror = () => reject(new Error('not deleted'));
            });
            device.refusal = fullError;
            device.refuses = collection => collection === ADDED;
        });

        it('full storage, as a failed open the player is told of: nothing uploaded, and the save whole once there is room', async () => {
            const page = loadPage();
            page.signIn();
            await page.opened();

            expect(page.db.openFailure()).toMatchObject({ code: 'QuotaExceededError', collection: ADDED, storageFailed: false, storageDeleted: false });
            expect(page.isReady()).toBe(false);
            expect(degradations.mock.calls.map((call: unknown[]) => [call[0], call[2]])).toEqual([
                [SAVE_STORAGE_UNAVAILABLE_REPORT.where, expect.objectContaining({ storage: 'quota', 'save_db.collection': ADDED })],
            ]);
            expect(errors).not.toHaveBeenCalled();
            expect(puts()).toEqual([]);
            expect(cloud).toEqual(playedSave());

            device.refuses = () => false;
            const next = loadPage();
            await next.opened();
            expect(next.db.openFailure()).toBeNull();
            expect((await next.save.getRoster()).length).toBe(POKEMON);
            expect((await next.save.getProfile()).teamName).toBe('Team Played');
        });
    });

    it('a cloud restore that cannot delete the unreadable file never leaves half a save to push over the cloud', async () => {
        device.refuses = collection => collection === 'pmdRoster';
        const page = loadPage();
        page.signIn();
        await page.opened();
        // The dialog's "Replace this device's save", on a file that is still bad.
        expect(await page.sync.restoreIntoRecreatedDatabase(playedSave())).toBe(false);

        // The file opens again. What is on the device is 12 Pokémon and no profile.
        device.refuses = () => false;
        const next = loadPage();
        next.signIn();
        await next.opened();
        await next.sync.readyForPlay();

        expect(puts()).toEqual([]);
        expect(cloud).toEqual(playedSave());
        expect((await next.save.getProfile()).teamName).toBe('Team Played');
        expect((await next.save.getRoster()).length).toBe(POKEMON);
    });

    /**
     * PMD-ONLINE-HF: the same disk, met by a build that raised a collection's
     * schema version. The migration comes before the read above, and RxDB
     * tells nobody when it fails on a file it could not open or read
     * (`migratePromise` drops the error and waits for a status that is never
     * written), so the open waited out its 45 seconds and blamed another tab.
     */
    describe('by a build that has to migrate it first', () => {
        const MIGRATED = 'pmdProfile';
        const stored = (saveCollections({ info: () => undefined }) as unknown as Record<string, RxCollectionCreator>)[MIGRATED].schema.version;
        type File = (collection: string, version: number) => boolean;
        const oldFile: File = (collection, version) => collection === MIGRATED && version === stored;
        const newFile: File = (collection, version) => collection === MIGRATED && version === stored + 1;
        /** Where RxDB keeps how far the migration is. */
        const progressFile: File = collection => collection === `rx-migration-state-meta-${MIGRATED}-${stored}`;
        const internalStore: File = collection => collection === '_rxdb_internal';
        /** Played on this device and never uploaded. */
        const UNSENT = 121;
        /** What the 45 seconds are, in a test about the wait itself. Null, the real ones, in every other. */
        let bound: number | null;
        let rejectionListeners: NodeJS.UnhandledRejectionListener[];

        beforeEach(async () => {
            const page = loadPage();
            await page.opened();
            await page.save.mutateProfile(() => ({ patch: { money: UNSENT }, result: null }));
            await closePage(page.db);
            // The next deploy, as the e2e build plays it (`test-schema-bump.ts`).
            environment.debugHooks = true;
            (globalThis as Record<string, unknown>)[TEST_SCHEMA_BUMP_GLOBAL] = MIGRATED;
            bound = null;
            // A file that never answers also holds the close for its own bound.
            const waits: (number | undefined)[] = [SAVE_MIGRATION_TIMEOUT_MS, BALANCE.saveDeletedMidOpen.closeTimeoutMs];
            const real = globalThis.setTimeout;
            vi.spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void, ms?: number, ...args: unknown[]) =>
                real(run, bound !== null && waits.includes(ms) ? bound : ms, ...args)) as typeof setTimeout);
            sent.length = 0;
            // RxDB's replication leaves the device's errors on promises of its own
            // that nobody awaits. They reach the app's reporter, as they do in a
            // browser; anything else still fails the run.
            rejectionListeners = process.listeners('unhandledRejection');
            process.removeAllListeners('unhandledRejection');
            process.on('unhandledRejection', (reason, promise) => {
                if (isStorageDiskError(reason) || isQuotaExceededError(reason)) return reports.captureUnhandled(reason);
                for (const listener of rejectionListeners) listener(reason, promise);
            });
        });

        afterEach(() => {
            process.removeAllListeners('unhandledRejection');
            for (const listener of rejectionListeners) process.on('unhandledRejection', listener);
            environment.debugHooks = false;
            delete (globalThis as Record<string, unknown>)[TEST_SCHEMA_BUMP_GLOBAL];
        });

        /** The save `page` opened is all there, what was never uploaded too, and goes up whole. */
        async function expectWholeOn(page: ReturnType<typeof loadPage>): Promise<void> {
            expect(page.db.openFailure()).toBeNull();
            expect((await page.save.getRoster()).length).toBe(POKEMON);
            expect(await page.save.getProfile()).toMatchObject({ teamName: 'Team Played', money: UNSENT });
            await page.sync.readyForPlay();
            await page.sync.pushSnapshot();
            expect(cloud?.profile.money).toBe(UNSENT);
            expect(cloud?.roster.length).toBe(POKEMON);
        }

        /** The disk answers again, and the player reloads. */
        async function expectSaveWhole(): Promise<void> {
            device.refuses = () => false;
            device.ignores = () => false;
            const next = loadPage();
            next.signIn();
            await next.opened();
            await expectWholeOn(next);
        }

        /** The open failed as the disk's, and the cloud has what it had. */
        function expectDiskFailure(page: ReturnType<typeof loadPage>): void {
            const failure = page.db.openFailure()!;
            expect(failure).toMatchObject({
                code: 'UnknownError',
                collection: MIGRATED,
                detail: expect.stringContaining('Unable to open database file on disk') as string,
                storageFailed: false,
                storageDeleted: false,
            });
            expect(OTHER_TAB_CODES).not.toContain(failure.code);
            expect(degradations.mock.calls.map((call: unknown[]) => [call[0], call[2]])).toEqual([
                [SAVE_STORAGE_UNAVAILABLE_REPORT.where, expect.objectContaining({ storage: 'disk', 'save_db.collection': MIGRATED })],
            ]);
            expect(errors).not.toHaveBeenCalled();
            expect(page.isReady()).toBe(false);
            expect(puts()).toEqual([]);
            expect(cloud).toEqual(playedSave());
        }

        const MIGRATION_FILES: [string, File][] = [
            ['the version it migrates from', oldFile],
            ['the version it migrates to', newFile],
            ['the migration\'s own progress', progressFile],
        ];

        for (const [what, file] of MIGRATION_FILES) {
            it(`the browser opens ${what} on the second try: the migration goes on, and the player sees nothing`, async () => {
                device.refuses = (collection, nth, version) => file(collection, version) && nth <= TRIES_PER_OPEN;
                const page = loadPage();
                page.signIn();
                await page.opened();

                await expectWholeOn(page);
                expect(degradations).not.toHaveBeenCalled();
                expect(errors).not.toHaveBeenCalled();
            });
        }

        for (const [what, file] of [...MIGRATION_FILES, ['any of it', everyCollection]] as [string, File][]) {
            it(`the browser cannot open ${what}: the disk's failure at once, nothing uploaded and nothing lost`, async () => {
                device.refuses = (collection, _, version) => file(collection, version);
                const page = loadPage();
                page.signIn();
                await page.opened();

                expectDiskFailure(page);
                await expectSaveWhole();
            });
        }

        // Every transaction after Dexie's own on a connection; the second
        // number is one more, so a migration that has begun.
        for (const [what, file, from] of [
            ...MIGRATION_FILES.map(([what, file]) => [what, file, 2] as const),
            ['the version it migrates from, once counted,', oldFile, 3] as const,
        ]) {
            it(`${what} opens and cannot be read at first: it is opened again, and the migration goes on`, async () => {
                breakTransactions(file, (connection, nth) => connection === 1 && nth >= from);
                const page = loadPage();
                page.signIn();
                await page.opened();

                await expectWholeOn(page);
                expect(degradations).not.toHaveBeenCalled();
                expect(errors).not.toHaveBeenCalled();
            });

            it(`${what} opens and cannot be read: the disk's failure at once, nothing uploaded and nothing lost`, async () => {
                const mend = breakTransactions(file, (_, nth) => nth >= from);
                const page = loadPage();
                page.signIn();
                await page.opened();

                expectDiskFailure(page);
                mend();
                await expectSaveWhole();
            });
        }

        it('RxDB\'s own store stops being readable once the migration runs: the disk\'s failure at once', async () => {
            let migrating = false;
            const mend = breakTransactions((collection, version) => {
                migrating ||= oldFile(collection, version);
                return internalStore(collection, version);
            }, () => migrating);
            const page = loadPage();
            page.signIn();
            await page.opened();

            expectDiskFailure(page);
            mend();
            await expectSaveWhole();
        });

        /** The open failed as full storage, and the cloud has what it had. */
        async function expectStorageFull(page: ReturnType<typeof loadPage>): Promise<void> {
            // What RxDB left unhandled has reached the reporter too.
            await new Promise(resolve => setTimeout(resolve, 50));
            const failure = page.db.openFailure()!;
            expect(failure).toMatchObject({ code: 'QuotaExceededError', storageFailed: false, storageDeleted: false });
            expect(OTHER_TAB_CODES).not.toContain(failure.code);
            expect(degradations.mock.calls.map((call: unknown[]) => [call[0], call[2]])).toEqual([
                [SAVE_STORAGE_UNAVAILABLE_REPORT.where, expect.objectContaining({ storage: 'quota' })],
            ]);
            expect(errors).not.toHaveBeenCalled();
            expect(page.isReady()).toBe(false);
            expect(puts()).toEqual([]);
            expect(cloud).toEqual(playedSave());
        }

        const anyFile: File = () => true;
        for (const when of ['request', 'commit'] as const) {
            for (const [what, file, from] of [
                ['the version it migrates to', newFile, 1],
                ['the migration\'s own progress', progressFile, 1],
                ['the migration\'s own progress, once begun', progressFile, 2],
                // Five in all: the new version's own entry, then the migration's.
                ...[1, 2, 3, 4, 5].map(nth => [`RxDB's own store, from write ${nth}`, internalStore, nth] as const),
                ['any file', anyFile, 1],
            ] as const) {
                it(`no room for ${what} (the ${when} fails): full storage at once, nothing uploaded and nothing lost`, async () => {
                    const makeRoom = fillStorage(file, when, from);
                    const page = loadPage();
                    page.signIn();
                    await page.opened();

                    await expectStorageFull(page);
                    makeRoom();
                    await expectSaveWhole();
                });
            }
        }

        for (const [what, file] of [
            ['the version it migrates to', newFile],
            ['the migration\'s own progress', progressFile],
        ] as [string, File][]) {
            it(`no room to make the file of ${what}: full storage at once, nothing uploaded and nothing lost`, async () => {
                device.refusal = fullError;
                device.refuses = (collection, _, version) => file(collection, version);
                const page = loadPage();
                page.signIn();
                await page.opened();

                await expectStorageFull(page);
                await expectSaveWhole();
            });
        }

        it('a cloud restore with the storage still full never leaves half a save to push over the cloud', async () => {
            const makeRoom = fillStorage(anyFile, 'request');
            const page = loadPage();
            page.signIn();
            await page.opened();
            await expectStorageFull(page);
            // The dialog's "Replace this device's save".
            expect(await page.sync.restoreIntoRecreatedDatabase(playedSave()).catch(() => false)).toBe(false);

            makeRoom();
            const next = loadPage();
            next.signIn();
            await next.opened();
            await next.sync.readyForPlay();

            expect(puts()).toEqual([]);
            expect(cloud).toEqual(playedSave());
            expect((await next.save.getProfile()).teamName).toBe('Team Played');
            expect((await next.save.getRoster()).length).toBe(POKEMON);
        });

        it('a cloud restore over a migration the disk stopped never leaves half a save to push over the cloud', async () => {
            device.refuses = (collection, _, version) => oldFile(collection, version);
            const page = loadPage();
            page.signIn();
            await page.opened();
            // The dialog's "Replace this device's save", on a file that is still bad.
            expect(await page.sync.restoreIntoRecreatedDatabase(playedSave())).toBe(false);

            device.refuses = () => false;
            const next = loadPage();
            next.signIn();
            await next.opened();
            await next.sync.readyForPlay();

            expect(puts()).toEqual([]);
            expect(cloud).toEqual(playedSave());
            expect((await next.save.getProfile()).teamName).toBe('Team Played');
            expect((await next.save.getRoster()).length).toBe(POKEMON);
        });

        it('the browser cannot open the other collections, and the migration is never answered: the disk\'s failure, not another tab\'s', async () => {
            bound = 500;
            device.refuses = collection => everyCollection(collection) && collection !== MIGRATED;
            device.ignores = oldFile;
            const page = loadPage();
            page.signIn();
            await page.opened();

            expectDiskFailure(page);
            await expectSaveWhole();
        }, 15_000);

        for (const [what, arrange] of [
            ['with no disk error', () => undefined],
            // Refused once, then opened: no longer what holds the migration.
            ['with a file that opened on the second try', () => (device.refuses = (collection, nth, version) => oldFile(collection, version) && nth <= TRIES_PER_OPEN)],
        ] as [string, () => unknown][]) {
            it(`${what}, a migration that is never answered is still another tab's`, async () => {
                bound = 1_000;
                arrange();
                device.ignores = progressFile;
                const page = loadPage();
                page.signIn();
                await page.opened();

                expect(page.db.openFailure()).toMatchObject({ code: 'MIGRATION_TIMEOUT', collection: MIGRATED });
                expect(OTHER_TAB_CODES).toContain(page.db.openFailure()!.code);
                expect(puts()).toEqual([]);

                await expectSaveWhole();
            }, 15_000);
        }
    });
});
