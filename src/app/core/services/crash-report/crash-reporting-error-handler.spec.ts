import { ErrorHandler } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CrashReportService } from './crash-report.service';
import { CrashReportingErrorHandler, provideCrashReporting } from './crash-reporting-error-handler';
import { CutsceneCancelledError } from '../../../shared/lib/cutscene-stage/cutscene-run';

/**
 * What reaches the window unhandled goes to the tracker: Angular's
 * `provideBrowserGlobalErrorListeners` hands `unhandledrejection` and `error`
 * to the `ErrorHandler`, and ours forwards to `CrashReportService`.
 *
 * The events are synthetic on purpose: a real rejected promise left
 * uncaught here would be an unhandled rejection in the spec process, which
 * vitest fails the run on — the listener under test is the window's, not
 * Node's.
 */
describe('provideCrashReporting', () => {
    function setUp() {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        // TestBed's default rethrows whatever reaches the ErrorHandler out of
        // the listener, which is the production behaviour this spec is FOR.
        TestBed.configureTestingModule({
            providers: [provideCrashReporting()],
            rethrowApplicationErrors: false,
        });
        const reports = TestBed.inject(CrashReportService);
        const capture = vi.spyOn(reports, 'captureException');
        return { reports, capture };
    }

    function rejection(reason: unknown): Event {
        return Object.assign(new Event('unhandledrejection', { cancelable: true }), { reason });
    }

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    it('installs the reporting ErrorHandler', () => {
        setUp();
        expect(TestBed.inject(ErrorHandler)).toBeInstanceOf(CrashReportingErrorHandler);
    });

    it('reports an unhandled rejection once, however often it repeats', () => {
        const { capture } = setUp();
        const failure = new Error('saveRunState refused');
        const first = rejection(failure);
        window.dispatchEvent(first);
        window.dispatchEvent(rejection(new Error('saveRunState refused')));

        expect(capture).toHaveBeenCalledOnce();
        expect(capture).toHaveBeenCalledWith(failure, { tags: { where: 'unhandled' } });
        // Handled now: the browser's own "Uncaught (in promise)" is replaced
        // by the report's console line.
        expect(first.defaultPrevented).toBe(true);
    });

    it('a cutscene its scene cancelled, left unawaited, is silent: no report, no console line, no "Uncaught (in promise)"', () => {
        const { capture } = setUp();
        const error = vi.mocked(console.error);
        const event = rejection(new CutsceneCancelledError());
        window.dispatchEvent(event);
        expect(capture).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(true);
    });

    it('reports an uncaught throw (a Phaser frame, say)', () => {
        const { capture } = setUp();
        const failure = new TypeError('Cannot read properties of undefined');
        window.dispatchEvent(new ErrorEvent('error', { error: failure, cancelable: true }));
        expect(capture).toHaveBeenCalledWith(failure, { tags: { where: 'unhandled' } });
    });

    it('never throws out of the handler, even when reporting fails', () => {
        const { reports } = setUp();
        vi.spyOn(reports, 'captureUnhandled').mockImplementation(() => {
            throw new Error('tracker broke');
        });
        expect(() => TestBed.inject(ErrorHandler).handleError(new Error('x'))).not.toThrow();
    });

    it('stops listening when the app is destroyed', () => {
        const { capture } = setUp();
        TestBed.resetTestingModule();
        window.dispatchEvent(rejection(new Error('after teardown')));
        expect(capture).not.toHaveBeenCalled();
    });
});
