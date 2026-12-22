import { TestBed } from '@angular/core/testing';
import type { RxStorage } from 'rxdb';
import { DatabaseService } from './database.service';
import { localRows } from './local-rows';
import { SAVE_CLOSED_REPORT, SaveDatabaseClosedService, closedSaveGuard } from './save-database-closed';
import { saveTestStorage, uniqueDbName } from './save-database.testing';
import { CrashReportService } from '../crash-report/crash-report.service';
import { VERIFIED_BASE_KEY } from '../sync/verified-base';

/**
 * Sentry: "SaveDatabaseOpenError: Save database failed to open:
 * SaveNotWrittenError", 88 events from 2026-12-03, a regression from the
 * recreate paths of 2026-12-02 (#2157, #2120).
 *
 * `recreate` closes the save database and opens a fresh one through the same
 * `closedSaveGuard`. The closed-save state is final, so once anything had
 * marked the save closed, every write of the fresh database was refused, its
 * own open's included, and the open failed. The likely way in was the
 * recreate's own close: a write in flight then fails with COL21 or
 * "RxStorageInstanceDexie is closed", reaches `reportRejection`, and the
 * crash reporter marked the save closed with no database open.
 *
 * The real `DatabaseService` and `CrashReportService`, over the memory
 * storage that behaves like Dexie (`save-database.testing.ts`), with the
 * app's own guard on top, bound to the real `SaveDatabaseClosedService`.
 */

interface Internals {
    DB_NAME: string;
    storage: RxStorage<unknown, unknown>;
    database: { close(): Promise<unknown> } | null;
    initDatabase(): Promise<boolean>;
}

/** RxDB's error for a call on a collection it has closed. */
function col21(): Error {
    return Object.assign(new Error('RxError (COL21)'), { code: 'COL21' });
}

describe('DatabaseService: a recreate after the save was marked closed', () => {
    async function make() {
        TestBed.configureTestingModule({});
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        // The constructor's own open (jsdom has no IndexedDB) settles and is forgotten.
        const db = TestBed.runInInjectionContext(() => new DatabaseService());
        await vi.waitFor(() => expect(db.openFailure()).not.toBeNull());
        const reports = TestBed.inject(CrashReportService);
        const errors = vi.spyOn(reports, 'captureException');
        const degradations = vi.spyOn(reports, 'captureDegradation').mockImplementation(() => undefined);
        const closed = TestBed.inject(SaveDatabaseClosedService);
        const internals = db as unknown as Internals;
        internals.DB_NAME = uniqueDbName('recreate-closed');
        internals.storage = closedSaveGuard(saveTestStorage(), () => closed.writable());
        expect(await internals.initDatabase()).toBe(true);
        return { db, internals, reports, errors, degradations, closed };
    }

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    it('opens the fresh database, and writes reach it, after the old save was closed for good', async () => {
        const { db, internals, closed, errors } = await make();
        expect(closed.markClosed()).toBe(true);

        expect(await db.recreate()).toBe(true);
        expect(db.openFailure()).toBeNull();
        expect(closed.state()).toBe('open');
        expect(closed.closedAt()).toBeNull();
        expect((await db.getProgress()).id).toBe('main');
        await db.saveQuizAnswer('q1', 1);
        const { pmdLocal } = await db.collections();
        expect((await localRows(pmdLocal, 'quiz').find()).map(doc => doc.questionId)).toEqual(['q1']);
        expect(errors).not.toHaveBeenCalled();
        await internals.database?.close();
    });

    it('forgets the slot\'s lineage stamp with the save it described (parent #5690)', async () => {
        const { db, internals } = await make();
        localStorage.setItem(VERIFIED_BASE_KEY, '{"v":1}');
        localStorage.setItem(`${VERIFIED_BASE_KEY}@slot2`, '{"v":1}');
        expect(await db.recreate()).toBe(true);
        expect(localStorage.getItem(VERIFIED_BASE_KEY)).toBeNull();
        // The other slot's save, and its stamp, are another database's.
        expect(localStorage.getItem(`${VERIFIED_BASE_KEY}@slot2`)).not.toBeNull();
        await internals.database?.close();
    });

    it('a COL21 from the old database during the recreate does not close the save', async () => {
        const { db, internals, reports, closed, degradations, errors } = await make();
        const real = internals.storage;
        let release!: () => void;
        const held = new Promise<void>(resolve => (release = resolve));
        internals.storage = { ...real, createStorageInstance: async params => { await held; return real.createStorageInstance(params); } };

        const recreated = db.recreate();
        await vi.waitFor(() => expect(internals.database).toBeNull());
        // A write in flight when the old database closed.
        reports.reportRejection('save/roster')(col21());
        expect(closed.state()).toBe('open');

        release();
        expect(await recreated).toBe(true);
        expect(db.openFailure()).toBeNull();
        expect(closed.isClosed()).toBe(false);
        expect(degradations.mock.calls.some(([where]) => where === SAVE_CLOSED_REPORT.where)).toBe(false);
        expect(errors).not.toHaveBeenCalled();
        await internals.database?.close();
    });

    it('once the fresh save is open, a closed-save failure closes it as before', async () => {
        const { db, internals, reports, closed, degradations } = await make();
        expect(await db.recreate()).toBe(true);
        expect(closed.replacing()).toBe(false);

        reports.reportRejection('save/roster')(col21());
        expect(closed.isLost()).toBe(true);
        expect(degradations.mock.calls.filter(([where]) => where === SAVE_CLOSED_REPORT.where)).toHaveLength(1);
        await internals.database?.close();
    });

    it('a recreate whose open fails still ends the replace', async () => {
        const { db, internals, closed } = await make();
        const real = internals.storage;
        internals.storage = {
            ...real,
            createStorageInstance: params => params.collectionName === 'pmdProfile'
                ? Promise.reject(Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' }))
                : real.createStorageInstance(params),
        };
        expect(await db.recreate()).toBe(false);
        expect(closed.replacing()).toBe(false);
    });
});
