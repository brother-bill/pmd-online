import { DestroyRef, Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import type { BootProgress } from '../../boot/boot-sequence';
import { bootWatchPhase, inlineBootFallback, requestHost } from '../../boot/boot-watch';
import type { BootWatchPhase } from '../../boot/boot-watch';

/** Milliseconds since navigation start; specs pass their own. */
export const BOOT_WATCH_CLOCK = new InjectionToken<() => number>('BOOT_WATCH_CLOCK', {
    providedIn: 'root',
    factory: () => () => performance.now(),
});

/**
 * How the notice leaves the page; specs pass their own. The notice says
 * Reload gets a fresh copy of the game, so it is the page's `reloadFresh`
 * (without the offline copy, saves untouched), which outlives the hand-over.
 */
export const BOOT_WATCH_RELOAD = new InjectionToken<() => void>('BOOT_WATCH_RELOAD', {
    providedIn: 'root',
    factory: () => () => {
        const fresh = inlineBootFallback()?.reloadFresh;
        if (fresh) fresh();
        else window.location.reload();
    },
});

/** The step shown between Angular coming up and the loading screen's first. */
export const BOOT_WATCH_FIRST_STEP = 'boot_notice.step_start';

/**
 * The boot watchdog from Angular's first breath to the title screen
 * (`boot-watch.ts` has the why). It takes over from `index.html`'s inline
 * fallback, hears the loading screen's steps, and says, through
 * `BootNoticeComponent`:
 *
 * - from `slowAfterMs`: "Still loading. This can take a little longer after
 *   an update.", with the step and how far it has got;
 * - from `stuckAfterMs`: Try again (when something is waiting to be retried)
 *   and Reload.
 *
 * When a boot file could not be fetched at all (`noteFailedRequest`), the
 * slow line names the server it was asked of instead (`failedHost`), so a
 * player stuck on the loading screen can tell which one their network is not
 * reaching (Discord, 2026-12-05: "stuck at 20% unless on a VPN").
 *
 * Try again runs whatever registered itself with `setRetry`: today the
 * loading screen's backoff before re-requesting its failed files, skipped.
 * Nothing registered, and Try again is not offered: a request still in
 * flight has its own timeout, and Reload is the honest answer to the rest.
 */
@Injectable({ providedIn: 'root' })
export class BootWatchService {
    private readonly clock = inject(BOOT_WATCH_CLOCK);
    private readonly reloadPage = inject(BOOT_WATCH_RELOAD);
    private readonly times = BALANCE.bootWatch;

    private readonly now = signal(0);
    private readonly retriedAt = signal<number | null>(null);
    private readonly finished = signal(false);
    private readonly gaveUp = signal(false);
    private readonly retryHandler = signal<(() => void) | null>(null);
    private readonly currentStep = signal<string>(BOOT_WATCH_FIRST_STEP);
    private readonly currentProgress = signal<number | null>(null);
    private readonly lastFailedHost = signal<string | null>(null);
    private ticker: ReturnType<typeof setInterval> | undefined;
    private started = false;

    readonly phase = computed<BootWatchPhase>(() => {
        const now = this.now();
        const retriedAt = this.retriedAt();
        return bootWatchPhase(
            {
                elapsedMs: now,
                sinceRetryMs: retriedAt === null ? now : now - retriedAt,
                done: this.finished(),
                failed: this.gaveUp(),
            },
            this.times,
        );
    });
    /** The i18n key of the step being waited on. */
    readonly step = this.currentStep.asReadonly();
    /** 0..1 across the loading screen; null before it has started. */
    readonly progress = this.currentProgress.asReadonly();
    readonly canRetry = computed(() => this.retryHandler() !== null);
    /**
     * The host the boot last failed to fetch a file from, or null while
     * every request has been answered (a 404 is an answer, and is never
     * reported here) or since a retry got through.
     */
    readonly failedHost = this.lastFailedHost.asReadonly();

    constructor() {
        inject(DestroyRef).onDestroy(() => this.stopTicking());
    }

    /** AppComponent, at construction: the inline fallback steps down. */
    start(): void {
        if (this.started) return;
        this.started = true;
        inlineBootFallback()?.handOver();
        this.tick();
        if (this.finished()) return;
        this.ticker = setInterval(() => this.tick(), this.times.tickMs);
    }

    /** One loading-screen state (`BootSequence`'s `onProgress`). */
    report(state: BootProgress): void {
        if (this.finished()) return;
        if (state.key) this.currentStep.set(state.key);
        this.currentProgress.set(state.progress);
    }

    /** A step that can be retried now, or `null` once it cannot. */
    setRetry(handler: (() => void) | null): void {
        this.retryHandler.set(handler);
    }

    /**
     * A boot file got no answer from its server (a timeout, a network error,
     * a 5xx). The notice names that server until `noteRecovered` or a Try
     * again. A URL that names no network host (`requestHost`) changes nothing.
     */
    noteFailedRequest(url: string): void {
        if (this.finished()) return;
        const host = requestHost(url);
        if (host) this.lastFailedHost.set(host);
    }

    /** The files that failed came in on a later round: no host to name. */
    noteRecovered(): void {
        this.lastFailedHost.set(null);
    }

    /** Something the boot needed will not come: offer the buttons at once. */
    fail(): void {
        if (!this.finished()) this.gaveUp.set(true);
    }

    /** The loading screen is through (or the first page is not the game). */
    finish(): void {
        this.finished.set(true);
        this.retryHandler.set(null);
        this.stopTicking();
    }

    retry(): void {
        const handler = this.retryHandler();
        if (!handler) {
            this.reload();
            return;
        }
        this.retryHandler.set(null);
        this.gaveUp.set(false);
        // Asked again: a failure from here is named afresh.
        this.lastFailedHost.set(null);
        this.retriedAt.set(this.clock());
        handler();
        this.tick();
    }

    reload(): void {
        this.reloadPage();
    }

    private tick(): void {
        this.now.set(this.clock());
    }

    private stopTicking(): void {
        if (this.ticker) clearInterval(this.ticker);
        this.ticker = undefined;
    }
}
