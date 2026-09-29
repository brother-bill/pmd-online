import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { BALANCE } from '../../../shared/config/balance.config';
import { BuildVersionService, DEV_BUILD_VERSION } from '../build-version/build-version.service';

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

/** The slice of the Sentry browser SDK (and its Loader Script's stub) used here. */
interface SentryLike {
    captureException(error: unknown, context?: object): unknown;
    captureMessage(message: string, context?: object): unknown;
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

type Pending = (sentry: SentryLike) => void;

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
 */
@Injectable({ providedIn: 'root' })
export class CrashReportService {
    private readonly document = inject(DOCUMENT);
    private readonly build = inject(BuildVersionService);
    private loading: Pending[] | null = null;
    /** `where|message` of every failure already sent by the deduplicated paths. */
    private readonly sent = new Set<string>();

    captureException(error: unknown, context: CrashReportContext): void {
        console.error('[crash-report]', context.tags, error);
        this.withSentry(sentry => sentry.captureException(error, context));
    }

    captureMessage(message: string, context: CrashReportContext): void {
        const log = context.level === 'warning' ? console.warn : console.error;
        log('[crash-report]', message, context.tags);
        this.withSentry(sentry => sentry.captureMessage(message, context));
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

    private withSentry(send: Pending): void {
        const url = environment.sentryLoaderUrl;
        if (!url) return;
        const view = this.document.defaultView as SentryWindow | null;
        if (view?.Sentry) {
            send(view.Sentry);
            return;
        }
        if (this.loading) {
            this.loading.push(send);
            return;
        }
        const queue: Pending[] = [send];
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
            if (sentry) for (const pending of queue) pending(sentry);
        };
        // A blocked tracker (an ad blocker, offline) drops the reports it was
        // holding; the console already has them.
        script.onerror = () => {
            this.loading = null;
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
