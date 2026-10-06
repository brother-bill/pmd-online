import { TestBed } from '@angular/core/testing';
import { environment } from '../../../../environments/environment';
import { signal } from '@angular/core';
import {
    CrashReportService,
    SENTRY_DROPPED_INTEGRATIONS,
    SENTRY_SDK_LOADER,
    sentryInitOptions,
    type SentrySdk,
} from './crash-report.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { BuildVersionService } from '../build-version/build-version.service';

const DSN = 'https://0123456789abcdef0123456789abcdef@o1.ingest.us.sentry.io/2';
const TUNNEL = '/api/pmd/issues';

/** A loader the test settles by hand: what the lazy chunk's `import()` would do. */
function deferredLoader() {
    let resolve!: (sdk: SentrySdk) => void;
    let reject!: (error: unknown) => void;
    const load = vi.fn(
        () =>
            new Promise<SentrySdk>((res, rej) => {
                resolve = res;
                reject = rej;
            }),
    );
    return { load, resolve: (sdk: SentrySdk) => resolve(sdk), reject: (error: unknown) => reject(error) };
}

/** The SDK once its chunk has run: a client whose uploads the test answers. */
function fakeSdk() {
    let afterSend: ((event: { event_id?: string }, response?: { statusCode?: number }) => void) | null = null;
    const unsubscribe = vi.fn();
    const sentry = {
        init: vi.fn(),
        addBreadcrumb: vi.fn(),
        captureException: vi.fn(),
        captureMessage: vi.fn(),
        captureFeedback: vi.fn(() => 'evt-1'),
        getClient: () => ({
            on: (_hook: string, callback: typeof afterSend) => {
                afterSend = callback;
                return unsubscribe;
            },
        }),
    };
    const answer = (eventId: string, response?: { statusCode?: number }) =>
        afterSend?.({ event_id: eventId }, response);
    return { sentry, answer, unsubscribe };
}

/** Settles every promise callback queued so far (the loader's `then`s). */
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/**
 * Where no tracker is configured (dev, e2e) a report must cost nothing but a
 * console line — and where one IS, the bundled SDK chunk is fetched on the
 * first report only, initialised errors-only with the same-origin tunnel, with
 * the reports made while it loads handed over.
 */
describe('CrashReportService', () => {
    const original = { dsn: environment.sentryDsn, tunnel: environment.sentryTunnel };

    function withLoader(load: () => Promise<SentrySdk>): CrashReportService {
        TestBed.configureTestingModule({ providers: [{ provide: SENTRY_SDK_LOADER, useValue: load }] });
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

    describe('the SDK chunk', () => {
        it('is the bundled @sentry/browser from the lazy chunk, with every method used here, and adds no script', async () => {
            // The real loader, not a stub: `import('./sentry-sdk')`. A CDN
            // script tag (what the Loader Script was) would show up in head.
            const scripts = document.querySelectorAll('script').length;
            const sdk = await TestBed.inject(SENTRY_SDK_LOADER)();
            for (const method of [
                'init',
                'addBreadcrumb',
                'captureException',
                'captureMessage',
                'captureFeedback',
                'getClient',
            ] as const) {
                expect(sdk[method], method).toBeTypeOf('function');
            }
            expect(document.querySelectorAll('script').length).toBe(scripts);
        });

        it('with no tracker configured, logs the tags and fetches nothing', () => {
            const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const { load } = deferredLoader();
            const reports = withLoader(load);
            reports.captureException(new Error('boom'), { tags: { 'save_db.code': 'DM4' } });
            reports.captureDegradation('sprite-fallback', 'sprite fallback: no-manager');
            reports.connectivityBreadcrumb({ event: 'attempt-start', attempt: 1 });
            expect(error).toHaveBeenCalledWith('[crash-report]', { 'save_db.code': 'DM4' }, expect.any(Error));
            expect(load).not.toHaveBeenCalled();
        });

        it('is fetched once, on the first report, inited before any capture, and hands over what was queued in order', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            configure();
            const { load, resolve } = deferredLoader();
            const reports = withLoader(load);
            const context = { tags: { 'save_db.code': 'DM4', 'save_db.collection': 'pmdTownRecords' } };
            const failure = new Error('boom');
            reports.captureException(failure, context);
            reports.captureMessage('reset', { ...context, level: 'warning' });
            expect(load).toHaveBeenCalledOnce();

            const { sentry } = fakeSdk();
            const order: string[] = [];
            sentry.init.mockImplementation(() => order.push('init'));
            sentry.captureException.mockImplementation(() => order.push('exception'));
            sentry.captureMessage.mockImplementation(() => order.push('message'));
            resolve(sentry);
            await flush();
            expect(order).toEqual(['init', 'exception', 'message']);
            expect(sentry.captureException).toHaveBeenCalledWith(failure, context);
            expect(sentry.captureMessage).toHaveBeenCalledWith('reset', { ...context, level: 'warning' });

            // Loaded: later reports go straight through (synchronously), and
            // nothing is fetched or inited again.
            reports.captureException(failure, context);
            expect(sentry.captureException).toHaveBeenCalledTimes(2);
            expect(load).toHaveBeenCalledOnce();
            expect(sentry.init).toHaveBeenCalledOnce();
        });

        it('inits with the DSN, the same-origin tunnel and errors-only options, under the build read at load', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            configure();
            const version = signal('dev');
            TestBed.configureTestingModule({ providers: [{ provide: BuildVersionService, useValue: { version } }] });
            const { load, resolve } = deferredLoader();
            const reports = withLoader(load);
            reports.captureException(new Error('boom'), { tags: { where: 'test' } });
            // version.json lands while the chunk is on its way.
            version.set('2026.10.06+abc1234');
            const { sentry } = fakeSdk();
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
        });

        it('a chunk that cannot be fetched drops what it held, and the next report fetches again', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            configure();
            const first = deferredLoader();
            const second = deferredLoader();
            const reports = withLoader(() => (first.load.mock.calls.length ? second.load() : first.load()));
            reports.captureException(new Error('offline'), { tags: { where: 'a' } });
            first.reject(new TypeError('Failed to fetch dynamically imported module'));
            await flush();
            expect(warn).toHaveBeenCalledWith('[crash-report] the error tracker could not be loaded', expect.any(TypeError));

            reports.captureException(new Error('online again'), { tags: { where: 'b' } });
            expect(second.load).toHaveBeenCalledOnce();
            const { sentry } = fakeSdk();
            second.resolve(sentry);
            await flush();
            expect(sentry.captureException).toHaveBeenCalledOnce();
            expect(sentry.captureException.mock.calls[0][0]).toMatchObject({ message: 'online again' });
        });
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
        expect(load).not.toHaveBeenCalled();

        reports.captureDegradation('party/connectivity', 'Party connection failed: pairing');
        const { sentry } = fakeSdk();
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

    describe('captureFeedback (the issue report, doc 51 §6)', () => {
        const report = {
            message: 'It froze on B4F',
            tags: { build: 'dev', 'party.size': '2' },
            attachments: [{ filename: 'mp-event-log.json', data: '[]', contentType: 'application/json' }],
        };

        beforeEach(() => {
            vi.spyOn(console, 'info').mockImplementation(() => undefined);
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        });

        it('with no tracker configured, logs the report, fetches nothing and is unavailable, never sent', async () => {
            const info = vi.mocked(console.info);
            const { load } = deferredLoader();
            await expect(withLoader(load).captureFeedback(report)).resolves.toBe('unavailable');
            expect(load).not.toHaveBeenCalled();
            expect(info).toHaveBeenCalledWith('[crash-report] feedback', report.tags, report.message, {
                attachments: ['mp-event-log.json'],
            });
        });

        it('sends the message with the attachments, no name and no email, and is sent only on a 2xx for its own event', async () => {
            configure();
            const { load, resolve } = deferredLoader();
            const outcome = withLoader(load).captureFeedback(report);
            const { sentry, answer, unsubscribe } = fakeSdk();
            resolve(sentry);
            await flush();

            expect(sentry.captureFeedback).toHaveBeenCalledOnce();
            expect(sentry.captureFeedback).toHaveBeenCalledWith(
                { message: report.message, tags: report.tags },
                { attachments: report.attachments },
            );
            const [feedback] = sentry.captureFeedback.mock.calls[0] as unknown as [object];
            expect(feedback).not.toHaveProperty('name');
            expect(feedback).not.toHaveProperty('email');

            // Somebody else's upload is not ours.
            answer('evt-other', { statusCode: 200 });
            answer('evt-1', { statusCode: 200 });
            await expect(outcome).resolves.toBe('sent');
            expect(unsubscribe).toHaveBeenCalled();
        });

        // What the tunnel can answer. Its 2xx is Sentry's own, passed back; a
        // refusal (too big, rate limited, Sentry down) or a network failure
        // (`{}`, also what the SDK's own rate limiter answers after a 429)
        // was not delivered, and the dialog must not say it was.
        it.each([
            [{ statusCode: 200 }, 'sent'],
            [{ statusCode: 202 }, 'sent'],
            [{ statusCode: 400 }, 'blocked'],
            [{ statusCode: 403 }, 'blocked'],
            [{ statusCode: 413 }, 'blocked'],
            [{ statusCode: 429 }, 'blocked'],
            [{ statusCode: 502 }, 'blocked'],
            [{}, 'blocked'],
            [undefined, 'blocked'],
        ] as const)('an upload answered %j is %s', async (response, expected) => {
            configure();
            const { sentry, answer } = fakeSdk();
            const reports = withLoader(() => Promise.resolve(sentry));
            const outcome = reports.captureFeedback(report);
            await flush();
            answer('evt-1', response);
            await expect(outcome).resolves.toBe(expected);
        });

        it('an SDK without captureFeedback is unavailable, and nothing is sent in its place', async () => {
            configure();
            const { sentry } = fakeSdk();
            const old = { ...sentry, captureFeedback: undefined };
            await expect(withLoader(() => Promise.resolve(old)).captureFeedback(report)).resolves.toBe('unavailable');
            expect(sentry.captureMessage).not.toHaveBeenCalled();
            expect(sentry.captureException).not.toHaveBeenCalled();
        });

        it('a chunk that cannot be fetched is blocked', async () => {
            configure();
            const { load, reject } = deferredLoader();
            const outcome = withLoader(load).captureFeedback(report);
            reject(new TypeError('Failed to fetch dynamically imported module'));
            await expect(outcome).resolves.toBe('blocked');
        });

        it('a chunk that never arrives ends at the bound as blocked, and a late one sends nothing', async () => {
            vi.useFakeTimers();
            try {
                configure();
                const { load, resolve } = deferredLoader();
                const outcome = withLoader(load).captureFeedback(report);
                vi.advanceTimersByTime(BALANCE.issueReportSendTimeoutMs);
                await expect(outcome).resolves.toBe('blocked');
                const { sentry } = fakeSdk();
                resolve(sentry);
                await vi.runAllTimersAsync();
                expect(sentry.captureFeedback).not.toHaveBeenCalled();
            } finally {
                vi.useRealTimers();
            }
        });

        it('an upload that is never answered ends at the bound as blocked', async () => {
            vi.useFakeTimers();
            try {
                configure();
                const { sentry } = fakeSdk();
                const outcome = withLoader(() => Promise.resolve(sentry)).captureFeedback(report);
                await vi.advanceTimersByTimeAsync(BALANCE.issueReportSendTimeoutMs);
                await expect(outcome).resolves.toBe('blocked');
                expect(sentry.captureFeedback).toHaveBeenCalledOnce();
            } finally {
                vi.useRealTimers();
            }
        });
    });

    describe('sentryInitOptions', () => {
        const endpoint = { dsn: DSN, tunnel: TUNNEL };

        it('is errors only, through the tunnel: every sampled feature is an explicit 0', () => {
            const { integrations, ...options } = sentryInitOptions('2026.09.29+abc1234', endpoint);
            // The whole object, so a key added later (a profiler, logs, a user)
            // is a decision this spec makes someone take.
            expect(options).toEqual({
                dsn: DSN,
                tunnel: TUNNEL,
                release: '2026.09.29+abc1234',
                environment: 'production',
                tracesSampleRate: 0,
                replaysSessionSampleRate: 0,
                replaysOnErrorSampleRate: 0,
                sendDefaultPii: false,
            });
            expect(integrations).toBeTypeOf('function');
        });

        it('sends no release for an unstamped build rather than calling it dev', () => {
            expect(sentryInitOptions('dev', endpoint)).not.toHaveProperty('release');
        });

        it('sends no tunnel key when none is configured (straight to Sentry)', () => {
            expect(sentryInitOptions('dev', { dsn: DSN, tunnel: '' })).not.toHaveProperty('tunnel');
        });

        it("drops the SDK's own capture paths, so the dedupe and session cap are the only gate", () => {
            const defaults = ['InboundFilters', 'GlobalHandlers', 'BrowserApiErrors', 'Breadcrumbs', 'Dedupe'].map(
                name => ({ name }),
            );
            expect(SENTRY_DROPPED_INTEGRATIONS).toEqual(['GlobalHandlers', 'BrowserApiErrors', 'Breadcrumbs']);
            expect(
                sentryInitOptions('dev', endpoint)
                    .integrations(defaults)
                    .map(i => i.name),
            ).toEqual(['InboundFilters', 'Dedupe']);
        });
    });

    describe('the deduplicated paths', () => {
        it('sends a rejected write once, tagged with where it came from, and never rethrows', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const reports = TestBed.inject(CrashReportService);
            const capture = vi.spyOn(reports, 'captureException');
            const failure = new Error('write refused');

            // The handler swallows: both chains settle as resolved.
            await Promise.reject(failure).catch(reports.reportRejection('dungeon/quicksave'));
            await Promise.reject(new Error('write refused')).catch(
                reports.reportRejection('dungeon/quicksave'),
            );

            expect(capture).toHaveBeenCalledOnce();
            expect(capture).toHaveBeenCalledWith(failure, {
                tags: { where: 'dungeon/quicksave' },
                fingerprint: ['rejection', 'dungeon/quicksave'],
            });
        });

        it('treats the same message from a different write, or a different message, as new', () => {
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const reports = TestBed.inject(CrashReportService);
            const capture = vi.spyOn(reports, 'captureException');
            reports.reportRejection('dungeon/quicksave')(new Error('refused'));
            reports.reportRejection('dungeon/persist-leader')(new Error('refused'));
            reports.captureUnhandled(new Error('refused'));
            reports.captureUnhandled(new TypeError('refused'));
            reports.captureUnhandled('a thrown string');
            reports.captureUnhandled(Object.create(null));
            expect(capture).toHaveBeenCalledTimes(6);
        });

        it('stops sending after the session bound, and still logs what it holds back', () => {
            const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
            const reports = TestBed.inject(CrashReportService);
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

        it('sends a degradation once, as a warning, with its tags — never as an exception', () => {
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            const reports = TestBed.inject(CrashReportService);
            const exception = vi.spyOn(reports, 'captureException');
            const message = vi.spyOn(reports, 'captureMessage');
            const tags = { species: '0383', variant: 'Shiny', reason: 'no-manager' };

            reports.captureDegradation('sprite-fallback', 'sprite fallback: no-manager', tags);
            reports.captureDegradation('sprite-fallback', 'sprite fallback: no-manager', tags);

            expect(exception).not.toHaveBeenCalled();
            expect(message).toHaveBeenCalledOnce();
            expect(message).toHaveBeenCalledWith('sprite fallback: no-manager', {
                tags: { ...tags, where: 'sprite-fallback' },
                fingerprint: ['sprite-fallback', 'sprite fallback: no-manager'],
                level: 'warning',
            });
        });

        it('sends an outcome at info level under the same dedupe', () => {
            const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            const reports = TestBed.inject(CrashReportService);
            const message = vi.spyOn(reports, 'captureMessage');

            reports.captureDegradation('party/connectivity', 'Party connection paired', { ttfp: '<1s' }, 'info');
            reports.captureDegradation('party/connectivity', 'Party connection paired', { ttfp: '>30s' }, 'info');

            expect(message).toHaveBeenCalledOnce();
            expect(message).toHaveBeenCalledWith('Party connection paired', {
                tags: { ttfp: '<1s', where: 'party/connectivity' },
                fingerprint: ['party/connectivity', 'Party connection paired'],
                level: 'info',
            });
            expect(info).toHaveBeenCalledWith('[crash-report]', 'Party connection paired', expect.anything());
        });
    });
});
