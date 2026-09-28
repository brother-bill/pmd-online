import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { BALANCE } from '../../../shared/config/balance.config';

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

type Pending = (sentry: SentryLike) => void;

/**
 * Sends a failure the player cannot see to the error tracker — or, until one
 * is configured for this app, to the console with the same tags.
 *
 * pmd-online ships no Sentry SDK. `environment.sentryLoaderUrl` is Sentry's
 * Loader Script for the project (`https://js.sentry-cdn.com/<public key>.min.js`,
 * a public value like `googleClientId`): when it is set, the first report
 * injects that script, and reports made before it has loaded are queued and
 * handed over on load. Nothing is fetched on a boot that reports nothing, so
 * the tracker costs a normal session zero bytes. Empty (every environment
 * today) means console only; dev and e2e must stay empty so a developer's
 * broken local save never pages anybody (`environment.spec.ts`).
 *
 * Every report is ALSO logged, so a support session with devtools open sees
 * the same tags the tracker would have.
 */
@Injectable({ providedIn: 'root' })
export class CrashReportService {
    private readonly document = inject(DOCUMENT);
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
        const view = this.document.defaultView as (Window & { Sentry?: SentryLike }) | null;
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
