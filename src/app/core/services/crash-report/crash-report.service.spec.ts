import { TestBed } from '@angular/core/testing';
import { environment } from '../../../../environments/environment';
import { signal } from '@angular/core';
import {
    CrashReportService,
    SENTRY_DROPPED_INTEGRATIONS,
    sentryInitOptions,
} from './crash-report.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { BuildVersionService } from '../build-version/build-version.service';

type LoaderWindow = Window & { Sentry?: unknown; sentryOnLoad?: () => void };

/**
 * Where no tracker is configured (dev, e2e) a report must cost nothing but a
 * console line — and where one IS, the SDK is fetched on the first report
 * only, initialised errors-only, with the reports made while it loads handed
 * over.
 */
describe('CrashReportService', () => {
    const original = environment.sentryLoaderUrl;

    afterEach(() => {
        environment.sentryLoaderUrl = original;
        delete (window as LoaderWindow).Sentry;
        delete (window as LoaderWindow).sentryOnLoad;
        document.head.querySelectorAll('script[data-test-sentry]').forEach(s => s.remove());
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    it('buffers bounded allow-listed breadcrumbs without loading and replays once before delayed capture', () => {
        environment.sentryLoaderUrl = 'https://js.sentry-cdn.com/test.min.js';
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const reports = TestBed.inject(CrashReportService);
        const before = document.head.querySelectorAll('script').length;
        for (let i = 1; i <= BALANCE.mpConnectivityBreadcrumbCap + 3; i++) {
            reports.connectivityBreadcrumb({ event: 'attempt-start', attempt: i, roomId: 'SECRET', error: 'private' } as never);
        }
        reports.connectivityBreadcrumb({ event: 'SECRET', attempt: 1 } as never);
        expect(document.head.querySelectorAll('script').length).toBe(before);
        reports.captureDegradation('party/connectivity', 'Party connection failed: pairing');
        const script = [...document.head.querySelectorAll('script')].find(s => s.src === environment.sentryLoaderUrl)!;
        script.setAttribute('data-test-sentry', '');
        let loaded!: () => void;
        const stub = { onLoad: (callback: () => void) => { loaded = callback; }, captureMessage: vi.fn() };
        (window as LoaderWindow).Sentry = stub;
        script.onload?.(new Event('load'));
        expect(stub.captureMessage).not.toHaveBeenCalled();
        const events: string[] = [];
        const sdk = {
            addBreadcrumb: vi.fn((crumb: unknown) => { events.push(JSON.stringify(crumb)); }),
            captureMessage: vi.fn(() => { events.push('capture'); }),
        };
        (window as LoaderWindow).Sentry = sdk;
        loaded();
        loaded();
        expect(sdk.addBreadcrumb).toHaveBeenCalledTimes(BALANCE.mpConnectivityBreadcrumbCap);
        expect(sdk.captureMessage).toHaveBeenCalledTimes(1);
        expect(events.at(-1)).toBe('capture');
        expect(events.join()).not.toContain('SECRET');
        expect(events.join()).not.toContain('private');
        reports.captureDegradation('party/connectivity', 'Party connection failed: password');
        expect(sdk.addBreadcrumb).toHaveBeenCalledTimes(BALANCE.mpConnectivityBreadcrumbCap);
    });

    it('records breadcrumbs with no loader configured without fetching a script', () => {
        environment.sentryLoaderUrl = '';
        const before = document.head.querySelectorAll('script').length;
        TestBed.inject(CrashReportService).connectivityBreadcrumb({ event: 'attempt-start', attempt: 1 });
        expect(document.head.querySelectorAll('script').length).toBe(before);
    });

    it('with no tracker configured, logs the tags and fetches nothing', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const reports = TestBed.inject(CrashReportService);
        const before = document.head.querySelectorAll('script').length;
        reports.captureException(new Error('boom'), { tags: { 'save_db.code': 'DM4' } });
        expect(error).toHaveBeenCalledWith(
            '[crash-report]',
            { 'save_db.code': 'DM4' },
            expect.any(Error),
        );
        expect(document.head.querySelectorAll('script').length).toBe(before);
    });

    it('with a tracker configured, loads it on the first report and hands over what was queued', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        environment.sentryLoaderUrl = 'https://js.sentry-cdn.com/test.min.js';
        const reports = TestBed.inject(CrashReportService);
        const context = { tags: { 'save_db.code': 'DM4', 'save_db.collection': 'pmdTownRecords' } };
        const failure = new Error('boom');
        reports.captureException(failure, context);
        reports.captureMessage('reset', { ...context, level: 'warning' });

        const scripts = [...document.head.querySelectorAll('script')].filter(
            s => s.src === environment.sentryLoaderUrl,
        );
        expect(scripts).toHaveLength(1);
        scripts[0].setAttribute('data-test-sentry', '');

        const sentry = { captureException: vi.fn(), captureMessage: vi.fn() };
        (window as { Sentry?: unknown }).Sentry = sentry;
        scripts[0].onload?.(new Event('load'));
        expect(sentry.captureException).toHaveBeenCalledWith(failure, context);
        expect(sentry.captureMessage).toHaveBeenCalledWith('reset', {
            ...context,
            level: 'warning',
        });

        // Loaded: later reports go straight through, and no second script.
        reports.captureException(failure, context);
        expect(sentry.captureException).toHaveBeenCalledTimes(2);
    });

    it('defines sentryOnLoad before the loader is added, and it inits errors-only under the build', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        environment.sentryLoaderUrl = 'https://js.sentry-cdn.com/test.min.js';
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: BuildVersionService,
                    useValue: { version: signal('2026.09.29+abc1234') },
                },
            ],
        });
        const reports = TestBed.inject(CrashReportService);
        let hookWhenAppended: unknown;
        const append = document.head.appendChild.bind(document.head);
        vi.spyOn(document.head, 'appendChild').mockImplementation(node => {
            hookWhenAppended = (window as LoaderWindow).sentryOnLoad;
            (node as HTMLElement).setAttribute('data-test-sentry', '');
            return append(node);
        });
        reports.captureException(new Error('boom'), { tags: { where: 'test' } });
        expect(hookWhenAppended).toBeTypeOf('function');

        // What the loader does once its bundle has run.
        const init = vi.fn();
        (window as LoaderWindow).Sentry = {
            init,
            captureException: vi.fn(),
            captureMessage: vi.fn(),
        };
        (window as LoaderWindow).sentryOnLoad?.();
        expect(init).toHaveBeenCalledOnce();
        expect(init.mock.calls[0][0]).toMatchObject({
            release: '2026.09.29+abc1234',
            environment: 'production',
        });
    });

    describe('captureFeedback (the issue report, doc 51 §6)', () => {
        const report = {
            message: 'It froze on B4F',
            tags: { build: 'dev', 'party.size': '2' },
            attachments: [
                { filename: 'mp-event-log.json', data: '[]', contentType: 'application/json' },
            ],
        };

        /** The SDK once its bundle has run: a client whose uploads the test answers. */
        function loadedSdk() {
            let afterSend: ((event: { event_id?: string }, response?: { statusCode?: number }) => void) | null =
                null;
            const unsubscribe = vi.fn();
            const sentry = {
                captureException: vi.fn(),
                captureMessage: vi.fn(),
                captureFeedback: vi.fn(() => 'evt-1'),
                getClient: () => ({
                    on: (_hook: string, callback: typeof afterSend) => {
                        afterSend = callback;
                        return unsubscribe;
                    },
                }),
                onLoad: (callback: () => void) => callback(),
            };
            const answer = (eventId: string, response?: { statusCode?: number }) =>
                afterSend?.({ event_id: eventId }, response);
            return { sentry, answer, unsubscribe };
        }

        function loaderScript(): HTMLScriptElement {
            const script = [...document.head.querySelectorAll('script')].find(
                s => s.src === environment.sentryLoaderUrl,
            )!;
            script.setAttribute('data-test-sentry', '');
            return script;
        }

        beforeEach(() => {
            vi.spyOn(console, 'info').mockImplementation(() => undefined);
        });

        it('with no tracker configured, logs the report, fetches nothing and never says sent', async () => {
            const info = vi.mocked(console.info);
            // Even with an SDK on the page (a browser extension's, say): no call.
            const { sentry } = loadedSdk();
            (window as LoaderWindow).Sentry = sentry;
            const reports = TestBed.inject(CrashReportService);
            const before = document.head.querySelectorAll('script').length;
            await expect(reports.captureFeedback(report)).resolves.toBe('unavailable');
            expect(sentry.captureFeedback).not.toHaveBeenCalled();
            expect(document.head.querySelectorAll('script').length).toBe(before);
            expect(info).toHaveBeenCalledWith('[crash-report] feedback', report.tags, report.message, {
                attachments: ['mp-event-log.json'],
            });
        });

        it('sends the message with the attachments, no name and no email, and is sent only on a 2xx', async () => {
            environment.sentryLoaderUrl = 'https://js.sentry-cdn.com/test.min.js';
            const reports = TestBed.inject(CrashReportService);
            const outcome = reports.captureFeedback(report);

            const { sentry, answer, unsubscribe } = loadedSdk();
            (window as LoaderWindow).Sentry = sentry;
            loaderScript().onload?.(new Event('load'));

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

        it('a failed upload (the transport answers without a 2xx) is blocked, not sent', async () => {
            environment.sentryLoaderUrl = 'https://js.sentry-cdn.com/test.min.js';
            const { sentry, answer } = loadedSdk();
            (window as LoaderWindow).Sentry = sentry;
            const outcome = TestBed.inject(CrashReportService).captureFeedback(report);
            answer('evt-1', {});
            await expect(outcome).resolves.toBe('blocked');
        });

        it('an SDK without captureFeedback is unavailable, and nothing is sent in its place', async () => {
            environment.sentryLoaderUrl = 'https://js.sentry-cdn.com/test.min.js';
            const { sentry } = loadedSdk();
            const old = { ...sentry, captureFeedback: undefined };
            (window as LoaderWindow).Sentry = old;
            await expect(TestBed.inject(CrashReportService).captureFeedback(report)).resolves.toBe(
                'unavailable',
            );
            expect(sentry.captureMessage).not.toHaveBeenCalled();
            expect(sentry.captureException).not.toHaveBeenCalled();
        });

        it('a blocked loader script is blocked', async () => {
            environment.sentryLoaderUrl = 'https://js.sentry-cdn.com/test.min.js';
            const outcome = TestBed.inject(CrashReportService).captureFeedback(report);
            loaderScript().onerror?.(new Event('error'));
            await expect(outcome).resolves.toBe('blocked');
        });

        it('a bundle that never runs ends at the bound as blocked, and a late one sends nothing', async () => {
            vi.useFakeTimers();
            try {
                environment.sentryLoaderUrl = 'https://js.sentry-cdn.com/test.min.js';
                const { sentry } = loadedSdk();
                let onLoad: (() => void) | null = null;
                (window as LoaderWindow).Sentry = {
                    ...sentry,
                    onLoad: (callback: () => void) => {
                        onLoad = callback;
                    },
                };
                const outcome = TestBed.inject(CrashReportService).captureFeedback(report);
                vi.advanceTimersByTime(BALANCE.issueReportSendTimeoutMs);
                await expect(outcome).resolves.toBe('blocked');
                (onLoad as (() => void) | null)?.();
                expect(sentry.captureFeedback).not.toHaveBeenCalled();
            } finally {
                vi.useRealTimers();
            }
        });
    });

    describe('sentryInitOptions', () => {
        it('is errors only: every sampled feature is an explicit 0, over the loader defaults of 1 / 0.1 / 1', () => {
            const { integrations, ...options } = sentryInitOptions('2026.09.29+abc1234');
            // The whole object, so a key added later (a profiler, logs, a user)
            // is a decision this spec makes someone take.
            expect(options).toEqual({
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
            expect(sentryInitOptions('dev')).not.toHaveProperty('release');
        });

        it("drops the SDK's own capture paths, so the dedupe and session cap are the only gate", () => {
            const defaults = [
                'InboundFilters',
                'GlobalHandlers',
                'BrowserApiErrors',
                'Breadcrumbs',
                'Dedupe',
            ].map(name => ({ name }));
            expect(SENTRY_DROPPED_INTEGRATIONS).toEqual(['GlobalHandlers', 'BrowserApiErrors']);
            expect(
                sentryInitOptions('dev')
                    .integrations(defaults)
                    .map(i => i.name),
            ).toEqual(['InboundFilters', 'Breadcrumbs', 'Dedupe']);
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
    });
});
