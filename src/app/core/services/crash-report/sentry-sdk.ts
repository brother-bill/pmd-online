/**
 * The lazy chunk `CrashReportService` loads on the first report: the slice of
 * `@sentry/browser` it uses, and nothing else.
 *
 * A named re-export rather than `import('@sentry/browser')` because a dynamic
 * import keeps the WHOLE namespace it is given — replay, the feedback widget,
 * tracing — while a static re-export of six names lets the bundler drop the
 * rest (`sideEffects: false`). Only `crash-report.service.ts` may import this
 * file, and only through `import()`: a static import would put the SDK in the
 * initial bundle.
 *
 * The chunk is served from the game's own origin under a hashed name, which is
 * the point of bundling it (2026-10-06): the Loader Script it replaces came
 * from js.sentry-cdn.com, which every common ad-block list blocks.
 */
export {
    addBreadcrumb,
    captureException,
    captureFeedback,
    captureMessage,
    getClient,
    init,
} from '@sentry/browser';
