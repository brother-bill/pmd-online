import type { EnvironmentProviders } from '@angular/core';
import {
    ErrorHandler,
    Injectable,
    inject,
    makeEnvironmentProviders,
    provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { CrashReportService } from './crash-report.service';

/**
 * Angular's `ErrorHandler`, forwarding to the tracker. It sees what Angular
 * catches itself (a template or effect that throws) and, through
 * `provideBrowserGlobalErrorListeners`, the window's `error` and
 * `unhandledrejection` events — an uncaught throw from Phaser's loop, or a
 * fire-and-forget promise nobody gave a `.catch`. Before this, a rejected
 * save write was a console line at most.
 *
 * Never throws: an error handler that fails would take the next error with
 * it, and the game keeps running either way.
 */
@Injectable()
export class CrashReportingErrorHandler implements ErrorHandler {
    private readonly crashReports = inject(CrashReportService);

    handleError(error: unknown): void {
        try {
            this.crashReports.captureUnhandled(error);
        } catch (failure) {
            console.error('ERROR', error, failure);
        }
    }
}

/** The global listeners plus the handler they report to. */
export function provideCrashReporting(): EnvironmentProviders {
    return makeEnvironmentProviders([
        provideBrowserGlobalErrorListeners(),
        { provide: ErrorHandler, useClass: CrashReportingErrorHandler },
    ]);
}
