import { TestBed } from '@angular/core/testing';
import type { RxStorage } from 'rxdb';
import { DatabaseService } from './database.service';
import { STORAGE_DELETED_CODE, type SaveDatabaseOpenError } from './open-save-database';
import type { SaveClosedDetail, SaveClosedVia } from './save-database-closed';
import {
    SAVE_DELETED_REPORT,
    SaveDatabaseDeletedService,
    isIndexedDbError,
    isSaveStorageDeletedError,
} from './save-database-deleted';
import { saveTestStorage, uniqueDbName } from './save-database.testing';
import { CrashReportService } from '../crash-report/crash-report.service';

/**
 * The browser deleting the save while the game opens it (PMD-ONLINE-14 and
 * -15). The browser's half (a real site-data clear over CDP, mid-open) is
 * `e2e/tests/save-deleted-mid-open.spec.ts`; these pin the decisions.
 */

/** Chrome's own rejection when the player clears the site's data. */
function deletedByUser(): Error {
    return Object.assign(new Error('Database deleted by request of the user'), { name: 'UnknownError' });
}

/** A transaction's request the deletion aborted, as Dexie wraps it. */
function abortedRequest(): Error {
    const inner = Object.assign(new Error('The transaction was aborted, so the request cannot be fulfilled.'), { name: 'AbortError' });
    return Object.assign(new Error(inner.message), { name: 'AbortError', inner });
}

describe('isSaveStorageDeletedError', () => {
    it("knows the browser's words for it, bare or wrapped by Dexie or RxDB", () => {
        expect(isSaveStorageDeletedError(deletedByUser())).toBe(true);
        // Chromium's force-close reason, as a pending open gets it.
        const forceClosed = Object.assign(new Error('Connection is closing because of: Force close delete origin'), { name: 'UnknownError' });
        expect(isSaveStorageDeletedError(Object.assign(new Error('AbortError'), { inner: forceClosed }))).toBe(true);
        expect(isSaveStorageDeletedError({ code: 'SNH', parameters: { error: deletedByUser() } })).toBe(true);
        expect(isSaveStorageDeletedError({ parameters: { errors: [deletedByUser()] } })).toBe(true);
    });

    it('is nothing else: an abort, a closed database, a quota error, a non-error', () => {
        expect(isSaveStorageDeletedError(abortedRequest())).toBe(false);
        expect(isSaveStorageDeletedError(Object.assign(new Error('Database has been closed'), { name: 'DatabaseClosedError' }))).toBe(false);
        expect(isSaveStorageDeletedError(Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' }))).toBe(false);
        expect(isSaveStorageDeletedError('Database deleted by request of the user')).toBe(false);
        expect(isSaveStorageDeletedError(null)).toBe(false);
    });

    it('is bounded on a cyclic error', () => {
        const cyclic: Record<string, unknown> = { message: 'x' };
        cyclic['inner'] = cyclic;
        expect(isSaveStorageDeletedError(cyclic)).toBe(false);
    });
});

describe('isIndexedDbError', () => {
    it("knows IndexedDB's failures, bare or wrapped, and nothing else", () => {
        expect(isIndexedDbError(abortedRequest())).toBe(true);
        expect(isIndexedDbError(deletedByUser())).toBe(true);
        expect(isIndexedDbError({ parameters: { error: Object.assign(new Error('x'), { name: 'InvalidStateError' }) } })).toBe(true);
        // Dexie's BulkError: a bulkPut whose transaction the clear aborted.
        expect(isIndexedDbError({ name: 'BulkError', failures: [abortedRequest()] })).toBe(true);
        expect(isIndexedDbError({ name: 'BulkError', failures: [Object.assign(new Error('x'), { name: 'ConstraintError' })] })).toBe(false);
        expect(isIndexedDbError(new TypeError('x is undefined'))).toBe(false);
        expect(isIndexedDbError(new Error('AbortError'))).toBe(false);
    });
});

describe('SaveDatabaseDeletedService', () => {
    it('absorbs the deletion message, and IndexedDB errors only once a deletion is known', () => {
        const deleted = new SaveDatabaseDeletedService();
        deleted.beginOpen();
        expect(deleted.absorbs(abortedRequest())).toBe(false);
        expect(deleted.absorbs(deletedByUser())).toBe(true);
        expect(deleted.deletion()).toEqual({ via: 'error', detail: { change: 'delete' } });
        expect(deleted.absorbs(abortedRequest())).toBe(true);
        expect(deleted.absorbs(new TypeError('x'))).toBe(false);
        // And after the open failed of it.
        deleted.endOpen('failed');
        expect(deleted.absorbs(abortedRequest())).toBe(true);
    });

    it('absorbs nothing while a save is open: there the closed save decides', () => {
        const deleted = new SaveDatabaseDeletedService();
        deleted.beginOpen();
        deleted.endOpen('open');
        expect(deleted.absorbs(deletedByUser())).toBe(false);
        deleted.markDeleted({ via: 'close', detail: {} });
        expect(deleted.deletion()).toBeNull();
    });

    it('keeps the first deletion of an open, and a new open forgets it', () => {
        const deleted = new SaveDatabaseDeletedService();
        deleted.beginOpen();
        deleted.markDeleted({ via: 'close', detail: { collection: '_rxdb_internal' } });
        deleted.markDeleted({ via: 'error', detail: { change: 'delete' } });
        expect(deleted.deletion()).toEqual({ via: 'close', detail: { collection: '_rxdb_internal' } });
        deleted.beginOpen();
        expect(deleted.deletion()).toBeNull();
    });
});

describe('DatabaseService: the save deleted while it opens', () => {
    interface Internals {
        DB_NAME: string;
        storage: RxStorage<unknown, unknown>;
        database: object | null;
        initDatabase(): Promise<boolean>;
        saveConnectionClosed(via: SaveClosedVia, detail?: SaveClosedDetail): void;
    }

    /** The service, its constructor's own open (jsdom has no IndexedDB) settled and forgotten. */
    async function make() {
        TestBed.configureTestingModule({});
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const db = TestBed.runInInjectionContext(() => new DatabaseService());
        await vi.waitFor(() => expect(db.openFailure()).not.toBeNull());
        const reports = TestBed.inject(CrashReportService);
        const exception = vi.spyOn(reports, 'captureException').mockImplementation(() => undefined);
        const degradation = vi.spyOn(reports, 'captureDegradation').mockImplementation(() => undefined);
        const internals = db as unknown as Internals;
        internals.DB_NAME = uniqueDbName('deleted-mid-open');
        return { db, internals, exception, degradation, deleted: TestBed.inject(SaveDatabaseDeletedService) };
    }

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    it('a close during the open marks the deletion; an upgrade does not, and an open save reports a close itself', async () => {
        const { internals, deleted } = await make();
        const reportSaveClosed = vi.spyOn(TestBed.inject(CrashReportService), 'reportSaveClosed');
        deleted.beginOpen();
        internals.saveConnectionClosed('versionchange', { collection: 'pmdProfile', change: 'upgrade' });
        expect(deleted.deletion()).toBeNull();
        internals.saveConnectionClosed('close', { collection: '_rxdb_internal' });
        expect(deleted.deletion()).toEqual({ via: 'close', detail: { collection: '_rxdb_internal' } });
        expect(reportSaveClosed).not.toHaveBeenCalled();

        internals.database = {};
        internals.saveConnectionClosed('close', { collection: 'pmdProfile' });
        expect(reportSaveClosed).toHaveBeenCalledWith('close', { collection: 'pmdProfile' });
    });

    it('an open that fails with the deletion is one degradation, not an error, and the dialog is told (PMD-ONLINE-15)', async () => {
        const { db, internals, exception, degradation } = await make();
        const storage = saveTestStorage();
        internals.storage = {
            ...storage,
            createStorageInstance: params =>
                params.collectionName === 'quizAnswers' ? Promise.reject(deletedByUser()) : storage.createStorageInstance(params),
        };

        expect(await internals.initDatabase()).toBe(false);

        expect(exception).not.toHaveBeenCalled();
        expect(degradation).toHaveBeenCalledOnce();
        expect(degradation).toHaveBeenCalledWith(SAVE_DELETED_REPORT.where, SAVE_DELETED_REPORT.message, expect.objectContaining({
            cause: 'storage-deleted',
            // Known only from the failure itself: nothing absorbed it first.
            via: 'error',
            'save_db.code': 'UnknownError',
        }));
        const failure = db.openFailure() as SaveDatabaseOpenError;
        expect(failure.storageDeleted).toBe(true);
        expect(failure.storageFailed).toBe(false);
        expect(failure.detail).toBe('Database deleted by request of the user');
    });

    it('an open that went through after its storage was deleted is not played on: it fails the same way', async () => {
        const { db, internals, degradation, deleted } = await make();
        const storage = saveTestStorage();
        internals.storage = {
            ...storage,
            createStorageInstance: params => {
                // The browser force-closes a connection while the open runs.
                if (params.collectionName === 'pmdProfile') internals.saveConnectionClosed('close', { collection: 'pmdProfile' });
                return storage.createStorageInstance(params);
            },
        };

        expect(await internals.initDatabase()).toBe(false);

        expect(internals.database).toBeNull();
        expect(deleted.openState()).toBe('failed');
        expect(degradation).toHaveBeenCalledWith(SAVE_DELETED_REPORT.where, SAVE_DELETED_REPORT.message, expect.objectContaining({
            cause: 'storage-deleted',
            via: 'close',
            'save_db.code': STORAGE_DELETED_CODE,
            'save_db.collection': 'pmdProfile',
        }));
        expect(db.openFailure()?.storageDeleted).toBe(true);
    });

    it('any other failed open is still an error', async () => {
        const { db, internals, exception, degradation } = await make();
        const storage = saveTestStorage();
        internals.storage = {
            ...storage,
            createStorageInstance: () => Promise.reject(Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' })),
        };
        expect(await internals.initDatabase()).toBe(false);
        expect(exception).toHaveBeenCalledOnce();
        expect(degradation).not.toHaveBeenCalled();
        expect(db.openFailure()?.storageDeleted).toBe(false);
    });

    it('a healthy open opens, and errors after it are no longer the open\'s', async () => {
        const { db, internals, deleted } = await make();
        internals.storage = saveTestStorage();
        expect(await internals.initDatabase()).toBe(true);
        expect(db.openFailure()).toBeNull();
        expect(deleted.openState()).toBe('open');
        expect(deleted.absorbs(deletedByUser())).toBe(false);
        await (internals.database as { close(): Promise<unknown> }).close();
    });
});
