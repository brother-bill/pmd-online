import { TestBed } from '@angular/core/testing';
import { environment } from '../../../../environments/environment';
import { BALANCE } from '../../../shared/config/balance.config';
import { CutsceneCancelledError } from '../../../shared/lib/cutscene-stage/cutscene-run';
import { CrashReportService, SENTRY_SDK_LOADER, type SentrySdk } from './crash-report.service';
import { provideCrashReporting } from './crash-reporting-error-handler';
import { RecentErrorRing, recentErrorMessage } from './recent-errors';

/**
 * The last few client errors, kept for the bug report's diagnostics (#6342):
 * memory only, per service instance, whether or not the error tracker is on.
 */
describe('recent client errors (#6342)', () => {
    describe('RecentErrorRing', () => {
        it('keeps the newest entries, oldest first', () => {
            const ring = new RecentErrorRing({ capacity: 3, messageChars: 300 });
            for (let i = 1; i <= 5; i++) ring.record(new Error(`e${i}`), `w${i}`, new Date(Date.UTC(2026, 11, 12, 0, 0, i)));
            expect(ring.list()).toEqual([
                { at: '2026-12-12T00:00:03.000Z', where: 'w3', message: 'Error: e3' },
                { at: '2026-12-12T00:00:04.000Z', where: 'w4', message: 'Error: e4' },
                { at: '2026-12-12T00:00:05.000Z', where: 'w5', message: 'Error: e5' },
            ]);
        });

        it('hands out a copy', () => {
            const ring = new RecentErrorRing({ capacity: 3, messageChars: 300 });
            ring.record(new Error('kept'), 'here');
            const list = ring.list() as unknown as { message: string }[];
            list[0].message = 'changed';
            (list as unknown[]).length = 0;
            expect(ring.list()).toEqual([expect.objectContaining({ message: 'Error: kept' })]);
        });
    });

    describe('recentErrorMessage', () => {
        it("is an Error's name and message, cut to the limit", () => {
            const error = new TypeError('x'.repeat(1000));
            const message = recentErrorMessage(error, 300);
            expect(message).toHaveLength(300);
            expect(message.startsWith('TypeError: xxx')).toBe(true);
        });

        it('a string as itself, anything else by its type only', () => {
            expect(recentErrorMessage('plain', 300)).toBe('plain');
            expect(recentErrorMessage({ secret: 'token' }, 300)).toBe('object');
            expect(recentErrorMessage(undefined, 300)).toBe('undefined');
        });
    });

    describe('CrashReportService.recentErrors', () => {
        const original = { dsn: environment.sentryDsn, tunnel: environment.sentryTunnel };

        function service(load: () => Promise<SentrySdk> = () => new Promise<SentrySdk>(() => undefined)): CrashReportService {
            TestBed.configureTestingModule({ providers: [provideCrashReporting(), { provide: SENTRY_SDK_LOADER, useValue: load }] });
            return TestBed.inject(CrashReportService);
        }

        beforeEach(() => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            vi.spyOn(console, 'info').mockImplementation(() => undefined);
        });

        afterEach(() => {
            environment.sentryDsn = original.dsn;
            environment.sentryTunnel = original.tunnel;
            vi.restoreAllMocks();
            TestBed.resetTestingModule();
        });

        it('keeps the newest BALANCE.bugReport.recentErrors (5) in order, with no SDK at all', () => {
            environment.sentryDsn = '';
            const load = vi.fn(() => new Promise<SentrySdk>(() => undefined));
            const reports = service(load);
            for (let i = 1; i <= 7; i++) reports.captureException(new Error(`boom ${i}`), { tags: { where: `site/${i}` } });

            const recent = reports.recentErrors();
            expect(BALANCE.bugReport.recentErrors).toBe(5);
            expect(recent.map(entry => [entry.where, entry.message])).toEqual([
                ['site/3', 'Error: boom 3'],
                ['site/4', 'Error: boom 4'],
                ['site/5', 'Error: boom 5'],
                ['site/6', 'Error: boom 6'],
                ['site/7', 'Error: boom 7'],
            ]);
            expect(recent.every(entry => !Number.isNaN(Date.parse(entry.at)))).toBe(true);
            expect(load).not.toHaveBeenCalled();
        });

        it('truncates a long message to BALANCE.bugReport.recentErrorMessageChars and keeps no stack or context', () => {
            const reports = service();
            const error = new Error('y'.repeat(2000));
            reports.captureException(error, { tags: { where: 'long' }, extra: { secret: 'never kept' } });
            const [entry] = reports.recentErrors();
            expect(entry.message).toHaveLength(BALANCE.bugReport.recentErrorMessageChars);
            expect(Object.keys(entry).sort()).toEqual(['at', 'message', 'where']);
            expect(JSON.stringify(entry)).not.toContain('never kept');
        });

        it('records even when the SDK could not be loaded (blocked)', async () => {
            environment.sentryDsn = 'https://0123456789abcdef0123456789abcdef@o1.ingest.us.sentry.io/2';
            const reports = service(() => Promise.reject(new Error('blocked by the client')));
            reports.captureException(new Error('first'), { tags: { where: 'a' } });
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            reports.captureException(new Error('second'), { tags: { where: 'b' } });
            expect(reports.recentErrors().map(entry => entry.message)).toEqual(['Error: first', 'Error: second']);
        });

        it('records a repeat the dedupe does not re-send, and each rejection once', () => {
            const reports = service();
            const report = reports.reportRejection('save/roster');
            report(new Error('same'));
            report(new Error('same'));
            reports.captureUnhandled(new Error('thrown'));
            expect(reports.recentErrors().map(entry => [entry.where, entry.message])).toEqual([
                ['save/roster', 'Error: same'],
                ['save/roster', 'Error: same'],
                ['unhandled', 'Error: thrown'],
            ]);
        });

        it('a capture with no where tag is recorded as direct', () => {
            const reports = service();
            reports.captureException('just a string', { tags: {} });
            expect(reports.recentErrors()).toEqual([expect.objectContaining({ where: 'direct', message: 'just a string' })]);
        });

        it('leaves out what is no fault: a cutscene stopped with its scene', () => {
            const reports = service();
            reports.reportRejection('cutscene')(new CutsceneCancelledError());
            expect(reports.recentErrors()).toEqual([]);
        });

        it('is a copy, and per instance: a new service starts empty', () => {
            const first = service();
            first.captureException(new Error('one'), { tags: { where: 'x' } });
            (first.recentErrors() as unknown[]).length = 0;
            expect(first.recentErrors()).toHaveLength(1);

            TestBed.resetTestingModule();
            expect(service().recentErrors()).toEqual([]);
        });
    });
});
