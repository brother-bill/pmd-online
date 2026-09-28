import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';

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

    captureException(error: unknown, context: CrashReportContext): void {
        console.error('[crash-report]', context.tags, error);
        this.withSentry(sentry => sentry.captureException(error, context));
    }

    captureMessage(message: string, context: CrashReportContext): void {
        const log = context.level === 'warning' ? console.warn : console.error;
        log('[crash-report]', message, context.tags);
        this.withSentry(sentry => sentry.captureMessage(message, context));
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
