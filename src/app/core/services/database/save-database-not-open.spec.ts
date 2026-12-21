import { TestBed } from '@angular/core/testing';
import type { RxStorage } from 'rxdb';
import { DatabaseService } from './database.service';
import { localRows } from './local-rows';
import { saveTestStorage, uniqueDbName } from './save-database.testing';
import { CrashReportService } from '../crash-report/crash-report.service';

/**
 * PMD-ONLINE-1J (live build 2026.12.02, 150 events, the most frequent live
 * error): `TypeError: Cannot read properties of null (reading 'collections')`
 * in `DatabaseService.collections()`, which read `this.database!.collections`
 * after `ready`. `ready` only covers the FIRST open. A recreate (a slot reset
 * from another device, "start a new save", the recovery screen's cloud
 * restore, Settings' Reset this save) closes the database and opens a new
 * one, and whatever read the save in between (the town records, the
 * playtime) threw.
 *
 * A read with no database open now waits for the next one, and never throws
 * for want of a database: not before the first open, not in a recreate's
 * gap, not after a reopen that failed.
 */

interface Internals {
    DB_NAME: string;
    storage: RxStorage<unknown, unknown>;
    database: { close(): Promise<unknown> } | null;
    initDatabase(): Promise<boolean>;
}

/** A storage whose instances wait for `release()` before they are made. */
function heldStorage(): { storage: RxStorage<unknown, unknown>; release: () => void } {
    const real = saveTestStorage();
    let release!: () => void;
    const held = new Promise<void>(resolve => (release = resolve));
    return {
        storage: { ...real, createStorageInstance: async params => { await held; return real.createStorageInstance(params); } },
        release,
    };
}

/** Whether `promise` has settled once every pending callback has run. */
async function settled(promise: Promise<unknown>): Promise<boolean> {
    let done = false;
    promise.then(() => (done = true), () => (done = true));
    await new Promise(resolve => setTimeout(resolve, 20));
    return done;
}

describe('DatabaseService: a save read while no save database is open', () => {
    /** The service, its constructor's own open (jsdom has no IndexedDB) settled and forgotten. */
    async function make() {
        TestBed.configureTestingModule({});
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const db = TestBed.runInInjectionContext(() => new DatabaseService());
        await vi.waitFor(() => expect(db.openFailure()).not.toBeNull());
        const reports = TestBed.inject(CrashReportService);
        vi.spyOn(reports, 'captureException').mockImplementation(() => undefined);
        vi.spyOn(reports, 'captureDegradation').mockImplementation(() => undefined);
        const internals = db as unknown as Internals;
        internals.DB_NAME = uniqueDbName('not-open');
        return { db, internals };
    }

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    it('before the first open, a read and the quiz answer wait for it rather than throw', async () => {
        const { db, internals } = await make();
        const read = db.collections();
        const answer = db.saveQuizAnswer('q1', 2);
        expect(await settled(read)).toBe(false);
        expect(await settled(answer)).toBe(false);

        internals.storage = saveTestStorage();
        expect(await internals.initDatabase()).toBe(true);
        const collections = await read;
        await answer;
        expect((await localRows(collections.pmdLocal, 'quiz').find()).map(doc => doc.questionId)).toEqual(['q1']);
        await internals.database?.close();
    });

    it('a read between a recreate\'s close and its reopen waits for the new save, and gets it', async () => {
        const { db, internals } = await make();
        internals.storage = saveTestStorage();
        expect(await internals.initDatabase()).toBe(true);
        const before = await db.collections();

        const { storage, release } = heldStorage();
        internals.storage = storage;
        const recreated = db.recreate();
        await vi.waitFor(() => expect(internals.database).toBeNull());

        // The gap PMD-ONLINE-1J came from: no database, `ready` long resolved.
        const read = db.collections();
        const progress = db.getProgress();
        expect(await settled(read)).toBe(false);
        expect(await settled(progress)).toBe(false);

        release();
        expect(await recreated).toBe(true);
        const after = await read;
        expect(after).not.toBe(before);
        expect(after.pmdProgress.closed).toBe(false);
        expect((await progress).id).toBe('main');
        await internals.database?.close();
    });

    it('a reopen that fails leaves the read waiting, with the failure on screen, and throws nothing', async () => {
        const { db, internals } = await make();
        internals.storage = saveTestStorage();
        expect(await internals.initDatabase()).toBe(true);

        const real = internals.storage;
        internals.storage = {
            ...real,
            createStorageInstance: params => params.collectionName === 'pmdProfile'
                ? Promise.reject(Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' }))
                : real.createStorageInstance(params),
        };
        expect(await db.recreate()).toBe(false);
        expect(db.openFailure()).not.toBeNull();

        const read = db.collections();
        const optional = db.optionalCollection('pmdTownRecords');
        expect(await settled(read)).toBe(false);
        expect(await settled(optional)).toBe(false);

        // The recovery screen opens one after all: the waiting reads go through.
        internals.storage = real;
        expect(await internals.initDatabase()).toBe(true);
        expect((await read).pmdProfile.closed).toBe(false);
        expect(await optional).not.toBeNull();
        await internals.database?.close();
    });
});
