import { TestBed } from '@angular/core/testing';
import type { RxStorage } from 'rxdb';
import { DatabaseService } from './database.service';
import type { SaveDatabaseOpenError } from './open-save-database';
import { saveTestStorage, uniqueDbName } from './save-database.testing';
import {
    SAVE_STORAGE_UNAVAILABLE_REPORT,
    isQuotaExceededError,
    isStorageDiskError,
    saveStorageUnavailable,
} from './save-storage-unavailable';
import { CrashReportService } from '../crash-report/crash-report.service';

/**
 * A browser that gives the page no storage for the save (PMD-ONLINE-9Z, -9A,
 * -9R, monitoring sweep 2026-12-08; -G4, 2026-12-19): reported as the state
 * it is, not as an error. The write half (a full storage refusing a write after the open) is
 * in `crash-report.service.spec.ts`.
 */

const named = (name: string, message = name) => Object.assign(new Error(message), { name });

describe('saveStorageUnavailable', () => {
    it('knows the three states, bare or wrapped by Dexie, RxDB or the open', () => {
        expect(saveStorageUnavailable(named('MissingAPIError', 'IndexedDB API missing. Please visit https://tinyurl.com/y2uuvskb'))).toBe('no-indexeddb');
        // Dexie's OpenFailedError over it, when the API went missing mid-open.
        expect(saveStorageUnavailable(Object.assign(named('OpenFailedError', 'MissingAPIError IndexedDB API missing.'), {}))).toBe('no-indexeddb');
        expect(saveStorageUnavailable(Object.assign(named('OpenFailedError'), { inner: named('SecurityError', 'The operation is insecure.') }))).toBe('blocked');
        expect(saveStorageUnavailable({ code: 'SNH', parameters: { error: named('QuotaExceededError') } })).toBe('quota');
        expect(saveStorageUnavailable(Object.assign(named('BulkError'), { failures: [named('QuotaExceededError')] }))).toBe('quota');
        expect(saveStorageUnavailable(Object.assign(new Error('Save database failed to open'), { cause: named('SecurityError') }))).toBe('blocked');
    });

    it('disk: WebKit\'s "Unable to open database file on disk", bare or wrapped (PMD-ONLINE-G4)', () => {
        /** The exact error Mobile Safari 27.2 on iOS 18.7 rejected with. */
        const webkit = named('UnknownError', 'Unable to open database file on disk');
        expect(saveStorageUnavailable(webkit)).toBe('disk');
        expect(isStorageDiskError(webkit)).toBe(true);
        // Dexie's OpenFailedError over it: its message carries the inner one's.
        const dexie = Object.assign(named('OpenFailedError', 'UnknownError Unable to open database file on disk'), { inner: webkit });
        expect(saveStorageUnavailable(dexie)).toBe('disk');
        expect(isStorageDiskError(dexie)).toBe(true);
        // RxDB's error over Dexie's, and the open's over that.
        expect(saveStorageUnavailable({ code: 'SNH', parameters: { error: dexie } })).toBe('disk');
        expect(saveStorageUnavailable(Object.assign(new Error('Save database failed to open'), { cause: webkit }))).toBe('disk');
        // The message alone is enough, whatever name a wrapper gave it.
        expect(isStorageDiskError(new Error('Unable to open database file on disk'))).toBe(true);
    });

    it('disk: any other UnknownError the open fails on is the browser failing inside itself too', () => {
        expect(saveStorageUnavailable(named('UnknownError', 'Internal error opening backing store for indexedDB.open.'))).toBe('disk');
        // But only WebKit's words are taken off the uncaught path by the message.
        expect(isStorageDiskError(named('UnknownError', 'Internal error opening backing store for indexedDB.open.'))).toBe(false);
        expect(isStorageDiskError(named('UnknownError', 'Database deleted by request of the user'))).toBe(false);
    });

    it('is nothing else: a closed database, an abort, a premature commit, a migration, a non-error', () => {
        expect(saveStorageUnavailable(named('DatabaseClosedError', 'Database has been closed'))).toBeNull();
        expect(saveStorageUnavailable(named('AbortError'))).toBeNull();
        expect(saveStorageUnavailable(named('PrematureCommitError', 'Transaction committed too early'))).toBeNull();
        expect(saveStorageUnavailable({ code: 'DM4', parameters: { error: { message: 'strategy threw' } } })).toBeNull();
        expect(saveStorageUnavailable('QuotaExceededError')).toBeNull();
        expect(saveStorageUnavailable(undefined)).toBeNull();
        expect(isQuotaExceededError(named('SecurityError'))).toBe(false);
        expect(isStorageDiskError(named('SecurityError', 'The operation is insecure.'))).toBe(false);
        expect(isStorageDiskError('Unable to open database file on disk')).toBe(false);
    });
});

describe('DatabaseService: an open in a browser with no usable storage', () => {
    interface Internals {
        DB_NAME: string;
        storage: RxStorage<unknown, unknown>;
        initDatabase(): Promise<boolean>;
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
        internals.DB_NAME = uniqueDbName('storage-unavailable');
        return { db, internals, exception, degradation };
    }

    /** The test storage, whose first instance rejects with `error`. */
    function refusing(error: Error): RxStorage<unknown, unknown> {
        const storage = saveTestStorage();
        return { ...storage, createStorageInstance: () => Promise.reject(error) };
    }

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    for (const [state, error] of [
        ['no-indexeddb', named('MissingAPIError', 'IndexedDB API missing. Please visit https://tinyurl.com/y2uuvskb')],
        ['blocked', named('SecurityError', 'The operation is insecure.')],
        ['quota', named('QuotaExceededError', 'The quota has been exceeded.')],
        ['disk', named('UnknownError', 'Unable to open database file on disk')],
    ] as const) {
        it(`${state}: one degradation, not an error, and the dialog still gets the failure`, async () => {
            const { db, internals, exception, degradation } = await make();
            internals.storage = refusing(error);

            expect(await internals.initDatabase()).toBe(false);

            expect(exception).not.toHaveBeenCalled();
            expect(degradation).toHaveBeenCalledOnce();
            expect(degradation).toHaveBeenCalledWith(
                SAVE_STORAGE_UNAVAILABLE_REPORT.where,
                SAVE_STORAGE_UNAVAILABLE_REPORT.message,
                expect.objectContaining({ storage: state, 'save_db.code': error.name }),
            );
            const failure = db.openFailure() as SaveDatabaseOpenError;
            expect(failure.code).toBe(error.name);
            // The browser's own error travels with the report's cause.
            expect(failure.cause).toBe(error);
        });
    }

    it('the constructor\'s own open in jsdom (no IndexedDB at all) is that state too', async () => {
        const { db } = await make();
        expect(saveStorageUnavailable(db.openFailure()?.source)).toBe('no-indexeddb');
    });
});
