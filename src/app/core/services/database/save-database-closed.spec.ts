import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { provideUiText } from '../i18n/ui-text';
import { createRxDatabase, type RxCollection, type RxDatabase, type RxStorage } from 'rxdb';
import { DialogService } from '../dialog/dialog.service';
import { DatabaseService } from './database.service';
import type { SaveDatabaseOpenError } from './open-save-database';
import {
    SAVE_CLOSED_REPORT,
    SaveDatabaseClosedService,
    SaveNotWrittenError,
    closedSaveGuard,
    isDatabaseClosedError,
    isReopenableClosedError,
    markRetried,
    saveCollectionOf,
    watchSaveConnection,
    type SaveClosedDetail,
    type SaveClosedVia,
} from './save-database-closed';
import { SaveDatabaseFailureHostService } from './save-database-failure-host.service';
import { saveTestStorage, uniqueDbName } from './save-database.testing';
import { CrashReportService, saveClosedTags } from '../crash-report/crash-report.service';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';

/**
 * The save closed under a running tab (#3123; Sentry PMD-ONLINE-5 and -8):
 * Dexie's `DatabaseClosedError` on every write from then on. One report, as a
 * degradation; no write reaches the storage after it; and one prompt whose
 * only way out is Reload, saying from when progress was not kept.
 */
describe('save database closed under the tab', () => {
    /** What Dexie throws once its connection is gone. */
    function dexieClosedError(): Error {
        return Object.assign(new Error('Database has been closed'), { name: 'DatabaseClosedError' });
    }

    /** The same, as RxDB hands it on (wrapped in `parameters.error`). */
    function closedError(): Error {
        return Object.assign(new Error('RxError (SNH)'), { parameters: { error: dexieClosedError() } });
    }

    function make() {
        const confirm = vi.fn<(data: ConfirmData) => Promise<boolean>>();
        const reload = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: DatabaseService, useValue: { openFailure: signal<SaveDatabaseOpenError | null>(null) } },
                { provide: DialogService, useValue: { open: vi.fn(), confirm } },
                provideUiText(),
                { provide: TranslateService, useValue: { instant: (key: string, params?: { time?: string }) => (params?.time ? `${key} ${params.time}` : key) } },
                { provide: PAGE_RELOAD, useValue: reload },
            ],
        });
        const host = TestBed.inject(SaveDatabaseFailureHostService);
        const closed = TestBed.inject(SaveDatabaseClosedService);
        const reports = TestBed.inject(CrashReportService);
        const errors = vi.spyOn(reports, 'captureException').mockImplementation(() => undefined);
        const degradations = vi.spyOn(reports, 'captureDegradation');
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        return { host, closed, reports, errors, degradations, confirm, reload };
    }

    /** Let the host's effect run and the prompt's await settle. */
    async function settle(): Promise<void> {
        TestBed.tick();
        await Promise.resolve();
        await Promise.resolve();
    }

    /**
     * The app's storage stack over a stand-in for Dexie (jsdom has no
     * IndexedDB): `closedSaveGuard` on top, as `DatabaseService` builds it,
     * over a storage whose connection `closeUnder` takes away the way the
     * browser does. After that every write that reaches it fails with
     * Dexie's error, and, unless `silently`, the connection's `close` event
     * fires into `watchSaveConnection`. `reached` counts the writes that got to
     * the storage at all.
     */
    function closableSaveStorage(writable: () => boolean | Promise<boolean>, onClosed: (via: SaveClosedVia, detail: SaveClosedDetail) => void) {
        const base = saveTestStorage();
        const connections: EventTarget[] = [];
        const state = { reached: 0, closedUnder: false };
        const dexieLike: RxStorage<unknown, unknown> = {
            ...base,
            async createStorageInstance(params) {
                const instance = await base.createStorageInstance(params);
                const connection = new EventTarget();
                connections.push(connection);
                watchSaveConnection(
                    { on: (event: string, listener: () => void) => { if (event === 'ready') listener(); }, backendDB: () => connection },
                    `rxdb-dexie-${params.databaseName}--${params.schema.version}--${params.collectionName}`,
                    onClosed,
                );
                const bulkWrite = instance.bulkWrite.bind(instance);
                instance.bulkWrite = (rows, context) => {
                    state.reached += 1;
                    return state.closedUnder ? Promise.reject(dexieClosedError()) : bulkWrite(rows, context);
                };
                return instance;
            },
        };
        return {
            storage: closedSaveGuard(dexieLike, writable),
            state,
            closeUnder(silently = false) {
                state.closedUnder = true;
                if (!silently) for (const connection of connections) connection.dispatchEvent(new Event('close'));
            },
        };
    }

    interface Note { id: string; text: string }
    async function openNotes(storage: RxStorage<unknown, unknown>): Promise<{ db: RxDatabase; notes: RxCollection<Note> }> {
        const db = await createRxDatabase({ name: uniqueDbName('save-closed'), storage, multiInstance: false });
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

    afterEach(() => TestBed.resetTestingModule());

    it('knows the error however it is wrapped, and nothing else', () => {
        expect(isDatabaseClosedError(closedError())).toBe(true);
        expect(isDatabaseClosedError(new SaveNotWrittenError())).toBe(true);
        expect(isDatabaseClosedError(new Error('RxStorageInstanceDexie is closed pmd_online_db-pmdProfile'))).toBe(true);
        expect(isDatabaseClosedError({ name: 'BulkError', failures: [closedError()] })).toBe(true);
        expect(isDatabaseClosedError({ name: 'BulkError', failures: [new Error('QuotaExceededError')] })).toBe(false);
        expect(isDatabaseClosedError(new Error('QuotaExceededError'))).toBe(false);
        expect(isDatabaseClosedError('Database has been closed')).toBe(false);
    });

    it('reopens only from a connection Dexie lost, and only once a call (PMD-ONLINE-G)', () => {
        expect(isReopenableClosedError(dexieClosedError())).toBe(true);
        expect(isReopenableClosedError(closedError())).toBe(true);
        expect(isReopenableClosedError({ name: 'BulkError', failures: [dexieClosedError()] })).toBe(true);
        // This tab's own refusal, RxDB closing a collection or its instance: nothing to reopen.
        expect(isReopenableClosedError(new SaveNotWrittenError())).toBe(false);
        expect(isReopenableClosedError(Object.assign(new Error('RxError (COL21)'), { code: 'COL21' }))).toBe(false);
        expect(isReopenableClosedError(new Error('RxStorageInstanceDexie is closed pmd_online_db-pmdProfile'))).toBe(false);
        expect(isReopenableClosedError(new Error('QuotaExceededError'))).toBe(false);
        // Met again on the retry after a reopen, however it was wrapped on the way up.
        const again = dexieClosedError();
        markRetried(again);
        expect(isReopenableClosedError(again)).toBe(false);
        expect(isReopenableClosedError(Object.assign(new Error('RxError (SNH)'), { parameters: { error: again } }))).toBe(false);
    });

    it('a call that met a lost connection is made once more after the reopen; one the reopen could not mend gets its error', async () => {
        const reopens: SaveClosedDetail[] = [];
        let gate: boolean | Promise<boolean> = true;
        const failures = [dexieClosedError()];
        const base = saveTestStorage();
        const storage: RxStorage<unknown, unknown> = {
            ...base,
            async createStorageInstance(params) {
                const instance = await base.createStorageInstance(params);
                const count = instance.count.bind(instance);
                instance.count = query => {
                    const failure = failures.shift();
                    return failure ? Promise.reject(failure) : count(query);
                };
                return instance;
            },
        };
        let release!: (open: boolean) => void;
        const guarded = closedSaveGuard(storage, () => gate, undefined, detail => {
            reopens.push(detail);
            gate = new Promise<boolean>(resolve => (release = resolve));
            return true;
        });
        const db = await createRxDatabase({ name: uniqueDbName('save-retry'), storage: guarded, multiInstance: false });
        const { notes } = await db.addCollections({
            notes: {
                schema: {
                    version: 0,
                    primaryKey: 'id',
                    type: 'object',
                    properties: { id: { type: 'string', maxLength: 40 } },
                    required: ['id'],
                },
            },
        });
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        await notes.insert({ id: 'a' });

        const counted = notes.count().exec();
        await vi.waitFor(() => expect(reopens).toEqual([{ collection: 'notes', at: 'storage/count' }]));
        release(true);
        await expect(counted).resolves.toBe(1);

        const lost = dexieClosedError();
        failures.push(lost);
        gate = true;
        // Another query: RxDB answers a repeat of the last one from its cache.
        const refused = notes.count({ selector: { id: 'a' } }).exec();
        await vi.waitFor(() => expect(reopens).toHaveLength(2));
        release(false);
        await expect(refused).rejects.toBe(lost);
        await db.close();
    });

    it('a storage closed mid-session: the prompt, one degradation report, and no write reaches the storage after', async () => {
        const { host, closed, reports, errors, degradations, confirm, reload } = make();
        let answer!: (reload: boolean) => void;
        confirm.mockImplementation(() => new Promise(resolve => (answer = resolve)));
        host.installHost();
        const save = closableSaveStorage(() => closed.writable(), (via, detail) => reports.reportSaveClosed(via, detail));
        const { db, notes } = await openNotes(save.storage);

        await notes.insert({ id: 'before', text: 'kept' });
        const reachedBefore = save.state.reached;
        expect(reachedBefore).toBeGreaterThan(0);

        save.closeUnder();
        await settle();

        expect(closed.isClosed()).toBe(true);
        expect(confirm).toHaveBeenCalledTimes(1);
        const time = new Date(closed.closedAt()!).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        const prompt = confirm.mock.calls[0][0];
        expect(prompt).toMatchObject({ body: `save_closed.body ${time}`, confirmLabel: 'save_closed.reload', notice: true });
        expect(prompt.cancelLabel).toBeUndefined();
        expect(degradations).toHaveBeenCalledTimes(1);
        expect(degradations).toHaveBeenCalledWith(SAVE_CLOSED_REPORT.where, SAVE_CLOSED_REPORT.message, { via: 'close', collection: '_rxdb_internal', build: 'dev', visibility: 'visible' });

        // Every write after it is refused before the storage, and reported nowhere.
        const refused = notes.insert({ id: 'after', text: 'lost' });
        await expect(refused).rejects.toBeInstanceOf(SaveNotWrittenError);
        await notes.insert({ id: 'again', text: 'lost' }).catch(reports.reportRejection('hub/owed-grants'));
        reports.captureUnhandled(closedError());
        expect(save.state.reached).toBe(reachedBefore);
        expect(degradations).toHaveBeenCalledTimes(1);
        expect(errors).not.toHaveBeenCalled();

        // Reload is the only answer that leaves it.
        expect(reload).not.toHaveBeenCalled();
        answer(true);
        await settle();
        expect(reload).toHaveBeenCalledTimes(1);
        expect(confirm).toHaveBeenCalledTimes(1);

        save.state.closedUnder = false;
        await db.close();
    });

    it('a close Dexie never announced: the first failed write closes the save, reported as a degradation where it failed', async () => {
        const { host, closed, reports, errors, degradations, confirm } = make();
        confirm.mockResolvedValue(true);
        host.installHost();
        const save = closableSaveStorage(() => closed.writable(), (via, detail) => reports.reportSaveClosed(via, detail));
        const { db, notes } = await openNotes(save.storage);

        save.closeUnder(true);
        await notes.insert({ id: 'first', text: 'lost' }).catch(reports.reportRejection('hub/owed-grants'));
        const reached = save.state.reached;
        await notes.insert({ id: 'second', text: 'lost' }).catch(reports.reportRejection('save/roster'));
        await settle();

        expect(closed.isClosed()).toBe(true);
        expect(save.state.reached).toBe(reached);
        expect(degradations).toHaveBeenCalledTimes(1);
        expect(degradations).toHaveBeenCalledWith(SAVE_CLOSED_REPORT.where, SAVE_CLOSED_REPORT.message, { via: 'write', at: 'hub/owed-grants', build: 'dev', visibility: 'visible' });
        expect(errors).not.toHaveBeenCalled();
        expect(confirm).toHaveBeenCalledTimes(1);

        save.state.closedUnder = false;
        await db.close();
    });

    it('a read on a collection RxDB closed under the tab (COL21, PMD-ONLINE-1J): the same prompt and one degradation, never an error', async () => {
        const { host, closed, reports, errors, degradations, confirm } = make();
        confirm.mockResolvedValue(true);
        host.installHost();
        const { db, notes } = await openNotes(saveTestStorage());
        // What another tab's migration does to this tab's collection (save-collection-closed.spec.ts).
        await notes.close();

        await Promise.resolve()
            .then(() => notes.findOne('main').exec())
            .catch(reports.reportRejection('town/records'));
        await Promise.resolve()
            .then(() => notes.findOne('main').exec())
            .catch(reports.reportRejection('town/records'));
        await settle();

        expect(closed.isClosed()).toBe(true);
        expect(degradations).toHaveBeenCalledTimes(1);
        expect(degradations).toHaveBeenCalledWith(SAVE_CLOSED_REPORT.where, SAVE_CLOSED_REPORT.message, { via: 'write', at: 'town/records', build: 'dev', visibility: 'visible' });
        expect(errors).not.toHaveBeenCalled();
        expect(confirm).toHaveBeenCalledTimes(1);
        await db.close();
    });

    it('cannot be left without reloading: a prompt closed any other way opens again', async () => {
        const { host, reports, confirm, reload } = make();
        confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
        host.installHost();

        reports.reportSaveClosed('versionchange');
        await settle();
        await settle();

        expect(confirm).toHaveBeenCalledTimes(2);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('counts each time the save leaves open, so a close and reopen between two reads still shows', () => {
        TestBed.configureTestingModule({});
        const closed = TestBed.inject(SaveDatabaseClosedService);
        expect(closed.closeCount()).toBe(0);
        closed.markReopening();
        // A failed write during the reopen and the reopen's own end are the same closure.
        closed.markReopening();
        expect(closed.closeCount()).toBe(1);
        closed.markReopened();
        expect(closed.isClosed()).toBe(false);
        expect(closed.closeCount()).toBe(1);
        closed.markClosed();
        expect(closed.closeCount()).toBe(2);
        closed.markClosed();
        expect(closed.closeCount()).toBe(2);
    });

    it('counts this tab replacing its own database as the old connection closing', () => {
        TestBed.configureTestingModule({});
        const closed = TestBed.inject(SaveDatabaseClosedService);
        closed.beginReplace();
        closed.markReplaced();
        closed.endReplace();
        expect(closed.state()).toBe('open');
        expect(closed.closeCount()).toBe(1);
    });

    it('counts a reopen that ends closed for good once', () => {
        TestBed.configureTestingModule({});
        const closed = TestBed.inject(SaveDatabaseClosedService);
        closed.markReopening();
        closed.markClosed();
        expect(closed.closeCount()).toBe(1);
    });

    it('counts a Dexie close only while a save is open: the open and a recreate close their own', () => {
        TestBed.configureTestingModule({});
        const db = TestBed.runInInjectionContext(() => new DatabaseService());
        const reports = TestBed.inject(CrashReportService);
        const reportSaveClosed = vi.spyOn(reports, 'reportSaveClosed');
        // What `watchSaveConnection` calls from the Dexie storage's `onCreate`.
        const connectionClosed = (via: SaveClosedVia, detail: SaveClosedDetail = {}) =>
            (db as unknown as { saveConnectionClosed(via: SaveClosedVia, detail: SaveClosedDetail): void }).saveConnectionClosed(via, detail);

        connectionClosed('versionchange');
        expect(reportSaveClosed).not.toHaveBeenCalled();

        (db as unknown as { database: object }).database = {};
        connectionClosed('versionchange', { collection: 'pmdProfile', change: 'upgrade' });
        expect(reportSaveClosed).toHaveBeenCalledWith('versionchange', { collection: 'pmdProfile', change: 'upgrade' });
    });

    it("ignores this tab's own delete of a version it migrated out of, in any state", async () => {
        TestBed.configureTestingModule({});
        const db = TestBed.runInInjectionContext(() => new DatabaseService());
        const reports = TestBed.inject(CrashReportService);
        const reportSaveClosed = vi.spyOn(reports, 'reportSaveClosed');
        const internals = db as unknown as {
            database: object | null;
            retireDatabase(name: string): Promise<void>;
            saveConnectionClosed(via: SaveClosedVia, detail: SaveClosedDetail, dexieName?: string): void;
        };
        const retired = 'rxdb-dexie-pmd_online_db--6--pmdProfile';
        // The migration's `remove()` retires it; jsdom has no IndexedDB to delete from.
        await internals.retireDatabase(retired);

        // The delete's versionchange on this tab's own connection: during the open, and after it.
        internals.saveConnectionClosed('versionchange', { collection: 'pmdProfile', change: 'delete' }, retired);
        internals.database = {};
        internals.saveConnectionClosed('versionchange', { collection: 'pmdProfile', change: 'delete' }, retired);
        expect(reportSaveClosed).not.toHaveBeenCalled();

        // Any other database of the save still counts.
        internals.saveConnectionClosed('versionchange', { collection: 'pmdProfile', change: 'delete' }, 'rxdb-dexie-pmd_online_db--7--pmdProfile');
        expect(reportSaveClosed).toHaveBeenCalledTimes(1);
    });

    it('stops starting guarded save writes once the save is closed', async () => {
        TestBed.configureTestingModule({});
        const db = TestBed.runInInjectionContext(() => new DatabaseService());
        const write = vi.fn(async () => 'written');
        expect(await db.withSaveMutation(db.saveGeneration, () => true, write)).toBe('written');

        TestBed.inject(SaveDatabaseClosedService).markClosed();
        expect(await db.withSaveMutation(db.saveGeneration, () => true, write)).toBeNull();
        expect(write).toHaveBeenCalledTimes(1);
    });
    it('says which collection went and whether the other connection upgraded or deleted it', () => {
        const listeners = new Map<string, (event?: { newVersion?: number | null }) => void>();
        const seen: [SaveClosedVia, SaveClosedDetail][] = [];
        const connection = new EventTarget();
        watchSaveConnection(
            {
                on: (event: string, listener: (event?: { newVersion?: number | null }) => void) => void listeners.set(event, listener),
                backendDB: () => connection,
            },
            'rxdb-dexie-pmd_online_db--9--pmdTownRecords',
            (via, detail) => seen.push([via, detail]),
        );
        listeners.get('versionchange')!({ newVersion: 11 });
        listeners.get('versionchange')!({ newVersion: null });
        listeners.get('versionchange')!();
        listeners.get('ready')!();
        connection.dispatchEvent(new Event('close'));
        expect(seen).toEqual([
            ['versionchange', { collection: 'pmdTownRecords', change: 'upgrade' }],
            ['versionchange', { collection: 'pmdTownRecords', change: 'delete' }],
            ['versionchange', { collection: 'pmdTownRecords' }],
            ['close', { collection: 'pmdTownRecords' }],
        ]);
        expect(saveCollectionOf('rxdb-dexie-pmd_online_db--0--_rxdb_internal')).toBe('_rxdb_internal');
        expect(saveCollectionOf('some-other-db')).toBeUndefined();
        expect(saveCollectionOf(undefined)).toBeUndefined();
    });

    it('tags the report with the trigger, what the tab knew of it, its build and whether it was in view', () => {
        expect(saveClosedTags('versionchange', { collection: 'pmdProfile', change: 'delete' }, { build: '2026.12.01+0cc5503', visibility: 'hidden' })).toEqual({
            via: 'versionchange',
            collection: 'pmdProfile',
            change: 'delete',
            build: '2026.12.01+0cc5503',
            visibility: 'hidden',
        });
        expect(saveClosedTags('write', { at: 'hub/owed-grants' }, { build: 'dev', visibility: 'visible' })).toEqual({
            via: 'write',
            at: 'hub/owed-grants',
            build: 'dev',
            visibility: 'visible',
        });
    });
});
