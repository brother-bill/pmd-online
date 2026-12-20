import { TestBed } from '@angular/core/testing';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { CrashReportService } from '../crash-report/crash-report.service';
import { DatabaseService } from './database.service';
import { localRows } from './local-rows';
import { SAVE_CLOSED_REPORT, SAVE_REOPENED_REPORT, SaveDatabaseClosedService } from './save-database-closed';
import { SAVE_INDEXED_DB } from './save-indexed-db';
import { uniqueDbName } from './save-database.testing';

/**
 * PMD-ONLINE-G (102 a day on 2026.12.08): "Save database closed under the
 * tab", found by a READ (`playtime/read`) with the tab visible. Dexie had
 * lost its connection with no `close` event the tab heard (its own reopen,
 * after a connection the browser was closing, failed), and refused every
 * call after with `DatabaseClosedError`. The first such call closed the save
 * for good and put Reload up, though the database was there all along.
 *
 * The real `DatabaseService`, `CrashReportService` and the RxDB Dexie storage
 * over fake-indexeddb (`SAVE_INDEXED_DB`), so the Dexie closed here is the
 * one the game writes through. It is closed the way G leaves it: in the
 * middle of a write, at the moment the write reaches Dexie, with no event.
 * What has to hold: the save reopens once, the call goes through, and the
 * save is only ever called lost when the reopen would not have worked.
 */

/** The slice of a `Dexie` these specs reach for. */
interface Dexie {
    readonly name: string;
    backendDB(): unknown;
    close(options: { disableAutoOpen: boolean }): void;
    transaction(mode: string, ...rest: unknown[]): Promise<unknown>;
}

interface Internals {
    reopen: { connections: Set<Dexie>; readAll(): Promise<void> };
}

/** Real timers throughout: fake-indexeddb answers on its own `setImmediate`. */
describe('the save database closed mid-write (PMD-ONLINE-G)', () => {
    async function make() {
        const name = uniqueDbName('closed-mid-write');
        const factory = new IDBFactory();
        TestBed.configureTestingModule({
            providers: [{ provide: SAVE_INDEXED_DB, useValue: { name, indexedDB: factory, IDBKeyRange } }],
        });
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(console, 'info').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const reports = TestBed.inject(CrashReportService);
        const degradations = vi.spyOn(reports, 'captureDegradation').mockImplementation(() => undefined);
        const errors = vi.spyOn(reports, 'captureException').mockImplementation(() => undefined);
        const db = TestBed.inject(DatabaseService);
        await db.ready;
        expect(db.openFailure()).toBeNull();
        const closed = TestBed.inject(SaveDatabaseClosedService);
        const internals = db as unknown as Internals;
        // The quiz answers are `pmdLocal` rows of kind `quiz` (doc 74), so the
        // connection that closes under the writes is pmdLocal's.
        const quizAnswers = localRows((await db.collections()).pmdLocal, 'quiz');
        // Something for the reopen's check to compare against, before anything closes.
        await quizAnswers.insert({ id: 'before', questionId: 'q0', selectedOption: 1, timestamp: '2026-12-13T00:00:00.000Z' });
        await internals.reopen.readAll();
        const dexie = [...internals.reopen.connections].find(connection => connection.name.endsWith('--pmdLocal'));
        if (!dexie) throw new Error('no Dexie for pmdLocal');

        /**
         * Close `dexie` the next time a transaction of `mode` reaches it (every
         * time, with `always`): the call is inside Dexie, past the save's
         * guard, when the connection goes. `disableAutoOpen: false` is what
         * Dexie's own failed reopen leaves: no connection, no `close` event,
         * and every call after refused with `DatabaseClosedError`.
         */
        function closeAtNextTransaction(mode: 'rw' | 'r', always = false): { count: number } {
            const seen = { count: 0 };
            const transaction = dexie!.transaction.bind(dexie);
            dexie!.transaction = (want: string, ...rest: unknown[]) => {
                if (want === mode) {
                    seen.count += 1;
                    if (!always) dexie!.transaction = transaction;
                    dexie!.close({ disableAutoOpen: false });
                }
                return transaction(want, ...rest);
            };
            return seen;
        }

        return { db, name, factory, reports, degradations, errors, closed, quizAnswers, dexie, closeAtNextTransaction };
    }

    /** The calls of a `captureDegradation` spy that sent `where`. */
    function reportsOf(spy: { mock: { calls: readonly (readonly unknown[])[] } }, where: string): unknown[][] {
        return spy.mock.calls.filter(call => call[0] === where).map(call => [...call]);
    }

    afterEach(async () => {
        const db = TestBed.inject(DatabaseService) as unknown as { database: { close(): Promise<unknown> } | null };
        await db.database?.close().catch(() => undefined);
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    it('a write whose connection closes under it lands after one reopen, and the save is never called lost', async () => {
        const { db, degradations, errors, closed, quizAnswers, dexie, closeAtNextTransaction } = await make();
        const closes = closeAtNextTransaction('rw');

        await db.saveQuizAnswer('q1', 2);

        expect(closes.count).toBe(1);
        expect(dexie.backendDB()).not.toBeNull();
        expect(closed.state()).toBe('open');
        expect(closed.isLost()).toBe(false);
        const stored = await quizAnswers.find({ questionId: 'q1' });
        expect(stored.map(doc => doc.selectedOption)).toEqual([2]);
        // Reported once, as information: how often this works is what G now counts.
        expect(reportsOf(degradations, SAVE_CLOSED_REPORT.where)).toEqual([]);
        expect(reportsOf(degradations, SAVE_REOPENED_REPORT.where)).toEqual([
            [
                SAVE_REOPENED_REPORT.where,
                SAVE_REOPENED_REPORT.message,
                expect.objectContaining({ via: 'write', at: 'storage/bulkWrite', collection: 'pmdLocal', reopen: 'ok' }),
                'info',
            ],
        ]);
        expect(errors).not.toHaveBeenCalled();

        // Open again for good: the next write goes straight through.
        await db.saveQuizAnswer('q2', 3);
        expect((await quizAnswers.find({ questionId: 'q2' })).length).toBe(1);
    });

    it('a read that meets the lost connection (G: playtime/read) is answered after the reopen', async () => {
        const { degradations, closed, quizAnswers, dexie } = await make();
        dexie.close({ disableAutoOpen: false });

        const found = await quizAnswers.find({ questionId: 'q0' });

        expect(found.map(doc => doc.id)).toEqual(['before']);
        expect(closed.state()).toBe('open');
        expect(reportsOf(degradations, SAVE_CLOSED_REPORT.where)).toEqual([]);
        expect(reportsOf(degradations, SAVE_REOPENED_REPORT.where)).toHaveLength(1);
    });

    it('a closed-connection error that reaches the crash reporter first reopens the save rather than calling it lost', async () => {
        const { reports, degradations, closed, quizAnswers, dexie } = await make();
        dexie.close({ disableAutoOpen: false });
        // What the caller of an unguarded Dexie call would catch and hand on.
        const met = await dexie.transaction('r', 'docs', () => undefined).then(() => null, (error: unknown) => error);
        expect((met as Error).name).toBe('DatabaseClosedError');

        reports.reportRejection('playtime/read')(met);

        expect(closed.state()).toBe('reopening');
        expect(closed.isLost()).toBe(false);
        await expect(closed.writable()).resolves.toBe(true);
        expect(closed.state()).toBe('open');
        expect((await quizAnswers.find({ questionId: 'q0' })).length).toBe(1);
        expect(reportsOf(degradations, SAVE_CLOSED_REPORT.where)).toEqual([]);
        expect(reportsOf(degradations, SAVE_REOPENED_REPORT.where)).toEqual([
            [SAVE_REOPENED_REPORT.where, SAVE_REOPENED_REPORT.message, expect.objectContaining({ via: 'write', at: 'playtime/read', reopen: 'ok' }), 'info'],
        ]);
    });

    it('a database deleted behind the closed connection is not written into: the save is closed for good, reported once', async () => {
        const { db, factory, degradations, closed, dexie } = await make();
        const transaction = dexie.transaction.bind(dexie);
        const deletion: { done: Promise<void> | null } = { done: null };
        // The write closes the connection, and the database goes with it
        // (site data cleared), so a reopen would open an empty one.
        dexie.transaction = (mode: string, ...rest: unknown[]) => {
            if (mode !== 'rw') return transaction(mode, ...rest);
            dexie.transaction = transaction;
            dexie.close({ disableAutoOpen: false });
            deletion.done = new Promise<void>((resolve, reject) => {
                const request = factory.deleteDatabase(dexie.name);
                request.onsuccess = () => resolve();
                request.onerror = () => reject(request.error);
            });
            return transaction(mode, ...rest);
        };

        await expect(db.saveQuizAnswer('q1', 2)).rejects.toMatchObject({ name: 'DatabaseClosedError' });
        expect(deletion.done).not.toBeNull();
        await deletion.done;

        expect(closed.isLost()).toBe(true);
        expect(reportsOf(degradations, SAVE_REOPENED_REPORT.where)).toEqual([]);
        expect(reportsOf(degradations, SAVE_CLOSED_REPORT.where)).toEqual([
            [
                SAVE_CLOSED_REPORT.where,
                SAVE_CLOSED_REPORT.message,
                expect.objectContaining({ via: 'write', at: 'storage/bulkWrite', reopen: 'changed:pmdLocal' }),
            ],
        ]);
        // Nothing more reaches the storage.
        await expect(db.saveQuizAnswer('q2', 3)).rejects.toMatchObject({ name: 'SaveNotWrittenError' });
    });

    it('reopens once a call: a write whose retry meets a closed connection again closes the save for good', async () => {
        const { db, reports, degradations, closed, closeAtNextTransaction } = await make();
        const closes = closeAtNextTransaction('rw', true);

        const failure = await db.saveQuizAnswer('q1', 2).then(() => null, (error: unknown) => error);
        expect(failure).toMatchObject({ name: 'DatabaseClosedError' });
        expect(closes.count).toBe(2);
        expect(closed.state()).toBe('open');

        // Its caller hands it on, as `playtime/read` did.
        reports.reportRejection('quiz/write')(failure);

        expect(closed.isLost()).toBe(true);
        expect(reportsOf(degradations, SAVE_REOPENED_REPORT.where)).toHaveLength(1);
        expect(reportsOf(degradations, SAVE_CLOSED_REPORT.where)).toEqual([
            [SAVE_CLOSED_REPORT.where, SAVE_CLOSED_REPORT.message, expect.objectContaining({ via: 'write', at: 'quiz/write' })],
        ]);
    });
});
