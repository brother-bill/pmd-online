import { TestBed } from '@angular/core/testing';
import { environment } from '../../../../environments/environment';
import { CrashReportService } from './crash-report.service';

/**
 * No tracker is configured in any environment today, so a report must cost
 * nothing but a console line — and once one IS configured, the SDK is fetched
 * on the first report only, with the reports made while it loads handed over.
 */
describe('CrashReportService', () => {
    const original = environment.sentryLoaderUrl;

    afterEach(() => {
        environment.sentryLoaderUrl = original;
        delete (window as { Sentry?: unknown }).Sentry;
        document.head.querySelectorAll('script[data-test-sentry]').forEach(s => s.remove());
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    it('with no tracker configured, logs the tags and fetches nothing', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const reports = TestBed.inject(CrashReportService);
        const before = document.head.querySelectorAll('script').length;
        reports.captureException(new Error('boom'), { tags: { 'save_db.code': 'DM4' } });
        expect(error).toHaveBeenCalledWith('[crash-report]', { 'save_db.code': 'DM4' }, expect.any(Error));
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
        expect(sentry.captureMessage).toHaveBeenCalledWith('reset', { ...context, level: 'warning' });

        // Loaded: later reports go straight through, and no second script.
        reports.captureException(failure, context);
        expect(sentry.captureException).toHaveBeenCalledTimes(2);
    });
});
