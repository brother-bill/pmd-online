/**
 * The community build's `sentry-sdk.ts` (angular.json's `community` and
 * `community-e2e` configurations replace ngx-utils'
 * `libs/kit/ngx-utils/src/lib/crash-report/sentry-sdk.ts` with this file): the
 * same six names, none of `@sentry/browser`, so no crash-reporting code is
 * bundled at all. Nothing calls it either: `sentryDsn` is empty in that
 * build, and `CrashReportService` loads the SDK only to send a report, which
 * it never does without a DSN. Crash reports stay in the console.
 *
 * `environment.spec.ts` pins the replacement, and `community-build.spec.ts`
 * (e2e) that the page never reaches Sentry.
 */
const NOT_BUNDLED = 'crash reporting is not part of the community build';

export function init(): never {
    throw new Error(NOT_BUNDLED);
}

export function addBreadcrumb(): void {
    // Nothing to record into.
}

export function captureException(): string {
    return '';
}

export function captureMessage(): string {
    return '';
}

export function captureFeedback(): string {
    return '';
}

export function getClient(): undefined {
    return undefined;
}
