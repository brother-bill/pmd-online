import { TestBed } from '@angular/core/testing';
import { environment } from '../../../../environments/environment';
import { BALANCE } from '../../../shared/config/balance.config';
import { SAVE_QUOTA_REPORT } from '../database/save-storage-unavailable';
import { CutsceneCancelledError } from '../../../shared/lib/cutscene-stage/cutscene-run';
import { CrashReportService, SENTRY_SDK_LOADER, type SentrySdk } from './crash-report.service';
import { provideCrashReporting } from './crash-reporting-error-handler';
import { RecentErrorRing, recentErrorMessage, uncaughtBefore } from './recent-errors';

/**
 * The last few client errors and handled warnings, kept for the bug report's diagnostics (#6342):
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

        describe('handled warnings', () => {
            const at = (second: number) => new Date(Date.UTC(2026, 11, 21, 0, 0, second));
            const rows = (ring: RecentErrorRing) => ring.list().map(row => row.where);

            it('a repeat is one row, moved to the end with the newer time', () => {
                const ring = new RecentErrorRing({ capacity: 3, messageChars: 10 });
                ring.recordWarning('The game loop stopped', 'loop', at(1));
                ring.record(new Error('e'), 'error', at(2));
                ring.recordWarning('The game loop stopped', 'loop', at(3));
                expect(ring.list()).toEqual([
                    { at: '2026-12-21T00:00:02.000Z', where: 'error', message: 'Error: e' },
                    { at: '2026-12-21T00:00:03.000Z', where: 'loop', message: 'The game l' },
                ]);
            });

            it('another message, another place or an error with the same words is its own row', () => {
                const ring = new RecentErrorRing({ capacity: 5, messageChars: 300 });
                ring.record('blocked', 'a', at(1));
                ring.recordWarning('blocked', 'a', at(2));
                ring.recordWarning('salvaged', 'a', at(3));
                ring.recordWarning('blocked', 'b', at(4));
                expect(ring.list()).toHaveLength(4);
            });

            it('a full ring drops its oldest warning before any error, then its oldest error', () => {
                const ring = new RecentErrorRing({ capacity: 3, messageChars: 300 });
                ring.record(new Error('1'), 'e1', at(1));
                ring.recordWarning('w', 'w1', at(2));
                ring.recordWarning('w', 'w2', at(3));
                ring.record(new Error('2'), 'e2', at(4));
                expect(rows(ring)).toEqual(['e1', 'w2', 'e2']);
                ring.recordWarning('w', 'w3', at(5));
                expect(rows(ring)).toEqual(['e1', 'e2', 'w3']);
                ring.record(new Error('3'), 'e3', at(6));
                expect(rows(ring)).toEqual(['e1', 'e2', 'e3']);
                ring.record(new Error('4'), 'e4', at(7));
                expect(rows(ring)).toEqual(['e2', 'e3', 'e4']);
            });

            it('never pushes an error out of a ring full of them', () => {
                const ring = new RecentErrorRing({ capacity: 2, messageChars: 300 });
                ring.record(new Error('1'), 'e1', at(1));
                ring.record(new Error('2'), 'e2', at(2));
                ring.recordWarning('w', 'w1', at(3));
                expect(rows(ring)).toEqual(['e1', 'e2']);
            });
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

        it('keeps every uncaught error with its time, one judged not the game\'s too', () => {
            vi.useFakeTimers({ toFake: ['performance'], now: 0 });
            try {
                const reports = service();
                const start = performance.now();
                const foreign = new TypeError("undefined is not an object (evaluating 'window.ethereum.selectedAddress')");
                reports.captureUnhandled(foreign);
                vi.advanceTimersByTime(1_000);
                const own = new Error('thrown');
                reports.captureUnhandled(own);
                expect(reports.recentErrors().map(entry => entry.message)).toEqual(['Error: thrown']);
                const kept = reports.uncaughtErrors();
                expect(kept.map(entry => entry.error)).toEqual([foreign, own]);
                expect(uncaughtBefore(kept, start - 1)).toBeNull();
                expect(uncaughtBefore(kept, start + 999)?.error).toBe(foreign);
                expect(uncaughtBefore(kept, start + 1_000)?.error).toBe(own);
                for (let i = 0; i < 50; i++) reports.captureUnhandled(new Error('thrown'));
                expect(reports.uncaughtErrors()).toHaveLength(20);
            } finally {
                vi.useRealTimers();
            }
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

        it('lists a handled warning by its where and message, never its tags or extra', () => {
            const reports = service();
            reports.captureDegradation('game-loop-stopped', 'The game loop stopped', { scene: 'TAG-SENTINEL' }, 'warning', {
                stack: 'EXTRA-SENTINEL',
            });
            const recent = reports.recentErrors();
            expect(recent).toEqual([{ at: expect.any(String), where: 'game-loop-stopped', message: 'The game loop stopped' }]);
            expect(JSON.stringify(recent)).not.toContain('SENTINEL');
        });

        it('leaves an info degradation out: an outcome, not a fault', () => {
            const reports = service();
            reports.captureDegradation('save/reopened', 'The save was reopened', {}, 'info');
            expect(reports.recentErrors()).toEqual([]);
        });

        it('lists a warning the budget withholds from Sentry', () => {
            const reports = service();
            // A day this device is not sampled for: the kind is counted, not sent.
            vi.spyOn(Math, 'random').mockReturnValue(BALANCE.crashReportExpectedNetworkSampleRate);
            const sent = vi.spyOn(reports, 'captureMessage');
            reports.captureDegradation('party/connectivity', 'Party link dropped: ice-failed');
            expect(sent).not.toHaveBeenCalled();
            expect(reports.recentErrors()).toEqual([
                expect.objectContaining({ where: 'party/connectivity', message: 'Party link dropped: ice-failed' }),
            ]);
        });

        it('lists a repeated warning once, with the newer time, though it is sent once', () => {
            vi.useFakeTimers({ now: Date.UTC(2026, 11, 21, 10, 0, 0) });
            try {
                const reports = service();
                reports.captureDegradation('tutorial-skip/recovery', 'Tutorial skip recovery blocked');
                vi.setSystemTime(Date.UTC(2026, 11, 21, 10, 0, 30));
                reports.captureDegradation('tutorial-skip/recovery', 'Tutorial skip recovery blocked');
                expect(reports.recentErrors()).toEqual([
                    { at: '2026-12-21T10:00:30.000Z', where: 'tutorial-skip/recovery', message: 'Tutorial skip recovery blocked' },
                ]);
            } finally {
                vi.useRealTimers();
            }
        });

        it('makes room for an error by dropping a warning, not an older error', () => {
            const reports = service();
            reports.captureException(new Error('oldest'), { tags: { where: 'error/0' } });
            reports.captureDegradation('game-loop-stopped', 'The game loop stopped');
            for (let i = 1; i < BALANCE.bugReport.recentErrors; i++) {
                reports.captureException(new Error(`boom ${i}`), { tags: { where: `error/${i}` } });
            }
            expect(reports.recentErrors().map(entry => entry.where)).toEqual(['error/0', 'error/1', 'error/2', 'error/3', 'error/4']);
        });

        it('an exception that becomes a degradation keeps its one row, beside the state it was reported as', () => {
            const reports = service();
            const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
            reports.reportRejection('save/roster')(quota);
            expect(reports.recentErrors().map(entry => [entry.where, entry.message])).toEqual([
                ['save/roster', 'QuotaExceededError: full'],
                [SAVE_QUOTA_REPORT.where, SAVE_QUOTA_REPORT.message],
            ]);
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
