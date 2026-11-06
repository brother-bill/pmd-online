import { Injectable, InjectionToken, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { BALANCE } from '../../../shared/config/balance.config';
import { BuildVersionService, DEV_BUILD_VERSION } from '../build-version/build-version.service';
import { SAVE_CLOSED_REPORT, SaveDatabaseClosedService, isDatabaseClosedError, type SaveClosedVia } from '../database/save-database-closed';

export interface ConnectivityBreadcrumb {
    event: 'attempt-start' | 'attempt-end' | 'socket-change' | 'pairing-failed' | 'peer-connected';
    attempt: number;
}

interface ConnectivitySentryBreadcrumb {
    category: 'connectivity';
    message: ConnectivityBreadcrumb['event'];
    timestamp: number;
    data: { attempt: number };
}

/** What a report is filed under: searchable tags plus free-form context. */
export interface CrashReportContext {
    /** Short, searchable facts (`save_db.code: DM4`). Values are strings. */
    tags: Record<string, string>;
    /** Anything else worth having next to it, not searched on. */
    extra?: Record<string, unknown>;
    /** Groups reports that are the same failure, whatever their message says. */
    fingerprint?: string[];
    level?: 'error' | 'warning' | 'info';
}

/** A file a feedback report carries (the SDK's `Attachment`, as far as it is used). */
export interface FeedbackAttachment {
    filename: string;
    data: string;
    contentType: string;
}

/** A player's report, as `captureFeedback` takes it. No name, no email: ever. */
export interface FeedbackReport {
    message: string;
    tags: Record<string, string>;
    attachments: FeedbackAttachment[];
}

/**
 * How a feedback send ended, as far as this device can know it:
 *  - `sent`: the upload was answered with a 2xx (through the tunnel, that is
 *    Sentry's own answer, passed back);
 *  - `blocked`: the SDK chunk never loaded (offline, or a deploy removed it),
 *    or the upload failed or was refused (a 413, a 429, a 5xx), or no answer
 *    came within `BALANCE.issueReportSendTimeoutMs`;
 *  - `unavailable`: this build has no tracker (dev, e2e), or the SDK it
 *    loaded cannot send feedback.
 * Only `sent` may be told to the player as sent.
 */
export type FeedbackOutcome = 'sent' | 'blocked' | 'unavailable';

/** The transport's answer to an upload: a status code on success, `{}` on a network failure. */
interface SentrySendResponse {
    statusCode?: number;
}

/** The SDK client's hook bus, for `afterSendEvent` (SDK ≥ 8). Returns its unsubscribe. */
interface SentryClientLike {
    on?(
        hook: 'afterSendEvent',
        callback: (event: { event_id?: string }, response: SentrySendResponse | undefined) => void,
    ): (() => void) | void;
}

/**
 * The slice of `@sentry/browser` used here — what `sentry-sdk.ts` re-exports.
 * `captureFeedback` and `getClient` are read as optional and checked at send
 * time, so an SDK that cannot report a send's outcome reads `unavailable`
 * rather than a guess.
 */
export interface SentrySdk {
    init(options: SentryInitOptions): unknown;
    addBreadcrumb?(breadcrumb: ConnectivitySentryBreadcrumb): void;
    captureException(error: unknown, context?: object): unknown;
    captureMessage(message: string, context?: object): unknown;
    captureFeedback?(
        feedback: { message: string; tags?: Record<string, string> },
        hint?: { attachments?: FeedbackAttachment[] },
    ): string;
    getClient?(): SentryClientLike | undefined;
}

/**
 * Fetches the SDK: the lazy `sentry-sdk.ts` chunk, from the game's own origin.
 * A token so a spec can hand over a fake SDK, or one that never arrives.
 */
export const SENTRY_SDK_LOADER = new InjectionToken<() => Promise<SentrySdk>>('SENTRY_SDK_LOADER', {
    providedIn: 'root',
    factory: () => () => import('./sentry-sdk'),
});

/** The integration shape the SDK hands `integrations`; only the name is read. */
interface SentryIntegration {
    name: string;
}

/** Where reports go: the project's public DSN, and the same-origin path that forwards them. */
export interface SentryEndpoint {
    dsn: string;
    /** Empty = straight to Sentry's ingest host, which ad blockers block. */
    tunnel: string;
}

/** The `Sentry.init` options pmd-online sends — errors, nothing else. */
export interface SentryInitOptions {
    dsn: string;
    tunnel?: string;
    release?: string;
    environment: 'production';
    tracesSampleRate: 0;
    replaysSessionSampleRate: 0;
    replaysOnErrorSampleRate: 0;
    sendDefaultPii: false;
    integrations: <T extends SentryIntegration>(defaults: T[]) => T[];
}

/**
 * The SDK's own capture paths, dropped so that `CrashReportService` is the
 * ONLY way a report reaches Sentry. `GlobalHandlers` listens on the window's
 * `error` / `unhandledrejection`, which `provideBrowserGlobalErrorListeners`
 * already forwards to `captureUnhandled`; `BrowserApiErrors` wraps
 * `setTimeout` / `requestAnimationFrame` / listener callbacks — Phaser's loop —
 * and reports what they throw before it rethrows to the window. Either one
 * would send every failure twice, and neither honours the dedupe or
 * `BALANCE.crashReportMaxDistinctPerSession`.
 */
export const SENTRY_DROPPED_INTEGRATIONS: readonly string[] = [
    'GlobalHandlers',
    'BrowserApiErrors',
    // Automatic console/network/DOM breadcrumbs can carry names and URLs.
    'Breadcrumbs',
];

/**
 * The options `Sentry.init` is called with: errors only, so the project fits
 * Sentry's free tier next to tahatime-prod.
 *
 * `tunnel` is what gets a report past an ad blocker: the SDK posts each
 * envelope to that same-origin path instead of `*.ingest.sentry.io`, and the
 * server behind it forwards it to the one project the DSN names. An empty
 * tunnel sends no key, which means straight to Sentry.
 *
 * Every rate is an explicit 0. The bundled SDK adds tracing and replay only
 * when their integrations are imported, and `sentry-sdk.ts` imports neither;
 * the zeros are kept anyway so that turning either on is an edit to this
 * function, which its spec pins whole. (They were load-bearing under the
 * Loader Script this replaced: it merged `init`'s options over its own
 * defaults of 1 / 0.1 / 1.) No profiling or logs.
 *
 * `release` is `version.json`'s stamp, so issues group per build; a build with
 * no stamp (or one read before the boot's fetch landed) sends none rather than
 * calling itself `dev`.
 */
export function sentryInitOptions(version: string, endpoint: SentryEndpoint): SentryInitOptions {
    return {
        dsn: endpoint.dsn,
        ...(endpoint.tunnel ? { tunnel: endpoint.tunnel } : {}),
        ...(version !== DEV_BUILD_VERSION ? { release: version } : {}),
        environment: 'production',
        tracesSampleRate: 0,
        replaysSessionSampleRate: 0,
        replaysOnErrorSampleRate: 0,
        sendDefaultPii: false,
        integrations: defaults =>
            defaults.filter(integration => !SENTRY_DROPPED_INTEGRATIONS.includes(integration.name)),
    };
}

/**
 * Sends a failure the player cannot see to the error tracker — or, in a build
 * with none configured (dev, e2e), to the console with the same tags.
 *
 * The SDK is `@sentry/browser`, bundled as a lazy chunk (`sentry-sdk.ts`) and
 * fetched from the game's own origin on the first report, so nothing is
 * fetched on a boot that reports nothing. Reports made while it loads are
 * handed over, in order, once it has. It is initialised with
 * `sentryInitOptions` — errors only — and uploads through
 * `environment.sentryTunnel`, a same-origin path, rather than to Sentry's
 * ingest host. Both third-party hosts the old Loader Script needed
 * (js.sentry-cdn.com and *.ingest.sentry.io) are on every common block list,
 * so until 2026-10-06 a player with an ad blocker could send neither a crash
 * nor an issue report.
 *
 * `environment.sentryDsn` is the `pmd-online` project's public DSN (public by
 * design, like `googleClientId`). Only the production build sets it; empty
 * means console only, and dev and e2e must stay empty so a developer's broken
 * local save never pages anybody (`environment.spec.ts`). Reports carry the
 * caller's tags (`where`), never a user.
 *
 * Every report is ALSO logged, so a support session with devtools open sees
 * the same tags the tracker would have.
 *
 * The player's own issue report (doc 51 §6) goes the same way, as Sentry
 * User Feedback on the same project (`captureFeedback`): its own quota
 * category, and it shares a release with the errors around it.
 */
@Injectable({ providedIn: 'root' })
export class CrashReportService {
    private readonly build = inject(BuildVersionService);
    private readonly loadSdk = inject(SENTRY_SDK_LOADER);
    private readonly closedSave = inject(SaveDatabaseClosedService);
    /** The SDK on its way, or arrived. Null before the first report, and after a failed load. */
    private sdk: Promise<SentrySdk> | null = null;
    /** The SDK once loaded and initialised, so a report then goes out synchronously. */
    private loaded: SentrySdk | null = null;
    private readonly breadcrumbs: ConnectivitySentryBreadcrumb[] = [];

    /** Allow-listed facts only. Recording never fetches the lazy SDK. */
    connectivityBreadcrumb(value: ConnectivityBreadcrumb): void {
        if (!['attempt-start', 'attempt-end', 'socket-change', 'pairing-failed', 'peer-connected'].includes(value.event)
            || !Number.isSafeInteger(value.attempt) || value.attempt < 1) return;
        this.breadcrumbs.push({ category: 'connectivity', message: value.event,
            timestamp: Date.now() / 1000, data: { attempt: value.attempt } });
        if (this.breadcrumbs.length > BALANCE.mpConnectivityBreadcrumbCap) this.breadcrumbs.shift();
        if (this.loaded) this.replayBreadcrumbs(this.loaded);
    }

    private replayBreadcrumbs(sentry: SentrySdk): void {
        if (!sentry.addBreadcrumb) return;
        for (const crumb of this.breadcrumbs.splice(0)) sentry.addBreadcrumb(crumb);
    }

    /** `where|message` of every failure already sent by the deduplicated paths. */
    private readonly sent = new Set<string>();

    captureException(error: unknown, context: CrashReportContext): void {
        console.error('[crash-report]', context.tags, error);
        this.withSentry(sentry => sentry.captureException(error, context));
    }

    captureMessage(message: string, context: CrashReportContext): void {
        const log = context.level === 'warning' ? console.warn : context.level === 'info' ? console.info : console.error;
        log('[crash-report]', message, context.tags);
        this.withSentry(sentry => sentry.captureMessage(message, context));
    }

    /**
     * A player's issue report (doc 51 §6), as Sentry User Feedback on the same
     * project: the message, searchable tags and the attachments, with no name
     * and no email. Not deduplicated or capped like the error paths — the
     * player pressed Send.
     *
     * Resolves how it ended (`FeedbackOutcome`). `sent` means the upload was
     * answered with a 2xx, read off the client's `afterSendEvent` for this
     * event's id; handing the event to the SDK is not enough to say so. With
     * no tracker configured the report is logged to the console instead and
     * nothing is fetched.
     */
    captureFeedback(report: FeedbackReport): Promise<FeedbackOutcome> {
        console.info('[crash-report] feedback', report.tags, report.message, {
            attachments: report.attachments.map(file => file.filename),
        });
        if (!environment.sentryDsn) return Promise.resolve('unavailable');
        return new Promise(resolve => {
            let unsubscribe: (() => void) | void = undefined;
            let settled = false;
            let timer: ReturnType<typeof setTimeout> | undefined = undefined;
            const finish = (outcome: FeedbackOutcome) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                unsubscribe?.();
                resolve(outcome);
            };
            timer = setTimeout(() => finish('blocked'), BALANCE.issueReportSendTimeoutMs);
            const sendFeedback = (sentry: SentrySdk) => {
                // Given up on already: an SDK that turns up after the player
                // was told "not sent" must not send it after all.
                if (settled) return;
                const client = sentry.getClient?.();
                if (typeof sentry.captureFeedback !== 'function' || typeof client?.on !== 'function') {
                    finish('unavailable');
                    return;
                }
                const ours: { eventId?: string } = {};
                // Subscribed before the capture; the upload answers
                // asynchronously, so the id is known by the time it does.
                // A send the SDK's own rate limiter holds back (after a 429)
                // is answered `{}` without a request, and reads blocked.
                unsubscribe = client.on('afterSendEvent', (event, response) => {
                    if (ours.eventId === undefined || event?.event_id !== ours.eventId) return;
                    const status = response?.statusCode;
                    finish(status !== undefined && status >= 200 && status < 300 ? 'sent' : 'blocked');
                });
                ours.eventId = sentry.captureFeedback(
                    { message: report.message, tags: report.tags },
                    { attachments: report.attachments },
                );
            };
            this.withSentry(sendFeedback, () => finish('blocked'));
        });
    }

    /**
     * A `.catch` handler for a write nobody awaits — a quicksave, a roster
     * write-back — so a rejection is reported instead of vanishing, and the
     * caller carries on (nothing is rethrown into Phaser's loop).
     *
     *     void this.quicksaveRun().catch(this.crashReports.reportRejection('dungeon/quicksave'));
     *
     * `where` becomes the `where` tag and the fingerprint, so every failure of
     * one write groups together whatever its message. Deduplicated like
     * `captureUnhandled`: a write that fails on every floor is sent once.
     */
    reportRejection(where: string): (error: unknown) => void {
        return error => this.captureDeduplicated(error, where, ['rejection', where]);
    }

    /**
     * What reached the window unhandled — an uncaught throw or a rejected
     * promise nobody caught — via `CrashReportingErrorHandler`. Sent once per
     * distinct message: the same throw from every Phaser frame is one report.
     */
    captureUnhandled(error: unknown): void {
        this.captureDeduplicated(error, 'unhandled');
    }

    /**
     * Something failed and the game coped — a sprite drawn as its fallback,
     * say — worth knowing about but not an error. Sent at `warning` level
     * under the same dedupe and per-session bound as `captureUnhandled`:
     * `message` is the identity, so the same degradation is one report.
     *
     * `level: 'info'` is for an OUTCOME rather than a degradation (a party
     * that paired, `MpEventLogService`), under the same dedupe and the same
     * per-session bound: one message is still one report.
     */
    captureDegradation(
        where: string,
        message: string,
        tags: Record<string, string> = {},
        level: 'warning' | 'info' = 'warning',
    ): void {
        const key = `${where}|${message}`;
        if (this.sent.has(key) || this.sent.size >= BALANCE.crashReportMaxDistinctPerSession) {
            console.warn('[crash-report] (not re-sent)', { where }, message);
            return;
        }
        this.sent.add(key);
        this.captureMessage(message, {
            tags: { ...tags, where },
            fingerprint: [where, message],
            level,
        });
    }

    /**
     * The save database closed under the tab (#3123), found by a write that
     * failed (`via: 'write'`, `at` the write's `where`) or by Dexie's own
     * event (`DatabaseService`). The first marks the save closed, which stops
     * every write and puts the reload prompt up, and is reported once, as a
     * degradation; the rest change nothing.
     */
    reportSaveClosed(via: SaveClosedVia, at?: string): void {
        if (!this.closedSave.markClosed()) return;
        this.captureDegradation(SAVE_CLOSED_REPORT.where, SAVE_CLOSED_REPORT.message, at ? { via, at } : { via });
    }

    private captureDeduplicated(error: unknown, where: string, fingerprint?: string[]): void {
        // The save closed under the tab (#3123): every write from then on
        // fails the same way, and the player is already being asked to
        // reload, so none is sent as an error; the first marks it closed.
        if (isDatabaseClosedError(error)) {
            console.error('[crash-report] (save database closed)', { where }, error);
            this.reportSaveClosed('write', where);
            return;
        }
        const key = `${where}|${describeError(error)}`;
        if (this.sent.has(key) || this.sent.size >= BALANCE.crashReportMaxDistinctPerSession) {
            // Already sent, or over the session's bound: devtools still sees it.
            console.error('[crash-report] (not re-sent)', { where }, error);
            return;
        }
        this.sent.add(key);
        this.captureException(error, { tags: { where }, ...(fingerprint ? { fingerprint } : {}) });
    }

    /**
     * Runs `send` with the SDK: at once when it is loaded, otherwise once the
     * chunk has arrived and `init` has run, in the order the reports were
     * made. A chunk that cannot be fetched (offline, or a deploy since this
     * page loaded removed it) drops the reports it was holding — the console
     * already has them — and tells a caller waiting on the send (the issue
     * report) through `blocked`, so it can offer the copy instead. The next
     * report tries the fetch again.
     */
    private withSentry(send: (sentry: SentrySdk) => void, blocked?: () => void): void {
        if (!environment.sentryDsn) return;
        if (this.loaded) {
            this.replayBreadcrumbs(this.loaded);
            send(this.loaded);
            return;
        }
        this.sdk ??= this.initSdk();
        this.sdk.then(
            sentry => {
                this.replayBreadcrumbs(sentry);
                send(sentry);
            },
            () => blocked?.(),
        );
    }

    /**
     * Fetches the chunk and initialises it. The version is read now, not at
     * boot: the boot's `version.json` fetch has had the chunk's round trip
     * longer to land.
     */
    private initSdk(): Promise<SentrySdk> {
        return this.loadSdk()
            .then(sentry => {
                sentry.init(
                    sentryInitOptions(this.build.version(), {
                        dsn: environment.sentryDsn,
                        tunnel: environment.sentryTunnel,
                    }),
                );
                this.loaded = sentry;
                return sentry;
            })
            .catch((error: unknown) => {
                this.sdk = null;
                console.warn('[crash-report] the error tracker could not be loaded', error);
                throw error;
            });
    }
}

/** The identity two reports share when they are the same failure. */
function describeError(error: unknown): string {
    if (error instanceof Error) return `${error.name}: ${error.message}`;
    try {
        return String(error);
    } catch {
        // `Object.create(null)` and friends have no toString at all.
        return typeof error;
    }
}
