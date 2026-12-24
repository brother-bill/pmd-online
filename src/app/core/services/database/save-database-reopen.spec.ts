import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { filter } from 'rxjs';
import { IDBFactory, IDBKeyRange, forceCloseDatabase } from 'fake-indexeddb';
import { createRxDatabase, fillWithDefaultSettings, type RxCollection, type RxDatabase, type RxStorage } from 'rxdb';
import { getRxStorageDexie } from 'rxdb/plugins/storage-dexie';
import { provideUiText } from '../i18n/ui-text';
import { DialogService } from '../dialog/dialog.service';
import { DatabaseService } from './database.service';
import type { SaveDatabaseOpenError } from './open-save-database';
import {
    SAVE_CLOSED_REPORT,
    SAVE_REOPENED_REPORT,
    SaveDatabaseClosedService,
    SaveNotWrittenError,
    closedSaveGuard,
    watchSaveConnection,
    type SaveClosedDetail,
    type SaveClosedVia,
    type SaveConnectionEvents,
} from './save-database-closed';
import { SaveReopen, boundedReopen, reopenTag, whenVisible, type SaveConnection, type SaveReopenOutcome } from './save-database-reopen';
import { SaveDatabaseFailureHostService } from './save-database-failure-host.service';
import { saveTestStorage, uniqueDbName } from './save-database.testing';
import { CrashReportService } from '../crash-report/crash-report.service';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { BALANCE } from '../../../shared/config/balance.config';
import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';

/**
 * The browser closing the save under the tab and the tab opening it again
 * in place (PMD-ONLINE-G: iOS, with the tab in the background). jsdom has no
 * IndexedDB, so the database is RxDB's memory storage dressed as Dexie
 * (`saveTestStorage`) and the connection is a stand-in for the `Dexie`
 * object the reopen calls `open()` on. `e2e/tests/save-reopen.spec.ts` does
 * the same over a real IndexedDB connection the page closes.
 */
describe('save database reopened after the browser closed it', () => {
    interface Note { id: string; text: string }

    /** A Dexie as far as the reopen can tell: one IndexedDB connection at a time. */
    function fakeConnection(open: () => Promise<void> = () => Promise.resolve()) {
        let idb: object | null = { generation: 0 };
        let generation = 0;
        const calls: string[] = [];
        const connection: SaveConnection = {
            backendDB: () => idb,
            close: options => {
                calls.push(`close:${options.disableAutoOpen}`);
                idb = null;
            },
            open: async () => {
                calls.push('open');
                await open();
                generation += 1;
                idb = { generation };
            },
        };
        return { connection, calls, current: () => idb };
    }

    /** The app's guard and the reopen's record over a database of notes. */
    async function openNotes(closed: SaveDatabaseClosedService, name = uniqueDbName('save-reopen')) {
        const reopen = new SaveReopen();
        const reached = { writes: 0 };
        // Off: this tab hears nothing of what is written, the way a database
        // emptied by the browser, or written while the tab was cut off, says
        // nothing. (The memory storage otherwise shares one change stream
        // between tabs on a name.)
        const hearing = { on: true };
        const base = saveTestStorage();
        const counted: RxStorage<unknown, unknown> = {
            ...base,
            async createStorageInstance(params) {
                const instance = await base.createStorageInstance(params);
                const bulkWrite = instance.bulkWrite.bind(instance);
                instance.bulkWrite = (rows, context) => {
                    reached.writes += 1;
                    return bulkWrite(rows, context);
                };
                const changeStream = instance.changeStream.bind(instance);
                instance.changeStream = () => changeStream().pipe(filter(() => hearing.on));
                return instance;
            },
        };
        const storage = closedSaveGuard(counted, () => closed.writable(), instance => reopen.track(instance));
        const db = await createRxDatabase({ name, storage, multiInstance: false });
        const { notes } = await db.addCollections({
            notes: {
                schema: {
                    version: 0,
                    primaryKey: 'id',
                    type: 'object',
                    properties: { id: { type: 'string', maxLength: 40 }, text: { type: 'string' } },
                    required: ['id', 'text'],
                },
            },
        });
        return { db, name, notes: notes as RxCollection<Note>, reopen, reached, hearing };
    }

    /** A second tab on the same database that tells the first nothing: what changes it under a closed connection. */
    async function otherTab(name: string): Promise<{ db: RxDatabase; notes: RxCollection<Note> }> {
        const db = await createRxDatabase({ name, storage: saveTestStorage('b'), multiInstance: false });
        const { notes } = await db.addCollections({
            notes: {
                schema: {
                    version: 0,
                    primaryKey: 'id',
                    type: 'object',
                    properties: { id: { type: 'string', maxLength: 40 }, text: { type: 'string' } },
                    required: ['id', 'text'],
                },
            },
        });
        return { db, notes: notes as RxCollection<Note> };
    }

    function closedService(): SaveDatabaseClosedService {
        TestBed.configureTestingModule({});
        return TestBed.inject(SaveDatabaseClosedService);
    }

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('a write made while the save reopens waits, and lands once it is open again', async () => {
        const closed = closedService();
        const { db, notes, reopen, reached } = await openNotes(closed);
        await notes.insert({ id: 'before', text: 'kept' });
        await reopen.readAll();
        const { connection, calls } = fakeConnection();
        reopen.connectionCreated(connection);

        expect(closed.markReopening(1_000)).toBe(true);
        expect(closed.markReopening(2_000)).toBe(false);
        expect(closed.closedAt()).toBe(1_000);
        reopen.connectionClosed(connection);
        const writesBefore = reached.writes;
        let landed = false;
        const waiting = notes.insert({ id: 'during', text: 'held' }).then(() => (landed = true));
        await new Promise(resolve => setTimeout(resolve, 10));
        expect(landed).toBe(false);
        expect(reached.writes).toBe(writesBefore);

        const outcome = await reopen.reopen();
        expect(outcome).toEqual({ ok: true, connections: 1 });
        // Still on the connection that closed: dropped, keeping the Dexie usable, then opened.
        expect(calls).toEqual(['close:false', 'open']);
        expect(closed.markReopened()).toBe(true);
        await waiting;
        expect(landed).toBe(true);
        expect(closed.state()).toBe('open');
        expect(closed.closedAt()).toBeNull();
        expect((await notes.findOne('during').exec())?.text).toBe('held');
        await db.close();
    });

    it('opens every closed connection at once, not one after another (a loaded page pays a frame a step)', async () => {
        const closed = closedService();
        const { db, reopen } = await openNotes(closed);
        await reopen.readAll();
        let started = 0;
        let release!: () => void;
        const gate = new Promise<void>(resolve => (release = resolve));
        const connections = [0, 1, 2].map(() =>
            fakeConnection(() => {
                started += 1;
                return gate;
            }),
        );
        for (const { connection } of connections) reopen.connectionClosed(connection);
        const outcome = reopen.reopen();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(started).toBe(3);
        release();
        expect(await outcome).toEqual({ ok: true, connections: 3 });
        await db.close();
    });

    it('reads every collection at once to check them, and still names the first that changed', async () => {
        const reopen = new SaveReopen();
        const answers: (() => void)[] = [];
        const instance = (collectionName: string, rows: { id: string; _rev: string; _deleted: boolean }[]) => {
            const fake = {
                collectionName,
                schema: { primaryKey: 'id' },
                changeStream: () => ({ subscribe: () => ({ unsubscribe: () => undefined }) }),
                close: () => Promise.resolve(),
                remove: () => Promise.resolve(),
                getChangedDocumentsSince: () =>
                    new Promise(resolve => answers.push(() => resolve({ documents: rows, checkpoint: null }))),
            };
            return fake as unknown as Parameters<SaveReopen['track']>[0];
        };
        const first = [{ id: 'a', _rev: '1-a', _deleted: false }];
        const second = [{ id: 'b', _rev: '1-b', _deleted: false }];
        reopen.track(instance('first', first));
        reopen.track(instance('second', second));
        const reading = reopen.readAll();
        await new Promise(resolve => setTimeout(resolve, 0));
        for (const answer of answers.splice(0)) answer();
        await reading;

        // Both collections at other revisions now: the first tracked is the one named.
        second[0]._rev = '2-b';
        first[0]._rev = '2-a';
        const verdict = reopen.verify();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(answers).toHaveLength(2);
        for (const answer of answers.splice(0).reverse()) answer();
        expect(await verdict).toEqual({ ok: false, reason: 'changed', collection: 'first' });
    });

    it('leaves the roster rows\' replication bookkeeping out of the check: opened after the read, it has nothing to be held to', async () => {
        const closed = closedService();
        const { db, reopen } = await openNotes(closed);
        await reopen.readAll();
        const late = (collectionName: string) => ({
            collectionName,
            schema: { primaryKey: 'id' },
            changeStream: () => ({ subscribe: () => ({ unsubscribe: () => undefined }) }),
            close: () => Promise.resolve(),
            remove: () => Promise.resolve(),
        }) as unknown as Parameters<SaveReopen['track']>[0];
        reopen.track(late('rx-replication-meta-0a1b'));
        expect(await reopen.verify()).toBeNull();
        reopen.track(late('late'));
        expect(await reopen.verify()).toEqual({ ok: false, reason: 'unverified', collection: 'late' });
        await db.close();
    });

    it('a connection Dexie already opened again is waited for, not closed', async () => {
        const closed = closedService();
        const { db, reopen } = await openNotes(closed);
        await reopen.readAll();
        const { connection, calls } = fakeConnection();
        reopen.connectionClosed(connection);
        await connection.open();
        calls.length = 0;
        expect(await reopen.reopen()).toEqual({ ok: true, connections: 1 });
        expect(calls).toEqual(['open']);
        await db.close();
    });

    it('keeps up with every write the tab makes, so its own writes never read as a change', async () => {
        const closed = closedService();
        const { db, notes, reopen } = await openNotes(closed);
        await notes.insert({ id: 'a', text: '1' });
        // Writes racing the first read: the change stream wins over it.
        const reading = reopen.readAll();
        await notes.insert({ id: 'b', text: '2' });
        await reading;
        await notes.findOne('a').incrementalPatch({ text: '1b' });
        await notes.findOne('b').remove();
        await notes.insert({ id: 'c', text: '3' });
        expect(await reopen.verify()).toBeNull();
        await db.close();
    });

    it('a database emptied under the closed connection is not written into: the save stays closed', async () => {
        const closed = closedService();
        const { db, name, notes, reopen, reached, hearing } = await openNotes(closed);
        await notes.bulkInsert([{ id: 'a', text: '1' }, { id: 'b', text: '2' }]);
        await reopen.readAll();
        const { connection } = fakeConnection();
        hearing.on = false;

        closed.markReopening();
        reopen.connectionClosed(connection);
        const refused = notes.insert({ id: 'during', text: 'held' });
        const writesBefore = reached.writes;
        // What eviction, or the browser's "delete site data", leaves behind.
        const other = await otherTab(name);
        await other.notes.find().remove();

        const outcome = await reopen.reopen();
        expect(outcome).toEqual({ ok: false, reason: 'changed', collection: 'notes' });
        expect(reopenTag(outcome)).toBe('changed:notes');
        closed.markClosed();
        await expect(refused).rejects.toBeInstanceOf(SaveNotWrittenError);
        expect(reached.writes).toBe(writesBefore);
        await other.db.close();
        await db.close();
    });

    it('another tab\'s writes the tab heard are kept up with; one it never heard of counts as a change', async () => {
        const closed = closedService();
        const { db, name, notes, reopen, hearing } = await openNotes(closed);
        await notes.insert({ id: 'a', text: '1' });
        await reopen.readAll();
        const other = await otherTab(name);
        await other.notes.insert({ id: 'heard', text: 'y' });
        expect(await reopen.verify()).toBeNull();
        hearing.on = false;
        await other.notes.insert({ id: 'unseen', text: 'x' });
        expect(await reopen.verify()).toEqual({ ok: false, reason: 'changed', collection: 'notes' });
        await other.db.close();
        await db.close();
    });

    it('a collection never read before the close cannot be checked, so it is not trusted', async () => {
        const closed = closedService();
        const { db, reopen } = await openNotes(closed);
        const { connection } = fakeConnection();
        reopen.connectionClosed(connection);
        const outcome = await reopen.reopen();
        expect(outcome.ok).toBe(false);
        expect(outcome).toMatchObject({ reason: 'unverified' });
        await db.close();
    });

    it('a connection that will not open again keeps the save closed', async () => {
        const closed = closedService();
        const { db, reopen } = await openNotes(closed);
        await reopen.readAll();
        const { connection } = fakeConnection(() => Promise.reject(new Error('Connection to Indexed Database server lost')));
        reopen.connectionClosed(connection);
        const outcome = await reopen.reopen();
        expect(outcome).toMatchObject({ ok: false, reason: 'open-failed' });
        expect(reopenTag(outcome)).toBe('open-failed');
        await db.close();
    });

    it('stops tracking a collection when it closes (a migration, a recreate)', async () => {
        const closed = closedService();
        const { db, reopen } = await openNotes(closed);
        await reopen.readAll();
        await db.close();
        expect(await reopen.verify()).toBeNull();
    });

    it('waits for the tab to be visible, and gives a reopen a bound', async () => {
        const listeners = new Set<() => void>();
        const doc = {
            visibilityState: 'hidden' as DocumentVisibilityState,
            addEventListener: (_: string, listener: () => void) => void listeners.add(listener),
            removeEventListener: (_: string, listener: () => void) => void listeners.delete(listener),
        };
        let visible = false;
        const waiting = whenVisible(doc as unknown as Document).then(() => (visible = true));
        for (const listener of listeners) listener();
        await Promise.resolve();
        expect(visible).toBe(false);
        doc.visibilityState = 'visible';
        for (const listener of [...listeners]) listener();
        await waiting;
        expect(visible).toBe(true);
        expect(listeners.size).toBe(0);
        await expect(whenVisible(undefined)).resolves.toBeUndefined();

        vi.useFakeTimers();
        const never = new Promise<SaveReopenOutcome>(() => undefined);
        const bounded = boundedReopen(never, 50);
        await vi.advanceTimersByTimeAsync(50);
        await expect(bounded).resolves.toEqual({ ok: false, reason: 'timeout' });
    });

    /** A Dexie as `watchSaveConnection` sees it: `opened` is Dexie holding a new connection. */
    function watchedDexie() {
        let held: EventTarget | null = null;
        let ready!: () => void;
        const seen: SaveClosedVia[] = [];
        watchSaveConnection(
            {
                on: (event: string, listener: () => void) => {
                    if (event === 'ready') ready = listener;
                },
                backendDB: () => held,
            },
            'rxdb-dexie-pmd_online_db--9--pmdProfile',
            via => seen.push(via),
        );
        return {
            seen,
            opened(): EventTarget {
                held = new EventTarget();
                ready();
                return held;
            },
            dropped: () => { held = null; },
        };
    }

    it('passes on a close only from the connection Dexie holds now: a late one from a replaced connection is dropped', () => {
        const dexie = watchedDexie();
        const first = dexie.opened();
        first.dispatchEvent(new Event('close'));
        expect(dexie.seen).toEqual(['close']);
        const second = dexie.opened();
        first.dispatchEvent(new Event('close'));
        expect(dexie.seen).toEqual(['close']);
        second.dispatchEvent(new Event('close'));
        expect(dexie.seen).toEqual(['close', 'close']);
    });

    it('passes on a close that comes while Dexie holds no connection: it dropped the one that closed, and nothing replaced it', () => {
        const dexie = watchedDexie();
        const first = dexie.opened();
        dexie.dropped();
        first.dispatchEvent(new Event('close'));
        expect(dexie.seen).toEqual(['close']);
    });

    /** One collection's storage on the installed Dexie, open, over an in-memory IndexedDB. */
    async function realDexie(onCreate: (dexie: SaveConnection & SaveConnectionEvents, name: string) => void = () => undefined) {
        let dexie!: SaveConnection & SaveConnectionEvents;
        const storage = getRxStorageDexie({
            indexedDB: new IDBFactory(),
            IDBKeyRange,
            onCreate: (db, name) => {
                dexie = db;
                onCreate(db, name);
            },
        });
        const schema = { version: 0, primaryKey: 'id', type: 'object', properties: { id: { type: 'string', maxLength: 20 } } } as const;
        const instance = await storage.createStorageInstance({
            databaseInstanceToken: 'token', databaseName: uniqueDbName('own-close'), collectionName: 'pmdProfile',
            schema: fillWithDefaultSettings(schema as never), options: {}, multiInstance: false, devMode: false,
        });
        await instance.findDocumentsById(['main'], true);
        // What the browser does: the connection dies, and says so itself.
        const closeLikeTheBrowser = () => forceCloseDatabase(dexie.backendDB() as Parameters<typeof forceCloseDatabase>[0]);
        return { dexie, instance, closeLikeTheBrowser };
    }

    it('hears the installed Dexie: the browser\'s close, on every connection it opens, and never the tab\'s own', async () => {
        const seen: SaveClosedVia[] = [];
        const { dexie, instance, closeLikeTheBrowser } = await realDexie((db, name) => watchSaveConnection(db, name, via => seen.push(via)));

        closeLikeTheBrowser();
        await vi.waitFor(() => expect(seen).toEqual(['close']));
        await dexie.open();
        closeLikeTheBrowser();
        await vi.waitFor(() => expect(seen).toEqual(['close', 'close']));

        // The tab's own: Dexie's `close()`, and the removal a migration ends in.
        await dexie.open();
        dexie.close({ disableAutoOpen: false });
        await dexie.open();
        await instance.remove();
        expect(seen).toEqual(['close', 'close']);
    });

    it('hears the browser close a Dexie that was already open when the watch began', async () => {
        const seen: SaveClosedVia[] = [];
        const { dexie, closeLikeTheBrowser } = await realDexie();
        watchSaveConnection(dexie, dexie.name, via => seen.push(via));
        await Promise.resolve();
        closeLikeTheBrowser();
        await vi.waitFor(() => expect(seen).toEqual(['close']));
        await dexie.open();
        closeLikeTheBrowser();
        await vi.waitFor(() => expect(seen).toEqual(['close', 'close']));
    });

    it('says nothing, and does not throw into the open, when Dexie holds no connection by the time it is told', () => {
        const seen: SaveClosedVia[] = [];
        let ready!: () => void;
        watchSaveConnection(
            { on: (event: string, listener: () => void) => { if (event === 'ready') ready = listener; }, backendDB: () => null },
            'rxdb-dexie-pmd_online_db--9--pmdProfile',
            via => seen.push(via),
        );
        expect(ready).not.toThrow();
        expect(seen).toEqual([]);
    });

    it('never opens again a database this tab removed', async () => {
        const reopen = new SaveReopen();
        const removed = fakeConnection();
        const kept = fakeConnection();
        reopen.connectionCreated({ ...removed.connection, name: 'removed' });
        reopen.connectionCreated({ ...kept.connection, name: 'kept' });
        for (const { connection } of [removed, kept]) connection.close({ disableAutoOpen: true });
        reopen.connectionRemoved('removed');
        expect(reopen.markDisconnected()).toBe(1);
        await reopen.reopen();
        expect(removed.calls).not.toContain('open');
        expect(kept.calls).toContain('open');
    });

    it('marks the connections Dexie no longer holds for the reopen, leaving out the ones it is told to', async () => {
        const reopen = new SaveReopen();
        const held = fakeConnection();
        const lost = fakeConnection();
        const retired = fakeConnection();
        lost.connection.close({ disableAutoOpen: false });
        retired.connection.close({ disableAutoOpen: false });
        reopen.connectionCreated(held.connection);
        reopen.connectionCreated(lost.connection);
        reopen.connectionCreated(retired.connection);

        expect(reopen.markDisconnected(connection => connection !== retired.connection)).toBe(1);
        expect(reopen.markDisconnected(connection => connection !== retired.connection)).toBe(0);
        expect(await reopen.reopen()).toEqual({ ok: true, connections: 1 });
        expect(lost.calls).toEqual(['close:false', 'open']);
        expect(held.calls).toEqual([]);
        expect(retired.calls).toEqual(['close:false']);
    });

    describe('in the game', () => {
        function make() {
            const confirm = vi.fn<(data: ConfirmData) => Promise<boolean>>().mockResolvedValue(true);
            TestBed.configureTestingModule({
                providers: [
                    { provide: DatabaseService, useValue: { openFailure: signal<SaveDatabaseOpenError | null>(null) } },
                    { provide: DialogService, useValue: { open: vi.fn(), confirm } },
                    provideUiText(),
                    { provide: TranslateService, useValue: { instant: (key: string) => key } },
                    { provide: PAGE_RELOAD, useValue: vi.fn() },
                ],
            });
            const host = TestBed.inject(SaveDatabaseFailureHostService);
            const closed = TestBed.inject(SaveDatabaseClosedService);
            const reports = TestBed.inject(CrashReportService);
            const degradations = vi.spyOn(reports, 'captureDegradation');
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            vi.spyOn(console, 'info').mockImplementation(() => undefined);
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            host.installHost();
            return { closed, reports, degradations, confirm };
        }

        async function settle(): Promise<void> {
            TestBed.tick();
            await Promise.resolve();
            await Promise.resolve();
        }

        it('asks nothing while the save reopens, and puts Reload up only when the reopen fails', async () => {
            const { closed, reports, degradations, confirm } = make();
            closed.markReopening();
            await settle();
            expect(confirm).not.toHaveBeenCalled();

            // A read that met the dead connection meanwhile is the close itself, not a new one.
            reports.reportSaveClosed('write', { at: 'hub/owed-grants' });
            expect(closed.state()).toBe('reopening');
            expect(degradations).not.toHaveBeenCalled();

            reports.reportSaveClosed('close', { collection: 'pmdRoster', reopen: 'changed:pmdRoster' });
            await settle();
            expect(closed.state()).toBe('closed');
            expect(confirm).toHaveBeenCalledTimes(1);
            expect(degradations).toHaveBeenCalledWith(SAVE_CLOSED_REPORT.where, SAVE_CLOSED_REPORT.message, {
                via: 'close',
                collection: 'pmdRoster',
                reopen: 'changed:pmdRoster',
                build: 'dev',
                visibility: 'visible',
            });
        });

        it('a save deleted under the tab while it reopens is closed for good: there is nothing to reopen', async () => {
            const { closed, reports, degradations, confirm } = make();
            closed.markReopening();
            reports.reportSaveClosed('write', { at: 'hub/owed-grants', change: 'delete' });
            await settle();
            expect(closed.state()).toBe('closed');
            expect(confirm).toHaveBeenCalledTimes(1);
            expect(degradations).toHaveBeenCalledWith(SAVE_CLOSED_REPORT.where, SAVE_CLOSED_REPORT.message, expect.objectContaining({ via: 'close', change: 'delete', reopen: 'deleted', at: 'hub/owed-grants' }));
        });

        it('a reopen that worked is reported once a page, as information, and never hides a later failure', async () => {
            const { closed, reports, degradations, confirm } = make();
            reports.reportSaveReopened({ collection: '_rxdb_internal', reopen: 'ok' });
            reports.reportSaveReopened({ collection: '_rxdb_internal', reopen: 'ok' });
            expect(degradations).toHaveBeenCalledTimes(2);
            expect(degradations).toHaveBeenNthCalledWith(1, SAVE_REOPENED_REPORT.where, SAVE_REOPENED_REPORT.message, {
                via: 'close',
                collection: '_rxdb_internal',
                reopen: 'ok',
                build: 'dev',
                visibility: 'visible',
            }, 'info');
            await settle();
            expect(confirm).not.toHaveBeenCalled();

            reports.reportSaveClosed('close', { reopen: 'timeout' });
            await settle();
            expect(confirm).toHaveBeenCalledTimes(1);
            expect(closed.isLost()).toBe(true);
        });
    });

    describe('DatabaseService', () => {
        /** The service with its reopen swapped for a stand-in, and a save it believes open. */
        async function service(outcomes: SaveReopenOutcome[]) {
            TestBed.configureTestingModule({});
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const db = TestBed.runInInjectionContext(() => new DatabaseService());
            // jsdom has no IndexedDB: let the service's own open fail before the clock is faked.
            await vi.waitFor(() => expect(db.openFailure()).not.toBeNull());
            vi.useFakeTimers();
            const reports = TestBed.inject(CrashReportService);
            const closed = TestBed.inject(SaveDatabaseClosedService);
            const reportSaveClosed = vi.spyOn(reports, 'reportSaveClosed').mockImplementation(() => void closed.markClosed());
            const reportSaveReopened = vi.spyOn(reports, 'reportSaveReopened').mockImplementation(() => undefined);
            const stand = {
                closedCount: 0,
                connectionClosed: vi.fn(),
                reopen: vi.fn(async () => outcomes.shift() ?? { ok: true, connections: 1 }),
            };
            const internals = db as unknown as {
                database: object;
                reopen: typeof stand;
                saveConnectionClosed(via: SaveClosedVia, detail: SaveClosedDetail, dexieName?: string, connection?: SaveConnection): void;
            };
            internals.database = {};
            internals.reopen = stand;
            return { db, closed, stand, reportSaveClosed, reportSaveReopened, connectionClosed: (via: SaveClosedVia, detail: SaveClosedDetail, connection?: SaveConnection) =>
                internals.saveConnectionClosed.call(db, via, detail, 'rxdb-dexie-pmd_online_db--0--pmdProfile', connection) };
        }

        function setVisibility(state: DocumentVisibilityState): void {
            Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
            document.dispatchEvent(new Event('visibilitychange'));
        }

        afterEach(() => {
            delete (document as unknown as { visibilityState?: unknown }).visibilityState;
        });

        it('a close while hidden waits for the tab to come back, then reopens and lets the writes through', async () => {
            const { closed, stand, reportSaveClosed, reportSaveReopened, connectionClosed } = await service([]);
            setVisibility('hidden');
            const { connection } = fakeConnection();
            connectionClosed('close', { collection: '_rxdb_internal' }, connection);
            connectionClosed('close', { collection: 'pmdRoster' }, connection);
            expect(stand.connectionClosed).toHaveBeenCalledTimes(2);
            expect(closed.state()).toBe('reopening');
            const write = closed.writable();
            expect(write).toBeInstanceOf(Promise);

            await vi.advanceTimersByTimeAsync(BALANCE.saveReopen.settleMs * 4);
            expect(stand.reopen).not.toHaveBeenCalled();

            setVisibility('visible');
            await vi.advanceTimersByTimeAsync(BALANCE.saveReopen.settleMs);
            expect(stand.reopen).toHaveBeenCalledTimes(1);
            await expect(write).resolves.toBe(true);
            expect(closed.state()).toBe('open');
            expect(reportSaveClosed).not.toHaveBeenCalled();
            expect(reportSaveReopened).toHaveBeenCalledWith({ collection: '_rxdb_internal', reopen: 'ok' }, 'close');
        });

        it('a reopen that fails closes the save for good, with why', async () => {
            const { closed, reportSaveClosed, connectionClosed } = await service([{ ok: false, reason: 'changed', collection: 'pmdRoster' }]);
            const { connection } = fakeConnection();
            connectionClosed('close', { collection: '_rxdb_internal' }, connection);
            const write = closed.writable();
            await vi.advanceTimersByTimeAsync(BALANCE.saveReopen.settleMs);
            expect(reportSaveClosed).toHaveBeenCalledWith('close', { collection: '_rxdb_internal', reopen: 'changed:pmdRoster' });
            await expect(write).resolves.toBe(false);
            expect(closed.isLost()).toBe(true);

            // Once closed for good, a later close is not reopened from.
            connectionClosed('close', { collection: 'pmdProfile' }, connection);
            expect(closed.isLost()).toBe(true);
        });

        it('a connection that closes after the reopen had looked gets another pass', async () => {
            const { closed, stand, connectionClosed } = await service([]);
            stand.reopen.mockImplementationOnce(async () => {
                stand.closedCount = 1;
                return { ok: true, connections: 1 };
            });
            stand.reopen.mockImplementationOnce(async () => {
                stand.closedCount = 0;
                return { ok: true, connections: 1 };
            });
            connectionClosed('close', {}, fakeConnection().connection);
            await vi.advanceTimersByTimeAsync(BALANCE.saveReopen.settleMs);
            expect(stand.reopen).toHaveBeenCalledTimes(2);
            expect(closed.state()).toBe('open');
        });

        it('a versionchange is never reopened from, and one during a reopen ends it', async () => {
            const { closed, stand, reportSaveClosed, reportSaveReopened, connectionClosed } = await service([]);
            setVisibility('hidden');
            connectionClosed('close', {}, fakeConnection().connection);
            connectionClosed('versionchange', { collection: 'pmdProfile', change: 'delete' });
            expect(reportSaveClosed).toHaveBeenCalledWith('versionchange', { collection: 'pmdProfile', change: 'delete' });
            expect(closed.isLost()).toBe(true);
            setVisibility('visible');
            await vi.advanceTimersByTimeAsync(BALANCE.saveReopen.settleMs);
            expect(stand.reopen).toHaveBeenCalledTimes(1);
            expect(reportSaveReopened).not.toHaveBeenCalled();
            expect(closed.isLost()).toBe(true);
        });

        it('a guarded save write still starts while the save reopens: its writes wait in the guard', async () => {
            const { db, closed } = await service([]);
            closed.markReopening();
            const write = vi.fn(async () => 'written');
            expect(await db.withSaveMutation(db.saveGeneration, () => true, write)).toBe('written');
        });
    });
});
