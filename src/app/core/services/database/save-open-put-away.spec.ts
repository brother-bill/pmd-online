import { TestBed } from '@angular/core/testing';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { CrashReportService } from '../crash-report/crash-report.service';
import { DatabaseService } from './database.service';
import { localRows } from './local-rows';
import { SaveDatabaseClosedService } from './save-database-closed';
import { SAVE_INDEXED_DB } from './save-indexed-db';
import { SaveOpenPutAwayService } from './save-open-put-away';
import { uniqueDbName } from './save-database.testing';

/**
 * The page put away and kept by the browser (`pagehide` with `persisted`
 * true), under the save's open and under an open save. The real
 * `DatabaseService`, `CrashReportService` and RxDB's Dexie storage over
 * fake-indexeddb, so the connections and the channel closed here are closed
 * by Dexie's own `pagehide` listener, as in a browser. What browsers do
 * (Chromium 148, WebKit 26.4) is in `save-open-put-away.ts`.
 */

function pageTransition(type: 'pagehide' | 'pageshow', persisted: boolean): void {
    const event = new Event(type);
    Object.defineProperty(event, 'persisted', { value: persisted });
    window.dispatchEvent(event);
}

const answer = (id: string) => ({ id, questionId: 'q0', selectedOption: 1, timestamp: '2026-12-24T00:00:00.000Z' });

interface Internals {
    database: { close(): Promise<unknown> } | null;
    initDatabase(): Promise<boolean>;
    reopen: { readAll(): Promise<void> };
}

/** Real timers throughout: fake-indexeddb answers on its own `setImmediate`. */
describe('the page put away and kept, with the save opening or open', () => {
    const reload = vi.fn();
    let errors: ReturnType<typeof vi.spyOn>;
    let degradations: ReturnType<typeof vi.spyOn>;
    let ended: Promise<boolean>;

    /** The service, its open under way. `ended` is that open's own answer. */
    function make(): DatabaseService {
        reload.mockClear();
        TestBed.configureTestingModule({
            providers: [
                { provide: SAVE_INDEXED_DB, useValue: { name: uniqueDbName('put-away'), indexedDB: new IDBFactory(), IDBKeyRange } },
                { provide: PAGE_RELOAD, useValue: reload },
            ],
        });
        for (const method of ['warn', 'info', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => undefined);
        const reports = TestBed.inject(CrashReportService);
        errors = vi.spyOn(reports, 'captureException').mockImplementation(() => undefined);
        degradations = vi.spyOn(reports, 'captureDegradation').mockImplementation(() => undefined);
        const proto = DatabaseService.prototype as unknown as Internals;
        const open = proto.initDatabase;
        vi.spyOn(proto, 'initDatabase').mockImplementation(function (this: Internals) {
            return (ended = open.call(this));
        });
        return TestBed.inject(DatabaseService);
    }

    // RxDB counts open collections for the whole process (COL23 past 16).
    afterEach(async () => {
        await ended;
        const db = TestBed.inject(DatabaseService) as unknown as Internals;
        await db.database?.close().catch(() => undefined);
    });

    it('under the open: no failure and no report, and one reload when it comes back', async () => {
        const db = make();
        pageTransition('pagehide', true);
        // Dexie's channel is closed: the first database the open creates fails it.
        expect(await ended).toBe(false);
        expect(TestBed.inject(SaveOpenPutAwayService).interrupted()).toBe(true);
        expect(db.openFailure()).toBeNull();
        expect(errors).not.toHaveBeenCalled();
        expect(degradations).not.toHaveBeenCalled();
        expect(reload).not.toHaveBeenCalled();

        pageTransition('pageshow', true);
        pageTransition('pageshow', true);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('the errors such an open leaves are absorbed; any other error is not', () => {
        make();
        const putAway = TestBed.inject(SaveOpenPutAwayService);
        const closed = Object.assign(new Error('Database has been closed'), { name: 'DatabaseClosedError' });
        expect(putAway.absorbs(closed)).toBe(false);
        pageTransition('pagehide', true);
        expect(putAway.absorbs(closed)).toBe(true);
        expect(putAway.absorbs(new TypeError('x is undefined'))).toBe(false);
        pageTransition('pageshow', true);
    });

    it('open, but before the reopen has its record of the documents: a reload too', async () => {
        const db = make();
        let finish!: () => void;
        vi.spyOn((db as unknown as Internals).reopen, 'readAll').mockReturnValue(new Promise(resolve => (finish = resolve)));
        await db.ready;
        pageTransition('pagehide', true);
        pageTransition('pageshow', true);
        expect(reload).toHaveBeenCalledTimes(1);
        finish();
    });

    it('a page that is not kept changes nothing: the open goes on', async () => {
        const db = make();
        pageTransition('pagehide', false);
        expect(await ended).toBe(true);
        expect(db.openFailure()).toBeNull();
        expect(reload).not.toHaveBeenCalled();
    });

    it('under an open save: a write made while it is away lands after it, with no reload', async () => {
        const db = make();
        const readAll = vi.spyOn((db as unknown as Internals).reopen, 'readAll');
        await db.ready;
        const rows = localRows((await db.collections()).pmdLocal, 'quiz');
        await readAll.mock.results[0].value;
        await rows.insert(answer('before'));

        pageTransition('pagehide', true);
        const write = rows.insert(answer('away'));
        const closed = TestBed.inject(SaveDatabaseClosedService);
        await vi.waitFor(() => expect(closed.state()).toBe('reopening'));
        pageTransition('pageshow', true);
        await write;

        expect(closed.state()).toBe('open');
        expect((await rows.find()).map(row => row.id).sort()).toEqual(['away', 'before']);
        expect(reload).not.toHaveBeenCalled();
        expect(errors).not.toHaveBeenCalled();
    });

    // `worker-state.setup.ts`: Dexie's channel is one per worker, so a spec
    // that puts the page away and never brings it back (party-rejoin's do)
    // closed it for every database a later file creates.
    describe('a page an earlier test left put away', () => {
        it('is left here', async () => {
            make();
            await ended;
            pageTransition('pagehide', true);
        });

        it('is back before the next test: its save opens', async () => {
            const db = make();
            expect(await ended).toBe(true);
            expect(db.openFailure()).toBeNull();
        });
    });
});
