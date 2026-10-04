import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { BALANCE } from '../../../shared/config/balance.config';
import { BuildVersionService, DEV_BUILD_VERSION } from '../build-version/build-version.service';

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
    level?: 'error' | 'warning';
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
 *  - `sent`: Sentry answered the upload with a 2xx;
 *  - `blocked`: the loader or its bundle never ran (an ad blocker, offline),
 *    or the upload failed, or no answer came within
 *    `BALANCE.issueReportSendTimeoutMs`;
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
 * The slice of the Sentry browser SDK (and its Loader Script's stub) used
 * here. The stub carries `captureException` / `captureMessage` (queued until
 * the bundle runs) and `onLoad`; `captureFeedback` and `getClient` exist
 * only once the bundle has run, which is why they are optional and read at
 * send time (`captureFeedback` is SDK ≥ 8; the live loader serves 10.75.3,
 * checked 2026-09-30).
 */
interface SentryLike {
    addBreadcrumb?(breadcrumb: ConnectivitySentryBreadcrumb): void;
    captureException(error: unknown, context?: object): unknown;
    captureMessage(message: string, context?: object): unknown;
    captureFeedback?(
        feedback: { message: string; tags?: Record<string, string> },
        hint?: { attachments?: FeedbackAttachment[] },
    ): string;
    getClient?(): SentryClientLike | undefined;
    /** The loader's: runs `callback` once the SDK bundle has run and `init` has happened. */
    onLoad?(callback: () => void): void;
}

/** The Loader Script's `Sentry` once its bundle has run, as `sentryOnLoad` sees it. */
interface SentryLoaded {
    init(options: SentryInitOptions): void;
}

/** What the window carries for the Loader Script's contract. */
type SentryWindow = Window & {
    Sentry?: SentryLike & Partial<SentryLoaded>;
    sentryOnLoad?: () => void;
};

interface Pending {
    send: (sentry: SentryLike) => void;
    /** Told when the loader could not be fetched, so a caller waiting on it can stop. */
    blocked?: () => void;
}

/** The integration shape the SDK hands `integrations`; only the name is read. */
interface SentryIntegration {
    name: string;
}

/** The `Sentry.init` options pmd-online sends — errors, nothing else. */
export interface SentryInitOptions {
    release?: string;
    environment: 'production';
    tracesSampleRate: 0;
    replaysSessionSampleRate: 0;
    replaysOnErrorSampleRate: 0;
    sendDefaultPii: false;
    integrations: (defaults: SentryIntegration[]) => SentryIntegration[];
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
 * The options `window.sentryOnLoad` passes to `Sentry.init`: errors only, so
 * the project fits Sentry's free tier next to tahatime-prod.
 *
 * Every rate is an explicit 0, not an omission, and that is load-bearing. The
 * Loader Script carries the project's loader settings as its own defaults
 * (fetched 2026-09-29: the tracing+replay bundle with `tracesSampleRate: 1`,
 * `replaysSessionSampleRate: 0.1`, `replaysOnErrorSampleRate: 1`) and merges
 * what `init` is given over them key by key, so a key left out keeps the
 * loader's value. With all three 0 the loader adds neither the tracing nor the
 * replay integration (it adds them only for a truthy rate). No profiling or
 * logs: neither is in the bundle's defaults, and nothing here turns them on.
 *
 * `release` is `version.json`'s stamp, so issues group per build; a build with
 * no stamp (or one read before the boot's fetch landed) sends none rather than
 * calling itself `dev`.
 */
export function sentryInitOptions(version: string): SentryInitOptions {
    return {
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
 * pmd-online ships no Sentry SDK. `environment.sentryLoaderUrl` is Sentry's
 * Loader Script for the project (`https://js.sentry-cdn.com/<public key>.min.js`,
 * a public value like `googleClientId`): when it is set, the first report
 * injects that script, and reports made before it has loaded are queued and
 * handed over on load. Nothing is fetched on a boot that reports nothing, so
 * the tracker costs a normal session zero bytes. Only the production build
 * sets it (the `pmd-online` project in tahatime-llc); empty means console
 * only, and dev and e2e must stay empty so a developer's broken local save
 * never pages anybody (`environment.spec.ts`). The SDK is initialised through
 * the loader's `window.sentryOnLoad` hook with `sentryInitOptions` — errors
 * only — and reports carry the caller's tags (`where`), never a user.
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
    private readonly document = inject(DOCUMENT);
    private readonly build = inject(BuildVersionService);
    private loading: Pending[] | null = null;
    private readonly breadcrumbs: ConnectivitySentryBreadcrumb[] = [];

    /** Allow-listed facts only. Recording never fetches the lazy SDK. */
    connectivityBreadcrumb(value: ConnectivityBreadcrumb): void {
        if (!['attempt-start', 'attempt-end', 'socket-change', 'pairing-failed', 'peer-connected'].includes(value.event)
            || !Number.isSafeInteger(value.attempt) || value.attempt < 1) return;
        this.breadcrumbs.push({ category: 'connectivity', message: value.event,
            timestamp: Date.now() / 1000, data: { attempt: value.attempt } });
        if (this.breadcrumbs.length > BALANCE.mpConnectivityBreadcrumbCap) this.breadcrumbs.shift();
        const sentry = (this.document.defaultView as SentryWindow | null)?.Sentry;
        if (environment.sentryLoaderUrl && sentry) this.replayBreadcrumbs(sentry);
    }

    private replayBreadcrumbs(sentry: SentryLike): void {
        if (!sentry.addBreadcrumb) return;
        for (const crumb of this.breadcrumbs.splice(0)) sentry.addBreadcrumb(crumb);
    }

    private sendWithBreadcrumbs(sentry: SentryLike, pending: Pending): void {
        let sent = false;
        const send = (): void => {
            if (sent) return;
            sent = true;
            const loaded = (this.document.defaultView as SentryWindow | null)?.Sentry ?? sentry;
            this.replayBreadcrumbs(loaded);
            pending.send(loaded);
        };
        if (this.breadcrumbs.length > 0 && !sentry.addBreadcrumb && sentry.onLoad) sentry.onLoad(send);
        else send();
    }
    /** `where|message` of every failure already sent by the deduplicated paths. */
    private readonly sent = new Set<string>();

    captureException(error: unknown, context: CrashReportContext): void {
        console.error('[crash-report]', context.tags, error);
        this.withSentry({ send: sentry => sentry.captureException(error, context) });
    }

    captureMessage(message: string, context: CrashReportContext): void {
        const log = context.level === 'warning' ? console.warn : console.error;
        log('[crash-report]', message, context.tags);
        this.withSentry({ send: sentry => sentry.captureMessage(message, context) });
    }

    /**
     * A player's issue report (doc 51 §6), as Sentry User Feedback on the same
     * project: the message, searchable tags and the attachments, with no name
     * and no email. Not deduplicated or capped like the error paths — the
     * player pressed Send.
     *
     * Resolves how it ended (`FeedbackOutcome`). `sent` means Sentry answered
     * the upload with a 2xx, read off the client's `afterSendEvent` for this
     * event's id; handing the event to the SDK is not enough to say so. With
     * no tracker configured the report is logged to the console instead and
     * nothing is fetched.
     */
    captureFeedback(report: FeedbackReport): Promise<FeedbackOutcome> {
        console.info('[crash-report] feedback', report.tags, report.message, {
            attachments: report.attachments.map(file => file.filename),
        });
        if (!environment.sentryLoaderUrl) return Promise.resolve('unavailable');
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
            const sendFeedback = (sentry: SentryLike) => {
                // Given up on already: a bundle that turns up after the
                // player was told "not sent" must not send it after all.
                if (settled) return;
                const client = sentry.getClient?.();
                if (typeof sentry.captureFeedback !== 'function' || typeof client?.on !== 'function') {
                    finish('unavailable');
                    return;
                }
                const ours: { eventId?: string } = {};
                // Subscribed before the capture; the upload answers
                // asynchronously, so the id is known by the time it does.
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
            this.withSentry({
                // The stub can queue an error, but it has no `captureFeedback`
                // to queue: wait for the bundle. A bundle that never arrives
                // (blocked after the loader got through) ends at the timer.
                send: sentry =>
                    typeof sentry.onLoad === 'function'
                        ? sentry.onLoad(() => sendFeedback(sentry))
                        : sendFeedback(sentry),
                blocked: () => finish('blocked'),
            });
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
     */
    captureDegradation(where: string, message: string, tags: Record<string, string> = {}): void {
        const key = `${where}|${message}`;
        if (this.sent.has(key) || this.sent.size >= BALANCE.crashReportMaxDistinctPerSession) {
            console.warn('[crash-report] (not re-sent)', { where }, message);
            return;
        }
        this.sent.add(key);
        this.captureMessage(message, {
            tags: { ...tags, where },
            fingerprint: [where, message],
            level: 'warning',
        });
    }

    private captureDeduplicated(error: unknown, where: string, fingerprint?: string[]): void {
        const key = `${where}|${describeError(error)}`;
        if (this.sent.has(key) || this.sent.size >= BALANCE.crashReportMaxDistinctPerSession) {
            // Already sent, or over the session's bound: devtools still sees it.
            console.error('[crash-report] (not re-sent)', { where }, error);
            return;
        }
        this.sent.add(key);
        this.captureException(error, { tags: { where }, ...(fingerprint ? { fingerprint } : {}) });
    }

    private withSentry(pending: Pending): void {
        const url = environment.sentryLoaderUrl;
        if (!url) return;
        const view = this.document.defaultView as SentryWindow | null;
        if (view?.Sentry) {
            this.sendWithBreadcrumbs(view.Sentry, pending);
            return;
        }
        if (this.loading) {
            this.loading.push(pending);
            return;
        }
        const queue: Pending[] = [pending];
        this.loading = queue;
        // The loader's contract: define `sentryOnLoad` BEFORE the script is
        // added, and call `Sentry.init` inside it. The loader calls it once
        // its bundle has run, merges these options over its own defaults, and
        // skips its default `init` because this one already happened. Read
        // the version then, not now: the boot's `version.json` fetch has had
        // the bundle's round trip longer to land.
        if (view) {
            view.sentryOnLoad = () => view.Sentry?.init?.(sentryInitOptions(this.build.version()));
        }
        const script = this.document.createElement('script');
        script.src = url;
        script.crossOrigin = 'anonymous';
        script.async = true;
        script.onload = () => {
            this.loading = null;
            const sentry = view?.Sentry;
            for (const waiting of queue) {
                if (sentry) this.sendWithBreadcrumbs(sentry, waiting);
                else waiting.blocked?.();
            }
        };
        // A blocked tracker (an ad blocker, offline) drops the reports it was
        // holding; the console already has them. A caller waiting on the
        // send (the issue report) is told, so it can offer the copy instead.
        script.onerror = () => {
            this.loading = null;
            for (const waiting of queue) waiting.blocked?.();
        };
        this.document.head.appendChild(script);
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
