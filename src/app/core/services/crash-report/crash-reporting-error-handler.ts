import type { EnvironmentProviders } from '@angular/core';
import { makeEnvironmentProviders } from '@angular/core';
import {
    CrashReportService as SharedCrashReportService,
    provideCrashReporting as provideSharedCrashReporting,
} from '@singularity/ngx-utils';
import { CrashReportService, pmdCrashReportingOptions } from './crash-report.service';

// The handler is ngx-utils' (shared with tt-budget and client-time): it sees
// what Angular catches itself and, through the window's global listeners, an
// uncaught throw from Phaser's loop or a fire-and-forget promise nobody gave
// a `.catch`, and reports each through `captureUnhandled`.
export { CrashReportingErrorHandler } from '@singularity/ngx-utils';

/**
 * The global listeners, the handler they report to, the game's options
 * (`pmdCrashReportingOptions`), and the game's `CrashReportService` in place
 * of the shared one, so everything reports through one instance: one dedupe,
 * one session bound, one SDK.
 */
export function provideCrashReporting(): EnvironmentProviders {
    return makeEnvironmentProviders([
        provideSharedCrashReporting(pmdCrashReportingOptions),
        { provide: SharedCrashReportService, useExisting: CrashReportService },
    ]);
}
