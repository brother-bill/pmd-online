import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { CRASH_REPORTING_OPTIONS, CrashReportService as SharedCrashReportService } from '@singularity/ngx-utils';
import { environment } from '../../../../environments/environment';
import { CATALOG_MISMATCH_REPORT, CrashReportService, SENTRY_SDK_LOADER, WORKER_FAILURE_REPORT, type SentrySdk } from './crash-report.service';
import { provideCrashReporting } from './crash-reporting-error-handler';
import { BALANCE } from '../../../shared/config/balance.config';
import { BuildVersionService } from '../build-version/build-version.service';
import {
    SAVE_CLOSED_BY_VERSIONCHANGE_REPORT,
    SAVE_CLOSED_REPORT,
    SAVE_REOPENED_REPORT,
    SaveDatabaseClosedService,
    SaveNotWrittenError,
} from '../database/save-database-closed';
import { SaveDatabaseOpenError } from '../database/open-save-database';
import { SAVE_DISK_REPORT, SAVE_QUOTA_REPORT } from '../database/save-storage-unavailable';
import { SaveDatabaseDeletedService } from '../database/save-database-deleted';
import { CutsceneCancelledError } from '../../../shared/lib/cutscene-stage/cutscene-run';
import { AppUpdateService } from '../app-update/app-update.service';
import { FOREIGN_SUMMARY_WHERE } from './foreign-reports';

const DSN = 'https://0123456789abcdef0123456789abcdef@o1.ingest.us.sentry.io/2';
const TUNNEL = '/api/pmd/issues';

/** A loader the test settles by hand: what the lazy chunk's `import()` would do. */
function deferredLoader() {
    let resolve!: (sdk: SentrySdk) => void;
    const load = vi.fn(
        () =>
            new Promise<SentrySdk>(res => {
                resolve = res;
            }),
    );
    return { load, resolve: (sdk: SentrySdk) => resolve(sdk) };
}

function fakeSdk() {
    return {
        init: vi.fn(),
        addBreadcrumb: vi.fn(),
        captureException: vi.fn(),
        captureMessage: vi.fn(),
    };
}

/** Settles every promise callback queued so far (the loader's `then`s). */
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/**
 * The tracker itself (the lazy SDK chunk, the errors-only init, the dedupe,
 * feedback) is ngx-utils' `CrashReportService`, and its own specs pin it.
 * These pin what the game adds: where its reports go, its bounds, its
 * connectivity breadcrumbs and the save database closing under the tab.
 */
describe('CrashReportService (pmd-online)', () => {
    const original = { dsn: environment.sentryDsn, tunnel: environment.sentryTunnel };

    function withLoader(load: () => Promise<SentrySdk>, providers: unknown[] = []): CrashReportService {
        TestBed.configureTestingModule({
            providers: [provideCrashReporting(), { provide: SENTRY_SDK_LOADER, useValue: load }, ...(providers as never[])],
        });
        return TestBed.inject(CrashReportService);
    }

    function configure(): void {
        environment.sentryDsn = DSN;
        environment.sentryTunnel = TUNNEL;
    }

    afterEach(() => {
        environment.sentryDsn = original.dsn;
        environment.sentryTunnel = original.tunnel;
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    it('is the shared service the ErrorHandler reports through: one instance, one dedupe', () => {
        withLoader(deferredLoader().load);
        expect(TestBed.inject(SharedCrashReportService)).toBe(TestBed.inject(CrashReportService));
    });

    it('with no tracker configured (dev, e2e), logs the tags and fetches nothing', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { load } = deferredLoader();
        const reports = withLoader(load);
        reports.captureException(new Error('boom'), { tags: { 'save_db.code': 'DM4' } });
        reports.captureDegradation('sprite-fallback', 'sprite fallback: no-manager');
        reports.connectivityBreadcrumb({ event: 'attempt-start', attempt: 1 });
        expect(error).toHaveBeenCalledWith('[crash-report]', { 'save_db.code': 'DM4' }, expect.any(Error));
        expect(load).not.toHaveBeenCalled();
    });

    it("takes the game's options: the environment's DSN and tunnel, and its tuning numbers", () => {
        configure();
        withLoader(deferredLoader().load);
        expect(TestBed.inject(CRASH_REPORTING_OPTIONS)).toEqual(
            expect.objectContaining({
                dsn: DSN,
                tunnel: TUNNEL,
                maxDistinctPerSession: BALANCE.crashReportMaxDistinctPerSession,
                maxBreadcrumbs: BALANCE.mpConnectivityBreadcrumbCap,
                feedbackTimeoutMs: BALANCE.issueReportSendTimeoutMs,
            }),
        );
    });

    it('inits with the DSN, the same-origin tunnel and errors-only options, under the build read at load', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        configure();
        const version = signal('dev');
        const { load, resolve } = deferredLoader();
        const reports = withLoader(load, [{ provide: BuildVersionService, useValue: { version, runningMain: () => 'main-OLD00000.js' } }]);
        reports.captureException(new Error('boom'), { tags: { where: 'test' } });
        // version.json lands while the chunk is on its way.
        version.set('2026.10.06+abc1234');
        const sentry = fakeSdk();
        resolve(sentry);
        await flush();
        expect(sentry.init).toHaveBeenCalledOnce();
        expect(sentry.init.mock.calls[0]).toEqual([
            expect.objectContaining({
                dsn: DSN,
                tunnel: TUNNEL,
                release: '2026.10.06+abc1234',
                environment: 'production',
                tracesSampleRate: 0,
                sendDefaultPii: false,
            }),
        ]);
        // The game sends no scrubber: its reports carry no money or bodies.
        expect(sentry.init.mock.calls[0][0]).not.toHaveProperty('beforeSend');
        // The release is what the server said at boot; the tag is the code in this tab.
        expect(sentry.captureException).toHaveBeenCalledWith(
            expect.any(Error),
            expect.objectContaining({ tags: { where: 'test', running_main: 'main-OLD00000.js' } }),
        );
    });

    it('an unstamped build sends no release rather than calling itself dev', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        configure();
        const sentry = fakeSdk();
        const reports = withLoader(() => Promise.resolve(sentry), [
            { provide: BuildVersionService, useValue: { version: signal('dev'), runningMain: () => null } },
        ]);
        reports.captureUnhandled(new Error('boom'));
        await flush();
        expect(sentry.init.mock.calls[0][0]).not.toHaveProperty('release');
    });

    it('buffers bounded allow-listed breadcrumbs without loading and replays them once, before the delayed capture', async () => {
        configure();
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { load, resolve } = deferredLoader();
        const reports = withLoader(load);
        for (let i = 1; i <= BALANCE.mpConnectivityBreadcrumbCap + 3; i++) {
            reports.connectivityBreadcrumb({ event: 'attempt-start', attempt: i, roomId: 'SECRET', error: 'private' } as never);
        }
        reports.connectivityBreadcrumb({ event: 'SECRET', attempt: 1 } as never);
        reports.connectivityBreadcrumb({ event: 'attempt-end', attempt: 0 });
        reports.connectivityBreadcrumb({ event: 'attempt-end', attempt: 1.5 });
        expect(load).not.toHaveBeenCalled();

        reports.captureDegradation('party/connectivity', 'Party connection failed: join-error');
        const sentry = fakeSdk();
        const events: string[] = [];
        sentry.addBreadcrumb.mockImplementation((crumb: unknown) => {
            events.push(JSON.stringify(crumb));
        });
        sentry.captureMessage.mockImplementation(() => {
            events.push('capture');
        });
        resolve(sentry);
        await flush();
        expect(sentry.addBreadcrumb).toHaveBeenCalledTimes(BALANCE.mpConnectivityBreadcrumbCap);
        expect(sentry.addBreadcrumb.mock.calls[0][0]).toEqual({
            category: 'connectivity',
            message: 'attempt-start',
            timestamp: expect.any(Number),
            data: { attempt: 4 },
        });
        expect(sentry.captureMessage).toHaveBeenCalledTimes(1);
        expect(events.at(-1)).toBe('capture');
        expect(events.join()).not.toContain('SECRET');
        expect(events.join()).not.toContain('private');
        reports.captureDegradation('party/connectivity', 'Party connection failed: password');
        expect(sentry.addBreadcrumb).toHaveBeenCalledTimes(BALANCE.mpConnectivityBreadcrumbCap);

        // Once loaded, a breadcrumb goes straight to the SDK.
        reports.connectivityBreadcrumb({ event: 'peer-connected', attempt: 2 });
        expect(sentry.addBreadcrumb).toHaveBeenCalledTimes(BALANCE.mpConnectivityBreadcrumbCap + 1);
    });

    it('a paired or link-drop breadcrumb keeps only allow-listed enum facts (PMD-ONLINE-H, PMD-ONLINE-K)', async () => {
        configure();
        const sentry = fakeSdk();
        const reports = withLoader(() => Promise.resolve(sentry));
        reports.connectivityBreadcrumb({
            event: 'paired',
            attempt: 3,
            facts: {
                ttfp: '1-3s', route: 'direct-nat', local_types: 'host,srflx',
                // Not on the list, or not an enum: dropped.
                roomId: 'party-SHARE7', peer: 'aliceAAAAAAAAAAAAAAA', turn: 'turns://turn.example:3478',
                intent: 'a free text value with spaces',
            },
        });
        reports.connectivityBreadcrumb({ event: 'link-drop', attempt: 3, facts: { cause: 'graceful', recovered: 'no', peers: '1' } });
        // A breadcrumb rides on the next report; it never opens one.
        expect(sentry.captureMessage).not.toHaveBeenCalled();
        reports.captureDegradation('party/connectivity', 'Party connection failed: join-error');
        await flush();
        expect(sentry.addBreadcrumb.mock.calls.map(([crumb]) => crumb)).toEqual([
            { category: 'connectivity', message: 'paired', timestamp: expect.any(Number),
                data: { ttfp: '1-3s', route: 'direct-nat', local_types: 'host,srflx', attempt: 3 } },
            { category: 'connectivity', message: 'link-drop', timestamp: expect.any(Number),
                data: { cause: 'graceful', recovered: 'no', peers: '1', attempt: 3 } },
        ]);
    });

    it('a floor desync is a breadcrumb carrying both round numbers and nothing else (2026-12-02)', async () => {
        configure();
        const sentry = fakeSdk();
        const reports = withLoader(() => Promise.resolve(sentry));
        reports.connectivityBreadcrumb({
            event: 'floor-desync',
            attempt: 2,
            facts: { cause: 'hash-mismatch', round: '44', host_round: '51', peer: 'aliceAAAAAAAAAAAAAAA' },
        });
        reports.captureDegradation('party/connectivity', 'Party connection failed: join-error');
        await flush();
        expect(sentry.addBreadcrumb.mock.calls.map(([crumb]) => crumb)).toEqual([
            { category: 'connectivity', message: 'floor-desync', timestamp: expect.any(Number),
                data: { cause: 'hash-mismatch', round: '44', host_round: '51', attempt: 2 } },
        ]);
    });

    it('a floor desync names its closed cause and its resync, never its text or a peer (2026-12-29)', async () => {
        configure();
        const sentry = fakeSdk();
        const reports = withLoader(() => Promise.resolve(sentry));
        reports.connectivityBreadcrumb({
            event: 'floor-desync',
            attempt: 2,
            facts: { cause: 'desync', desync_cause: 'round-gap', floor: '3', stopped: 'yes', round: '12', reason: 'Round gap: expected 13', peer: 'aliceAAAAAAAAAAAAAAA' },
        });
        reports.connectivityBreadcrumb({
            event: 'floor-resync',
            attempt: 2,
            facts: { desync_cause: 'round-gap', floor: '3', resynced: 'yes', resync_ms: '240' },
        });
        reports.captureDegradation('party/connectivity', 'Party connection failed: join-error');
        await flush();
        expect(sentry.addBreadcrumb.mock.calls.map(([crumb]) => crumb)).toEqual([
            { category: 'connectivity', message: 'floor-desync', timestamp: expect.any(Number),
                data: { cause: 'desync', desync_cause: 'round-gap', floor: '3', stopped: 'yes', round: '12', attempt: 2 } },
            { category: 'connectivity', message: 'floor-resync', timestamp: expect.any(Number),
                data: { desync_cause: 'round-gap', floor: '3', resynced: 'yes', resync_ms: '240', attempt: 2 } },
        ]);
    });

    it('stops sending after the game\'s session bound, and still logs what it holds back', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const reports = withLoader(deferredLoader().load);
        const capture = vi.spyOn(reports, 'captureException');
        const bound = BALANCE.crashReportMaxDistinctPerSession;
        for (let i = 0; i <= bound; i++) reports.captureUnhandled(new Error(`frame ${i}`));
        expect(capture).toHaveBeenCalledTimes(bound);
        expect(error).toHaveBeenLastCalledWith(
            '[crash-report] (not re-sent)',
            { where: 'unhandled' },
            expect.objectContaining({ message: `frame ${bound}` }),
        );
    });

    it('a write that finds the save closed is one degradation, not an error, however often it repeats (#3123)', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const reports = withLoader(deferredLoader().load);
        const exception = vi.spyOn(reports, 'captureException');
        const degradation = vi.spyOn(reports, 'captureDegradation');
        const closed = Object.assign(new Error('Database has been closed'), { name: 'DatabaseClosedError' });

        reports.reportRejection('dungeon/quicksave')(closed);
        reports.reportRejection('save/roster')(closed);
        reports.captureUnhandled(closed);

        expect(exception).not.toHaveBeenCalled();
        expect(degradation).toHaveBeenCalledOnce();
        expect(degradation).toHaveBeenCalledWith(SAVE_CLOSED_REPORT.where, SAVE_CLOSED_REPORT.message, {
            via: 'write',
            at: 'dungeon/quicksave',
            build: 'dev',
            visibility: 'visible',
        });
    });

    it('a call site\'s own capture of a write the closed save refused is the closed save, not an error (PMD-ONLINE-45)', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        configure();
        const sentry = fakeSdk();
        const reports = withLoader(() => Promise.resolve(sentry));
        const closed = TestBed.inject(SaveDatabaseClosedService);
        closed.markReopening();
        closed.markClosed();

        // What `tutorial-skip/recovery` and `district/road-out` send from
        // their own catch: the refusal the storage guard gives every write.
        reports.captureException(new SaveNotWrittenError(), { tags: { where: 'tutorial-skip/recovery' } });
        reports.captureException(new SaveNotWrittenError(), { tags: { where: 'district/road-out' } });
        await flush();
        expect(sentry.captureException).not.toHaveBeenCalled();

        // Anything else from the same call site is still a fault.
        reports.captureException(new TypeError('x is undefined'), { tags: { where: 'tutorial-skip/recovery' } });
        await flush();
        expect(sentry.captureException).toHaveBeenCalledOnce();
    });

    it('a failed open is reported by the open, whatever its cause says', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        configure();
        const sentry = fakeSdk();
        const reports = withLoader(() => Promise.resolve(sentry));
        const source = Object.assign(new Error('Database has been closed'), { name: 'DatabaseClosedError' });
        const failure = new SaveDatabaseOpenError('DatabaseClosedError', null, source.message, source);
        expect(failure.cause).toBe(source);

        reports.captureException(failure, { tags: { 'save_db.code': failure.code } });
        await flush();
        expect(sentry.captureException).toHaveBeenCalledWith(failure, expect.anything());
        expect(TestBed.inject(SaveDatabaseClosedService).isClosed()).toBe(false);
    });

    it('a write the full storage refused is one degradation a page, not an error (PMD-ONLINE-9R)', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const reports = withLoader(deferredLoader().load);
        const message = vi.spyOn(reports, 'captureMessage');
        // Dexie's BulkError over the browser's refusal, as a bulkPut rejects with it.
        const quota = Object.assign(new Error('QuotaExceededError'), { name: 'QuotaExceededError' });
        const bulk = Object.assign(new Error('Table.bulkPut(): 1 of 1 operations failed'), { name: 'BulkError', failures: [quota] });

        reports.reportRejection('save/roster')(bulk);
        reports.reportRejection('save/profile')(quota);
        reports.captureException(quota, { tags: { where: 'tutorial-skip/recovery' } });

        expect(message).toHaveBeenCalledOnce();
        expect(message).toHaveBeenCalledWith(SAVE_QUOTA_REPORT.message, {
            tags: { at: 'save/roster', where: SAVE_QUOTA_REPORT.where },
            fingerprint: [SAVE_QUOTA_REPORT.where, SAVE_QUOTA_REPORT.message],
            level: 'warning',
        });
        // Not the closed save: the next write may well fit.
        expect(TestBed.inject(SaveDatabaseClosedService).isClosed()).toBe(false);
    });

    for (const [how, outcome, storageFull, sent] of [
        ['failed as full storage: the open reports it', 'failed', true, 0],
        ['failed of something else: sent once it has', 'failed', false, 1],
        ['went through: sent once it has', 'open', false, 1],
    ] as const) {
        it(`a write the full storage refused during an open that ${how}`, () => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const reports = withLoader(deferredLoader().load);
            const message = vi.spyOn(reports, 'captureMessage');
            const open = TestBed.inject(SaveDatabaseDeletedService);
            const quota = () => Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });
            open.beginOpen();

            reports.captureUnhandled(quota());
            expect(message).not.toHaveBeenCalled();
            open.endOpen(outcome, storageFull);
            // One RxDB rejects with only after the open has ended.
            reports.captureUnhandled(quota());

            expect(message).toHaveBeenCalledTimes(sent);
        });
    }

    describe('WebKit could not open an IndexedDB file on disk (PMD-ONLINE-G4)', () => {
        /** The exact error Mobile Safari 27.2 on iOS 18.7 left uncaught, and Dexie's wrapper over it. */
        const onDisk = () => Object.assign(new Error('Unable to open database file on disk'), { name: 'UnknownError' });
        const dexieOver = () =>
            Object.assign(new Error('UnknownError Unable to open database file on disk'), { name: 'OpenFailedError', inner: onDisk() });

        it('while the save opens or its open failed: devtools only, the open reports it', () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            const reports = withLoader(deferredLoader().load);
            const deleted = TestBed.inject(SaveDatabaseDeletedService);
            const exception = vi.spyOn(reports, 'captureException');
            const degradation = vi.spyOn(reports, 'captureDegradation');
            deleted.beginOpen();

            reports.captureUnhandled(onDisk());
            reports.reportRejection('save/profile')(dexieOver());
            deleted.endOpen('failed');
            reports.captureUnhandled(onDisk());

            expect(exception).not.toHaveBeenCalled();
            expect(degradation).not.toHaveBeenCalled();
            expect(warn).toHaveBeenCalledWith(
                '[crash-report] (save storage could not open on disk, not reported: the open reports it)',
                { where: 'unhandled' },
                expect.anything(),
            );
            // Not the deleted save, nor the closed one.
            expect(deleted.deletion()).toBeNull();
            expect(TestBed.inject(SaveDatabaseClosedService).isClosed()).toBe(false);
            // Anything else is still a fault.
            reports.captureUnhandled(new TypeError('x is undefined'));
            expect(exception).toHaveBeenCalledOnce();
        });

        it('with a save open: one degradation a page, never an error', () => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const reports = withLoader(deferredLoader().load);
            const deleted = TestBed.inject(SaveDatabaseDeletedService);
            deleted.beginOpen();
            deleted.endOpen('open');
            const exception = vi.spyOn(reports, 'captureException');
            const message = vi.spyOn(reports, 'captureMessage');

            reports.captureUnhandled(onDisk());
            reports.reportRejection('save/profile')(dexieOver());
            reports.captureException(onDisk(), { tags: { where: 'tutorial-skip/recovery' } });

            expect(exception).toHaveBeenCalledOnce();
            expect(message).toHaveBeenCalledOnce();
            expect(message).toHaveBeenCalledWith(SAVE_DISK_REPORT.message, {
                tags: { at: 'unhandled', where: SAVE_DISK_REPORT.where },
                fingerprint: [SAVE_DISK_REPORT.where, SAVE_DISK_REPORT.message],
                level: 'warning',
            });
            expect(TestBed.inject(SaveDatabaseClosedService).isClosed()).toBe(false);
        });
    });

    /** What Chrome rejects with when the player clears the site's data (PMD-ONLINE-14). */
    function deletedByUser(): Error {
        return Object.assign(new Error('Database deleted by request of the user'), { name: 'UnknownError' });
    }

    /** Dexie's wrapper over a request of a transaction the deletion aborted (e2e, 2026-12-02). */
    function abortedRequest(): Error {
        const inner = Object.assign(new Error('The transaction was aborted, so the request cannot be fulfilled.'), { name: 'AbortError' });
        return Object.assign(new Error(inner.message), { name: 'AbortError', inner });
    }

    it('the save deleted while it opens: the raw IndexedDB errors are not sent, the open reports it (PMD-ONLINE-14)', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const reports = withLoader(deferredLoader().load);
        const deleted = TestBed.inject(SaveDatabaseDeletedService);
        const exception = vi.spyOn(reports, 'captureException');
        const degradation = vi.spyOn(reports, 'captureDegradation');
        deleted.beginOpen();

        reports.captureUnhandled(deletedByUser());
        expect(deleted.deletion()).toEqual({ via: 'error', detail: { change: 'delete' } });
        // Once a deletion is known, every IndexedDB error of the open is its noise.
        reports.captureUnhandled(abortedRequest());
        reports.reportRejection('save/profile')(abortedRequest());
        deleted.endOpen('failed');
        reports.captureUnhandled(abortedRequest());

        expect(exception).not.toHaveBeenCalled();
        expect(degradation).not.toHaveBeenCalled();
        expect(TestBed.inject(SaveDatabaseClosedService).isClosed()).toBe(false);
        expect(warn).toHaveBeenCalledWith(
            '[crash-report] (save deleted while opening, not reported: the open reports it)',
            { where: 'unhandled' },
            expect.anything(),
        );

        // Anything else is still a fault.
        reports.captureUnhandled(new TypeError('x is undefined'));
        expect(exception).toHaveBeenCalledOnce();
    });

    it('once the save is closed, the IndexedDB errors its close leaves are not sent either (a clear after the open)', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const reports = withLoader(deferredLoader().load);
        const deleted = TestBed.inject(SaveDatabaseDeletedService);
        deleted.beginOpen();
        deleted.endOpen('open');
        const exception = vi.spyOn(reports, 'captureException');
        const degradation = vi.spyOn(reports, 'captureDegradation');

        // What a site-data clear leaves when the open had already finished:
        // Dexie hears the close first, then the aborted requests reject.
        reports.reportSaveClosed('close', { collection: 'quizAnswers' });
        reports.captureUnhandled(abortedRequest());
        reports.reportRejection('save/profile')(abortedRequest());

        expect(exception).not.toHaveBeenCalled();
        expect(degradation).toHaveBeenCalledOnce();
        expect(degradation).toHaveBeenCalledWith(SAVE_CLOSED_REPORT.where, SAVE_CLOSED_REPORT.message, expect.objectContaining({ via: 'close' }));
        // Anything else is still a fault.
        reports.captureUnhandled(new TypeError('x is undefined'));
        expect(exception).toHaveBeenCalledOnce();
    });

    it('an IndexedDB error with no deletion known is still sent', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const reports = withLoader(deferredLoader().load);
        TestBed.inject(SaveDatabaseDeletedService).beginOpen();
        const exception = vi.spyOn(reports, 'captureException');
        reports.captureUnhandled(abortedRequest());
        expect(exception).toHaveBeenCalledOnce();
    });

    describe('a bare Dexie transaction abort while the save reads open (Sentry: "AbortError: Transaction aborted", 447 events)', () => {
        /** Dexie 4.0.10's `new exceptions.Abort()`: what a transaction the browser aborted with no error of its own rejects with. */
        function bareAbort(): Error {
            return Object.assign(new Error('Transaction aborted'), { name: 'AbortError', inner: null });
        }

        function setUp(visibility: DocumentVisibilityState = 'visible') {
            vi.useFakeTimers();
            const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            const state = { visibility };
            vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state.visibility);
            const reports = withLoader(deferredLoader().load);
            const closed = TestBed.inject(SaveDatabaseClosedService);
            // What reaches the tracker itself, past every rule of the game's.
            const exception = vi.spyOn(SharedCrashReportService.prototype, 'captureException');
            const breadcrumb = vi.spyOn(reports, 'addBreadcrumb');
            const hold = () => vi.advanceTimersByTime(BALANCE.crashReportSaveAbortHoldMs);
            return { reports, closed, exception, breadcrumb, info, state, hold };
        }

        afterEach(() => {
            vi.useRealTimers();
        });

        it('on a hidden page (background, freeze, unload) it is a breadcrumb, never sent', () => {
            const { reports, closed, exception, breadcrumb, info, hold } = setUp('hidden');

            reports.captureUnhandled(bareAbort());
            reports.reportRejection('save/profile')(bareAbort());
            reports.captureException(bareAbort(), { tags: { where: 'district/road-out' } });
            hold();

            expect(exception).not.toHaveBeenCalled();
            expect(breadcrumb).toHaveBeenCalledTimes(3);
            expect(breadcrumb).toHaveBeenCalledWith(
                expect.objectContaining({ category: 'save', message: 'transaction aborted', data: { where: 'unhandled', why: 'page hidden' } }),
            );
            expect(info).toHaveBeenCalledWith('[crash-report] (transaction aborted, not reported: page hidden)', { where: 'unhandled' }, expect.any(Error));
            // Nothing about the save changed: an abort is not a close.
            expect(closed.state()).toBe('open');
        });

        it('on a visible page it is held, and absorbed when the save closes or starts reopening meanwhile', () => {
            const { reports, closed, exception, breadcrumb, hold } = setUp();
            const degradation = vi.spyOn(reports, 'captureDegradation');

            // The browser aborts the transactions first, then fires the close.
            reports.captureUnhandled(bareAbort());
            vi.advanceTimersByTime(BALANCE.crashReportSaveAbortHoldMs / 2);
            expect(exception).not.toHaveBeenCalled();
            reports.reportSaveClosed('close', { collection: 'pmdProfile' });
            hold();

            expect(exception).not.toHaveBeenCalled();
            expect(degradation).toHaveBeenCalledOnce();
            expect(degradation).toHaveBeenCalledWith(SAVE_CLOSED_REPORT.where, SAVE_CLOSED_REPORT.message, expect.objectContaining({ via: 'close' }));
            expect(breadcrumb).toHaveBeenCalledWith(expect.objectContaining({ message: 'transaction aborted', data: { where: 'unhandled', why: 'save closed' } }));
            expect(closed.isClosed()).toBe(true);
        });

        it('a reopen that already finished inside the hold still absorbs it', () => {
            const { reports, closed, exception, breadcrumb, hold } = setUp();

            reports.reportRejection('save/roster')(bareAbort());
            closed.markReopening();
            closed.markReopened();
            hold();

            expect(closed.isClosed()).toBe(false);
            expect(exception).not.toHaveBeenCalled();
            expect(breadcrumb).toHaveBeenCalledWith(expect.objectContaining({ data: { where: 'save/roster', why: 'save closed' } }));
        });

        it("the tab replacing its own database (a recreate) absorbs it, during the replace or started inside the hold", () => {
            const { reports, closed, exception, breadcrumb, hold } = setUp();

            closed.beginReplace();
            reports.captureUnhandled(bareAbort());
            closed.markReplaced();
            closed.endReplace();
            expect(breadcrumb).toHaveBeenCalledWith(expect.objectContaining({ data: { where: 'unhandled', why: 'save being replaced' } }));

            reports.reportRejection('save/profile')(bareAbort());
            closed.beginReplace();
            closed.markReplaced();
            closed.endReplace();
            hold();

            expect(closed.state()).toBe('open');
            expect(exception).not.toHaveBeenCalled();
            expect(breadcrumb).toHaveBeenCalledWith(expect.objectContaining({ data: { where: 'save/profile', why: 'save closed' } }));
        });

        it('a page that goes hidden inside the hold absorbs it too (the tab torn down)', () => {
            const { reports, exception, breadcrumb, state, hold } = setUp();

            reports.captureUnhandled(bareAbort());
            state.visibility = 'hidden';
            hold();

            expect(exception).not.toHaveBeenCalled();
            expect(breadcrumb).toHaveBeenCalledWith(expect.objectContaining({ data: { where: 'unhandled', why: 'page hidden' } }));
        });

        it('on a visible page with the save still open after the hold, it is sent as the lost write it is, by the path it came', () => {
            const { reports, exception, hold } = setUp();
            const unhandled = bareAbort();
            const rejected = bareAbort();
            const direct = bareAbort();

            reports.captureUnhandled(unhandled);
            reports.reportRejection('save/profile')(rejected);
            reports.captureException(direct, { tags: { where: 'tutorial-skip/recovery' } });
            // Held, not yet sent.
            expect(exception).not.toHaveBeenCalled();
            hold();

            expect(exception).toHaveBeenCalledTimes(3);
            expect(exception).toHaveBeenCalledWith(unhandled, { tags: { where: 'unhandled' } });
            expect(exception).toHaveBeenCalledWith(rejected, { tags: { where: 'save/profile' }, fingerprint: ['rejection', 'save/profile'] });
            expect(exception).toHaveBeenCalledWith(direct, { tags: { where: 'tutorial-skip/recovery' } });
            // Recorded once each for the bug report, when it was met.
            expect(reports.recentErrors().filter(e => e.message === 'AbortError: Transaction aborted')).toHaveLength(3);

            // Still under the dedupe: the same abort again is not a second report.
            exception.mockClear();
            reports.captureUnhandled(bareAbort());
            hold();
            expect(exception).not.toHaveBeenCalled();
        });

        it('an abort that carries a request error is not held: sent at once, as before', () => {
            const { reports, exception } = setUp();
            const inner = Object.assign(new Error('Key already exists in the object store.'), { name: 'ConstraintError' });
            reports.captureUnhandled(Object.assign(new Error('ConstraintError Key already exists'), { name: 'AbortError', inner }));
            expect(exception).toHaveBeenCalledOnce();
        });
    });

    it('the save deleted under an OPEN save is the closed save: one degradation, every write refused (#3123)', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const reports = withLoader(deferredLoader().load);
        const deleted = TestBed.inject(SaveDatabaseDeletedService);
        deleted.beginOpen();
        deleted.endOpen('open');
        const exception = vi.spyOn(reports, 'captureException');
        const degradation = vi.spyOn(reports, 'captureDegradation');

        reports.reportRejection('save/roster')(deletedByUser());
        reports.captureUnhandled(deletedByUser());

        expect(exception).not.toHaveBeenCalled();
        expect(TestBed.inject(SaveDatabaseClosedService).isClosed()).toBe(true);
        expect(degradation).toHaveBeenCalledOnce();
        expect(degradation).toHaveBeenCalledWith(SAVE_CLOSED_REPORT.where, SAVE_CLOSED_REPORT.message, {
            via: 'write',
            at: 'save/roster',
            change: 'delete',
            build: 'dev',
            visibility: 'visible',
        });
    });

    it('a cutscene stopped by its scene shutting down is not a fault: nothing sent, nothing logged as an error (PMD-ONLINE-S/T/V/W)', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const reports = withLoader(deferredLoader().load);
        const exception = vi.spyOn(reports, 'captureException');

        reports.reportRejection('landing/pond-unlock')(new CutsceneCancelledError());
        reports.captureUnhandled(new CutsceneCancelledError());
        expect(exception).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();

        // What it replaced still is one: the fault a dead scene used to raise.
        reports.reportRejection('landing/pond-unlock')(new TypeError("Cannot read properties of undefined (reading 'startFollow')"));
        expect(exception).toHaveBeenCalledOnce();
    });

    it('the browser refusing to start media before a gesture is not a fault: nothing sent, a console note (PMD-ONLINE-10)', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
        const reports = withLoader(deferredLoader().load);
        const exception = vi.spyOn(reports, 'captureException');
        const refusal = (message: string) => new DOMException(message, 'NotAllowedError');

        // Firefox (media, and a Web Audio start it blocks), then Chrome's two.
        reports.captureUnhandled(refusal('The play method is not allowed by the user agent or the platform in the current context, possibly because the user denied permission.'));
        reports.captureUnhandled(refusal("play() failed because the user didn't interact with the document first. https://goo.gl/xX8pDD"));
        reports.reportRejection('title/loop')(refusal('play() can only be initiated by a user gesture.'));

        expect(exception).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
        expect(info).toHaveBeenCalledTimes(3);

        // The same name from anything that is not starting media is still sent.
        reports.captureUnhandled(refusal('Write permission denied.'));
        expect(exception).toHaveBeenCalledOnce();
    });

    it('a pending play() overtaken by a source change is not a fault: nothing sent, a console note (PMD-ONLINE-1Q)', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
        const reports = withLoader(deferredLoader().load);
        const exception = vi.spyOn(reports, 'captureException');
        const abort = (message: string) => new DOMException(message, 'AbortError');

        // Firefox's wording (the launch-day issue), then Chrome's.
        reports.captureUnhandled(abort("The fetching process for the media resource was aborted by the user agent at the user's request."));
        reports.reportRejection('title/loop')(abort('The play() request was interrupted by a new load request. https://goo.gl/LdLk22'));

        expect(exception).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
        expect(info).toHaveBeenCalledTimes(2);

        // An AbortError that is not media (an IndexedDB transaction) is still sent.
        reports.captureUnhandled(abort('The transaction was aborted, so the request cannot be fulfilled.'));
        expect(exception).toHaveBeenCalledOnce();
    });

    it('a request aborted on purpose is not a fault when it reaches the window: nothing sent, a console note (PMD-ONLINE-X)', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
        const reports = withLoader(deferredLoader().load);
        const exception = vi.spyOn(reports, 'captureException');
        const aborted = () => new DOMException('signal is aborted without reason', 'AbortError');

        reports.captureUnhandled(aborted());
        expect(exception).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
        expect(info).toHaveBeenCalledOnce();
        expect(reports.recentErrors()).toEqual([]);

        // A call site that reports its own rejection wanted that answer.
        reports.reportRejection('home/sync')(aborted());
        expect(exception).toHaveBeenCalledOnce();
    });

    it('a lazy chunk that failed to load is still sent, and asks whether this tab is an old build (PMD-ONLINE-7)', () => {
        const reports = withLoader(deferredLoader().load);
        const exception = vi.spyOn(reports, 'captureException');
        const chunkFailed = vi.spyOn(TestBed.inject(AppUpdateService), 'chunkFailed').mockResolvedValue();
        const stale = new TypeError('Failed to fetch dynamically imported module: https://pmd-online.com/chunk-ABC.js');

        reports.captureUnhandled(stale);
        expect(chunkFailed).toHaveBeenCalledOnce();
        expect(exception).toHaveBeenCalledOnce();

        reports.reportRejection('dungeon/turn-loop')(new TypeError('x is undefined'));
        expect(chunkFailed).toHaveBeenCalledOnce();
    });

    it("a @defer block whose code failed to load (NG0750, uncaught) takes the same path", () => {
        const reports = withLoader(deferredLoader().load);
        const exception = vi.spyOn(reports, 'captureException');
        const chunkFailed = vi.spyOn(TestBed.inject(AppUpdateService), 'chunkFailed').mockResolvedValue();

        reports.captureUnhandled(new Error('NG0750'));
        expect(chunkFailed).toHaveBeenCalledOnce();
        expect(exception).toHaveBeenCalledOnce();
    });

    it('a missing chunk a call site sends itself asks too: the road out between two maps did not (PMD-ONLINE-7)', () => {
        const reports = withLoader(deferredLoader().load);
        const chunkFailed = vi.spyOn(TestBed.inject(AppUpdateService), 'chunkFailed').mockResolvedValue();
        const stale = new TypeError('Failed to fetch dynamically imported module: https://pmd-online.com/chunk-XYKI4HOH.js');

        reports.captureException(stale, { tags: { where: 'district/road-out' } });
        expect(chunkFailed).toHaveBeenCalledOnce();

        reports.captureException(new TypeError('x is undefined'), { tags: { where: 'district/road-out' } });
        expect(chunkFailed).toHaveBeenCalledOnce();
    });
    describe("an uncaught error that is not the game's (PMD-ONLINE-16, -17)", () => {
        /** A throw whose only frames are another origin's script, as a browser would give it. */
        const foreign = (message: string) =>
            Object.assign(new TypeError(message), {
                stack: `TypeError: ${message}\n    at fbq (https://connect.facebook.net/en_US/fbevents.js:24:1)`,
            });

        it('is not sent and does not spend the session bound; a console note is all it leaves', () => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
            const reports = withLoader(deferredLoader().load);
            const exception = vi.spyOn(reports, 'captureException');
            const message = vi.spyOn(reports, 'captureMessage');

            reports.captureUnhandled(new TypeError("undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')"));
            reports.captureUnhandled(new ReferenceError("Can't find variable: __firefox__"));
            reports.captureUnhandled(foreign('fbq is not defined'));
            expect(exception).not.toHaveBeenCalled();
            expect(message).not.toHaveBeenCalled();
            expect(info).toHaveBeenCalledTimes(3);

            for (let i = 0; i < BALANCE.crashReportMaxDistinctPerSession; i++) reports.captureUnhandled(new Error(`ours ${i}`));
            expect(exception).toHaveBeenCalledTimes(BALANCE.crashReportMaxDistinctPerSession);
        });

        it("the game's own throw, and anything the game's own call site reports, are still sent", () => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const reports = withLoader(deferredLoader().load);
            const exception = vi.spyOn(reports, 'captureException');
            const own = Object.assign(new TypeError('boom'), {
                stack: `TypeError: boom\n    at HubWorldScene.update (${location.origin}/chunk-HUB.js:10:5)`,
            });
            reports.captureUnhandled(own);
            reports.reportRejection('sync/push')(foreign('fbq is not defined'));
            expect(exception).toHaveBeenCalledTimes(2);
        });

        it("sends an earlier day's count as one sampled info event, grouped as one issue", () => {
            vi.spyOn(console, 'info').mockImplementation(() => undefined);
            vi.spyOn(Math, 'random').mockReturnValue(0);
            const now = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 2, 12));
            const reports = withLoader(deferredLoader().load);
            const message = vi.spyOn(reports, 'captureMessage');

            reports.captureUnhandled(new ReferenceError("Can't find variable: __firefox__"));
            reports.captureUnhandled(foreign('fbq is not defined'));
            expect(message).not.toHaveBeenCalled();

            now.mockReturnValue(Date.UTC(2026, 11, 3, 8));
            reports.captureUnhandled(foreign('fbq is not defined'));
            expect(message).toHaveBeenCalledOnce();
            expect(message).toHaveBeenCalledWith('filtered 2 foreign reports', {
                level: 'info',
                tags: {
                    where: FOREIGN_SUMMARY_WHERE,
                    day: '2026-12-02',
                    sample_rate: String(BALANCE.crashReportForeignSummarySampleRate),
                },
                extra: {
                    count: 2,
                    reasons: { 'injected-global': 1, 'no-own-frame': 1 },
                    sample: "ReferenceError: Can't find variable: __firefox__",
                    network: {},
                },
                fingerprint: [FOREIGN_SUMMARY_WHERE],
            });
        });
    });

    describe('the degradation budget (owner 2026-12-03: Sentry at 4,013 of 5,000)', () => {
        const NO_PEER = 'Party connection failed: no-peer';
        const PAIRING = 'Party connection failed: pairing';

        function quiet(): void {
            vi.spyOn(console, 'info').mockImplementation(() => undefined);
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
        }

        it('an info-level degradation is never an event, only a breadcrumb on the next real report', async () => {
            quiet();
            configure();
            const sentry = fakeSdk();
            const reports = withLoader(() => Promise.resolve(sentry));
            const message = vi.spyOn(reports, 'captureMessage');
            reports.captureDegradation('tutorial-skip/recovery', 'Tutorial skip recovery salvaged', { stop: 'salvaged' }, 'info');
            expect(message).not.toHaveBeenCalled();

            reports.captureException(new Error('real'), { tags: { where: 'test' } });
            await flush();
            expect(sentry.addBreadcrumb.mock.calls.map(([crumb]) => crumb)).toEqual([
                { category: 'degradation', message: 'Tutorial skip recovery salvaged', timestamp: expect.any(Number),
                    data: { where: 'tutorial-skip/recovery', level: 'info' } },
            ]);
            expect(sentry.captureException).toHaveBeenCalledOnce();
        });

        it("a degradation's extra (the orphaned frame's freeing stack) rides on its event, and on no later one", () => {
            quiet();
            configure();
            const reports = withLoader(deferredLoader().load);
            // The shared service's: what the game's override hands on, extra merged.
            const message = vi.spyOn(SharedCrashReportService.prototype, 'captureMessage');
            reports.captureDegradation(
                'rendering/orphaned-frame', 'A texture was removed under a live Sprite in HubWorldScene',
                { scene: 'HubWorldScene', via: 'removeKey' }, 'warning', { stack: 'at unloadAllExcept (sprites.js:1:2)' },
            );
            expect(message).toHaveBeenCalledOnce();
            expect(message.mock.calls[0][1]).toEqual(expect.objectContaining({
                tags: expect.objectContaining({ where: 'rendering/orphaned-frame', via: 'removeKey' }),
                extra: { stack: 'at unloadAllExcept (sprites.js:1:2)' },
            }));

            // Deduplicated: nothing sent, and the extra is not left for the next message.
            reports.captureDegradation(
                'rendering/orphaned-frame', 'A texture was removed under a live Sprite in HubWorldScene',
                {}, 'warning', { stack: 'second' },
            );
            reports.captureMessage('explicit', { tags: { where: 'x' }, level: 'error' });
            expect(message).toHaveBeenCalledTimes(2);
            expect(message.mock.calls[1][1]).toEqual({ tags: { where: 'x' }, level: 'error' });
        });

        it('the save this tab let go of for a newer build is counted the same way, tagged with how', () => {
            quiet();
            const reports = withLoader(deferredLoader().load);
            const degradation = vi.spyOn(reports, 'captureDegradation');
            reports.reportSaveClosed('handover', { collection: 'pmdRoster' });
            expect(TestBed.inject(SaveDatabaseClosedService).isLost()).toBe(true);
            expect(degradation).toHaveBeenCalledWith(SAVE_CLOSED_BY_VERSIONCHANGE_REPORT.where, SAVE_CLOSED_BY_VERSIONCHANGE_REPORT.message,
                expect.objectContaining({ via: 'handover', collection: 'pmdRoster' }), 'info');
        });

        it('the save closed by a versionchange (a deploy retired it) is counted and a breadcrumb, never an event (2026-12-12)', () => {
            quiet();
            const random = vi.spyOn(Math, 'random').mockReturnValue(0);
            const now = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 11, 12));
            const reports = withLoader(deferredLoader().load);
            const message = vi.spyOn(reports, 'captureMessage');
            const breadcrumb = vi.spyOn(reports, 'addBreadcrumb');
            reports.reportSaveClosed('versionchange', { collection: 'pmdRoster', change: 'delete' });

            // Closed all the same: the Reload prompt is up and every write refused.
            expect(TestBed.inject(SaveDatabaseClosedService).isLost()).toBe(true);
            // On a sampled day too: info is never sent.
            expect(message).not.toHaveBeenCalled();
            expect(breadcrumb.mock.calls.map(([crumb]) => [crumb.message, crumb.data])).toEqual([
                [SAVE_CLOSED_BY_VERSIONCHANGE_REPORT.message,
                    { where: SAVE_CLOSED_REPORT.where, level: 'info', kind: 'save-closed:versionchange' }],
            ]);

            // And it is in the next day's summary.
            now.mockReturnValue(Date.UTC(2026, 11, 12, 8));
            random.mockReturnValue(0);
            reports.captureDegradation('party/connectivity', NO_PEER);
            expect(message.mock.calls[0][1].extra).toMatchObject({ network: { 'save-closed:versionchange': 1 } });
        });

        it('the save closed by the browser, or found by a write, is still a warning on any day', () => {
            quiet();
            vi.spyOn(Math, 'random').mockReturnValue(0.99);
            for (const via of ['close', 'write', 'collection'] as const) {
                const reports = withLoader(deferredLoader().load);
                const message = vi.spyOn(reports, 'captureMessage');
                reports.reportSaveClosed(via, { collection: 'pmdRoster' });
                expect(message).toHaveBeenCalledOnce();
                expect(message.mock.calls[0][0]).toBe(SAVE_CLOSED_REPORT.message);
                expect(message.mock.calls[0][1]).toMatchObject({ level: 'warning', tags: { via } });
                TestBed.resetTestingModule();
            }
        });

        it('a browser with no WebGL is an expected kind: sampled, with its GPU tags kept (2026-12-12)', () => {
            quiet();
            vi.spyOn(Math, 'random').mockReturnValue(0);
            const reports = withLoader(deferredLoader().load);
            const message = vi.spyOn(reports, 'captureMessage');
            const tags = { reason: 'no-webgl', stage: 'probe', gpu_renderer: 'ANGLE (Intel)' };
            reports.captureDegradation('render-failure', 'Game could not start: WebGL is unavailable', tags);
            expect(message).toHaveBeenCalledOnce();
            expect(message.mock.calls[0][1].tags).toEqual({
                ...tags,
                where: 'render-failure',
                budget_kind: 'render-failure:no-webgl',
                sample_rate: String(BALANCE.crashReportExpectedNetworkSampleRate),
            });
            // A browser that blocks uploads is not on the list.
            expect(reports.admitDegradation('render-failure', 'Game could not start: the browser blocked WebGL texture uploads')).toEqual({});
        });

        it('the save reopening is info and still sent, as today (PMD-ONLINE-G)', () => {
            quiet();
            const reports = withLoader(deferredLoader().load);
            const message = vi.spyOn(reports, 'captureMessage');
            reports.reportSaveReopened({});
            expect(message).toHaveBeenCalledOnce();
            expect(message.mock.calls[0][0]).toBe(SAVE_REOPENED_REPORT.message);
            expect(message.mock.calls[0][1].level).toBe('info');
        });

        it('on a sampled day, an expected-network kind sends one event per kind per session, tagged to scale back up', () => {
            quiet();
            vi.spyOn(Math, 'random').mockReturnValue(0);
            const reports = withLoader(deferredLoader().load);
            const message = vi.spyOn(reports, 'captureMessage');
            const breadcrumb = vi.spyOn(reports, 'addBreadcrumb');

            reports.captureDegradation('party/connectivity', NO_PEER, { attempt: '1' });
            reports.captureDegradation('party/connectivity', NO_PEER, { attempt: '2' });
            reports.captureDegradation('sprite-fallback', 'sprite fallback: manifest-missing (0025 Normal)');
            // The same kind with another species: still the one kind.
            reports.captureDegradation('sprite-fallback', 'sprite fallback: manifest-missing (0133 Shiny)');
            reports.captureDegradation('party/connectivity', PAIRING);

            expect(message.mock.calls.map(([text]) => text)).toEqual([
                NO_PEER,
                'sprite fallback: manifest-missing (0025 Normal)',
                PAIRING,
            ]);
            expect(message.mock.calls[0][1]).toEqual({
                tags: {
                    attempt: '1',
                    where: 'party/connectivity',
                    budget_kind: 'party-failed:no-peer',
                    sample_rate: String(BALANCE.crashReportExpectedNetworkSampleRate),
                },
                fingerprint: ['party/connectivity', NO_PEER],
                level: 'warning',
            });
            // What was held back is a breadcrumb, never lost.
            expect(breadcrumb.mock.calls.map(([crumb]) => crumb.data)).toEqual([
                { where: 'party/connectivity', level: 'warning', kind: 'party-failed:no-peer' },
                { where: 'sprite-fallback', level: 'warning', kind: 'sprite-fallback:manifest-missing' },
            ]);
        });

        it('on a day this device is not sampled for, no expected-network kind is sent at all', () => {
            quiet();
            vi.spyOn(Math, 'random').mockReturnValue(BALANCE.crashReportExpectedNetworkSampleRate);
            const reports = withLoader(deferredLoader().load);
            const message = vi.spyOn(reports, 'captureMessage');
            reports.captureDegradation('party/connectivity', NO_PEER);
            reports.captureDegradation('party/connectivity', 'Party link dropped: ice-disconnected');
            reports.captureDegradation('sprite-fallback', 'sprite fallback: no-manager (0001 Normal)');
            expect(reports.admitDegradation('party/link-health', 'Party link degraded: ping')).toBeNull();
            expect(message).not.toHaveBeenCalled();
            // An unlisted warning still goes, untagged.
            reports.captureDegradation('district/painting-missing', 'Map painting did not load (x.png)');
            expect(message).toHaveBeenCalledOnce();
            expect(message.mock.calls[0][1].tags).toEqual({ where: 'district/painting-missing' });
        });

        it('a link that keeps dropping is sent from every device, twice a day', () => {
            quiet();
            vi.spyOn(Math, 'random').mockReturnValue(0.99);
            const now = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 21, 12));
            const reports = withLoader(deferredLoader().load);
            const rejoins = () => reports.admitDegradation('party/link-health', 'Party link degraded: rejoins');
            const sent = { budget_kind: 'link-degraded:rejoins', sample_rate: '1' };
            expect([rejoins(), rejoins(), rejoins()]).toEqual([sent, sent, null]);
            now.mockReturnValue(Date.UTC(2026, 11, 22, 12));
            expect(rejoins()).toEqual(sent);
        });

        it('real errors, unlisted warnings and the closed save send as today, on any day', () => {
            quiet();
            vi.spyOn(Math, 'random').mockReturnValue(0.99);
            const reports = withLoader(deferredLoader().load);
            const exception = vi.spyOn(reports, 'captureException');
            const message = vi.spyOn(reports, 'captureMessage');
            reports.captureUnhandled(new Error('boom'));
            reports.reportRejection('sync/push')(new Error('push failed'));
            reports.captureMessage('explicit error', { tags: { where: 'x' }, level: 'error' });
            reports.captureDegradation('party/connectivity', 'Party connection failed: password');
            reports.reportSaveClosed('close');
            expect(exception).toHaveBeenCalledTimes(2);
            expect(message.mock.calls.map(([text]) => text)).toEqual([
                'explicit error',
                'Party connection failed: password',
                SAVE_CLOSED_REPORT.message,
            ]);
        });

        it("counts every expected-network degradation into the next day's summary, sent or not", () => {
            quiet();
            const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
            const now = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 2, 12));
            const reports = withLoader(deferredLoader().load);
            const message = vi.spyOn(reports, 'captureMessage');
            reports.captureDegradation('party/connectivity', NO_PEER);
            reports.captureDegradation('party/connectivity', NO_PEER);
            reports.captureDegradation('sprite-fallback', 'sprite fallback: manifest-missing (0025 Normal)');
            expect(message).not.toHaveBeenCalled();

            now.mockReturnValue(Date.UTC(2026, 11, 3, 8));
            random.mockReturnValue(0);
            reports.captureDegradation('party/connectivity', PAIRING);
            expect(message.mock.calls.map(([text]) => text)).toEqual(['counted 3 expected-network degradations', PAIRING]);
            expect(message.mock.calls[0][1]).toEqual({
                level: 'info',
                tags: { where: FOREIGN_SUMMARY_WHERE, day: '2026-12-02', sample_rate: String(BALANCE.crashReportForeignSummarySampleRate) },
                extra: { count: 0, reasons: {}, sample: '', network: { 'party-failed:no-peer': 2, 'sprite-fallback:manifest-missing': 1 } },
                fingerprint: [FOREIGN_SUMMARY_WHERE],
            });
        });
    });

    describe('paired party links, counted (doc 49 §7.6.4 (b))', () => {
        /** The browser's resolved time zone, as `Intl` would report it. */
        const timeZone = (zone: string | undefined) =>
            vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
                .mockReturnValue({ timeZone: zone } as Intl.ResolvedDateTimeFormatOptions);

        it('is never an event: the day\'s counts, with the time-zone continent, ride on the next day\'s summary beside its failures', () => {
            vi.spyOn(console, 'info').mockImplementation(() => undefined);
            const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
            const now = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 2, 12));
            const zone = timeZone('America/Chicago');
            const reports = withLoader(deferredLoader().load);
            const message = vi.spyOn(reports, 'captureMessage');
            const crumb = vi.spyOn(reports, 'addBreadcrumb');

            reports.countPairedOutcome({ route: 'relayed', account: 'signed-in', rtt: '200-300ms' });
            reports.countPairedOutcome({ route: 'relayed', account: 'signed-in', rtt: '200-300ms' });
            zone.mockReturnValue({ timeZone: 'Europe/Berlin' } as Intl.ResolvedDateTimeFormatOptions);
            reports.countPairedOutcome({ route: 'direct-nat', account: 'signed-out', rtt: '<50ms' });
            reports.captureDegradation('party/connectivity', 'Party connection failed: pairing');
            expect(message).not.toHaveBeenCalled();
            expect(crumb.mock.calls.filter(([c]) => c.category !== 'degradation')).toEqual([]);

            now.mockReturnValue(Date.UTC(2026, 11, 3, 8));
            random.mockReturnValue(0);
            reports.countPairedOutcome({ route: 'direct-lan', account: 'unknown', rtt: 'none' });
            expect(message).toHaveBeenCalledOnce();
            expect(message).toHaveBeenCalledWith('counted 1 expected-network degradation, 3 paired party links', {
                level: 'info',
                tags: { where: FOREIGN_SUMMARY_WHERE, day: '2026-12-02', sample_rate: String(BALANCE.crashReportForeignSummarySampleRate) },
                extra: {
                    count: 0,
                    reasons: {},
                    sample: '',
                    network: { 'party-failed:pairing': 1 },
                    paired: { 'relayed|signed-in|200-300ms|na': 2, 'direct-nat|signed-out|<50ms|eu': 1 },
                },
                fingerprint: [FOREIGN_SUMMARY_WHERE],
            });
        });

        it('counts a browser with no time zone as unknown, and drops facts off their enums', () => {
            vi.spyOn(Math, 'random').mockReturnValue(0);
            const now = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 2, 12));
            timeZone(undefined);
            const reports = withLoader(deferredLoader().load);
            const message = vi.spyOn(reports, 'captureMessage');
            reports.countPairedOutcome({ route: 'relayed', account: 'signed-in', rtt: '<50ms' });
            reports.countPairedOutcome({ route: '203.0.113.7' as never, account: 'signed-in', rtt: '<50ms' });
            reports.countPairedOutcome({ route: 'relayed', account: 'signed-in', rtt: '42ms' as never });

            now.mockReturnValue(Date.UTC(2026, 11, 3, 8));
            reports.countPairedOutcome({ route: 'relayed', account: 'signed-in', rtt: '<50ms' });
            expect(message.mock.calls[0][1].extra?.['paired']).toEqual({ 'relayed|signed-in|<50ms|unknown': 1 });
        });
    });

    it('a worker the update service took away is one warning with the worker\'s own words (2026-12-02)', () => {
        const reports = withLoader(deferredLoader().load);
        const message = vi.spyOn(reports, 'captureMessage');
        const error = `Hash mismatch (cacheBustedFetchFromNetwork): https://pmd-online.com/${'chunk-'.repeat(50)}.js`;
        // The update service reaches this instance through the hook it registered at construction.
        const appUpdate = TestBed.inject(AppUpdateService) as unknown as { report(failure: object): void };
        appUpdate.report({
            event: 'VERSION_INSTALLATION_FAILED',
            error,
            build: '2026.12.02+75433af',
            browser: 'Firefox 133',
            quota: 'ok',
            usageBytes: 3 * 2 ** 20,
            quotaBytes: 2 ** 30,
            controlledAtBoot: false,
            controlledNow: true,
        });
        expect(message).toHaveBeenCalledOnce();
        const [text, context] = message.mock.calls[0];
        expect(text).toBe(WORKER_FAILURE_REPORT.message);
        expect(context.level).toBe('warning');
        expect(context.tags).toMatchObject({
            where: 'app-update',
            event: 'VERSION_INSTALLATION_FAILED',
            build: '2026.12.02+75433af',
            browser: 'Firefox 133',
            quota: 'ok',
            controlled_at_boot: 'false',
            controlled_now: 'true',
        });
        expect(context.tags['error']).toHaveLength(200);
        expect(context.extra).toEqual({ error, usageMiB: 3, quotaMiB: 1024 });
    });

    it('a Register catalog mismatch is one warning tagged with both catalogs, both builds and the verdict (#7062)', () => {
        const reports = withLoader(deferredLoader().load);
        const message = vi.spyOn(reports, 'captureMessage');
        const client = '0123456789ab'.padEnd(64, 'c');
        const server = 'fedcba987654'.padEnd(64, 'd');
        reports.reportCatalogMismatch({
            clientCatalog: client,
            serverCatalog: server,
            running: { version: '2026.12.19+1111111', main: 'main-RUN00000.js' },
            served: { version: '2026.12.20+2222222', main: null },
            verdict: 'stale-client',
        });
        reports.reportCatalogMismatch({
            clientCatalog: client,
            serverCatalog: null,
            running: { version: null, main: null },
            served: null,
            verdict: 'unknown',
        });
        expect(message).toHaveBeenCalledTimes(2);
        const [text, context] = message.mock.calls[0];
        expect(text).toBe(CATALOG_MISMATCH_REPORT.message);
        expect(context.level).toBe('warning');
        expect(context.fingerprint).toEqual([CATALOG_MISMATCH_REPORT.where, CATALOG_MISMATCH_REPORT.message, 'stale-client']);
        expect(context.tags).toEqual({
            where: 'acquisition',
            client_catalog: '0123456789ab',
            server_catalog: 'fedcba987654',
            running_build: 'main-RUN00000.js',
            served_build: '2026.12.20+2222222',
            verdict: 'stale-client',
        });
        expect(context.extra).toMatchObject({ clientCatalog: client, serverCatalog: server });
        expect(message.mock.calls[1][1].tags).toMatchObject({
            server_catalog: 'unknown',
            running_build: 'unknown',
            served_build: 'unknown',
            verdict: 'unknown',
        });
    });
});
