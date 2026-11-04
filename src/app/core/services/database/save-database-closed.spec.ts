import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { DialogService } from '../dialog/dialog.service';
import { DatabaseService } from './database.service';
import type { SaveDatabaseOpenError } from './open-save-database';
import { SaveDatabaseClosedService, isDatabaseClosedError } from './save-database-closed';
import { SaveDatabaseFailureHostService } from './save-database-failure-host.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';

/**
 * The save closed under a running tab (#3123): Dexie's `DatabaseClosedError`
 * on every write from then on. One report, no more guarded writes, and one
 * prompt to reload that says from when progress was not kept.
 */
describe('save database closed under the tab', () => {
    /** What Dexie throws, as RxDB hands it on (wrapped in `parameters.error`). */
    function closedError(): Error {
        const dexie = Object.assign(new Error('Database has been closed'), { name: 'DatabaseClosedError' });
        return Object.assign(new Error('RxError (SNH)'), { parameters: { error: dexie } });
    }

    function make() {
        const confirm = vi.fn<(data: { body: string; confirmLabel?: string; defaultTo?: string }) => Promise<boolean>>();
        const reload = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: DatabaseService, useValue: { openFailure: signal<SaveDatabaseOpenError | null>(null) } },
                { provide: DialogService, useValue: { open: vi.fn(), confirm } },
                { provide: TranslateService, useValue: { instant: (key: string, params?: { time?: string }) => (params?.time ? `${key} ${params.time}` : key) } },
                { provide: PAGE_RELOAD, useValue: reload },
            ],
        });
        const host = TestBed.inject(SaveDatabaseFailureHostService);
        const closed = TestBed.inject(SaveDatabaseClosedService);
        const reports = TestBed.inject(CrashReportService);
        const captured = vi.spyOn(reports, 'captureException').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        return { host, closed, reports, captured, confirm, reload };
    }

    afterEach(() => TestBed.resetTestingModule());

    it('knows the error however it is wrapped, and nothing else', () => {
        expect(isDatabaseClosedError(closedError())).toBe(true);
        expect(isDatabaseClosedError(new Error('RxStorageInstanceDexie is closed pmd_online_db-pmdProfile'))).toBe(true);
        expect(isDatabaseClosedError(new Error('QuotaExceededError'))).toBe(false);
        expect(isDatabaseClosedError('Database has been closed')).toBe(false);
    });

    it('reports the first closed write once, drops the rest, and asks once to reload', async () => {
        const { host, closed, reports, captured, confirm, reload } = make();
        confirm.mockResolvedValue(true);
        host.installHost();

        reports.reportRejection('save/profile')(closedError());
        reports.reportRejection('save/roster')(closedError());
        reports.captureUnhandled(closedError());
        TestBed.tick();
        await Promise.resolve();

        expect(closed.isClosed()).toBe(true);
        expect(captured).toHaveBeenCalledTimes(1);
        expect(captured.mock.calls[0][1]).toMatchObject({ fingerprint: ['save-db-closed'] });
        expect(confirm).toHaveBeenCalledTimes(1);
        const time = new Date(closed.closedAt()!).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        expect(confirm.mock.calls[0][0]).toMatchObject({
            body: `save_closed.body ${time}`,
            confirmLabel: 'save_closed.reload',
            defaultTo: 'confirm',
        });
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('stops starting guarded save writes once the save is closed', async () => {
        TestBed.configureTestingModule({});
        const db = TestBed.runInInjectionContext(() => new DatabaseService());
        const write = vi.fn(async () => 'written');
        expect(await db.withSaveMutation(db.saveGeneration, () => true, write)).toBe('written');

        TestBed.inject(SaveDatabaseClosedService).note(closedError());
        expect(await db.withSaveMutation(db.saveGeneration, () => true, write)).toBeNull();
        expect(write).toHaveBeenCalledTimes(1);
    });
});
