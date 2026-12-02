import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { CRASH_REPORTING_OPTIONS, CrashReportService as SharedCrashReportService } from '@singularity/ngx-utils';
import { environment } from '../../../../environments/environment';
import { CrashReportService, SENTRY_SDK_LOADER, type SentrySdk } from './crash-report.service';
import { provideCrashReporting } from './crash-reporting-error-handler';
import { BALANCE } from '../../../shared/config/balance.config';
import { BuildVersionService } from '../build-version/build-version.service';
import { SAVE_CLOSED_REPORT } from '../database/save-database-closed';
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
        const reports = withLoader(load, [{ provide: BuildVersionService, useValue: { version } }]);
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
    });

    it('an unstamped build sends no release rather than calling itself dev', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        configure();
        const sentry = fakeSdk();
        const reports = withLoader(() => Promise.resolve(sentry), [
            { provide: BuildVersionService, useValue: { version: signal('dev') } },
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

        reports.captureDegradation('party/connectivity', 'Party connection failed: pairing');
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
                },
                fingerprint: [FOREIGN_SUMMARY_WHERE],
            });
        });
    });
});
