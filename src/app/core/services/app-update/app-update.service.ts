import { DestroyRef, Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { SwUpdate } from '@angular/service-worker';
import { BALANCE } from '../../../shared/config/balance.config';
import { BuildVersionService, DEV_BUILD_VERSION } from '../build-version/build-version.service';
import { recordWorkerFailedBuild, workerRetiredFor } from './worker-registration';

/**
 * A lazy chunk that did not load, as each engine words it: Chromium's
 * "Failed to fetch dynamically imported module", Firefox's "error loading
 * dynamically imported module", Safari's "Importing a module script failed".
 * After a deploy, an old tab asks for chunk names the server no longer has
 * (Sentry PMD-ONLINE-7).
 */
export function isStaleChunkError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
    return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i.test(message);
}

/**
 * Why the worker was taken away, as the crash report carries it (owner,
 * 2026-12-02): sent once per build per device, never per reload.
 */
export interface WorkerFailureReport {
    /** `VERSION_INSTALLATION_FAILED` or `UNRECOVERABLE_STATE`. */
    readonly event: string;
    /** The worker's own words: the file that failed, its hash, or the quota. */
    readonly error: string;
    /** The build it failed on (the served `version.json`, else the booted one). */
    readonly build: string;
    /** `navigator.userAgent`'s browser and major version, e.g. `Chrome 131`. */
    readonly browser: string;
    /** `full` at `BALANCE.appUpdate.quotaFullShare` of the quota or more. */
    readonly quota: 'full' | 'ok' | 'unknown';
    readonly usageBytes: number | null;
    readonly quotaBytes: number | null;
    /** A worker controlled the page when this tab booted / when it failed. */
    readonly controlledAtBoot: boolean;
    readonly controlledNow: boolean;
}

/** The browser and its major version out of a user agent string, or `unknown`. */
export function browserLabel(userAgent: string): string {
    const engines: readonly [string, RegExp][] = [
        ['Edge', /Edg(?:e|A|iOS)?\/(\d+)/],
        ['Opera', /OPR\/(\d+)/],
        ['Samsung Internet', /SamsungBrowser\/(\d+)/],
        ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/],
        ['Chrome', /(?:Chrome|CriOS)\/(\d+)/],
        ['Safari', /Version\/(\d+).*Safari\//],
    ];
    for (const [name, pattern] of engines) {
        const match = pattern.exec(userAgent);
        if (match) return `${name} ${match[1]}`;
    }
    return 'unknown';
}

/** How the prompt reloads the page; specs pass their own. */
export const APP_UPDATE_RELOAD = new InjectionToken<() => void>('APP_UPDATE_RELOAD', {
    providedIn: 'root',
    factory: () => () => window.location.reload(),
});

/**
 * The offline app shell's other half (2026-10-28): the service worker
 * (`ngsw-config.json`) lets a returning player boot from local cache even
 * when the CDN is slow, and this makes sure no deploy can strand them on
 * the cached build.
 *
 * - **Versioned updates.** The worker serves the build it cached until a new
 *   one is fully downloaded (Angular's hash-checked manifest, `ngsw.json`).
 *   This asks for one at start, every `BALANCE.appUpdate.checkIntervalMs`,
 *   and whenever the tab comes back into view.
 * - **"A new version is ready".** `VERSION_READY` raises the prompt
 *   (`AppUpdatePromptComponent`): Reload now, or Later, and the next load is
 *   the new build either way (a navigation always gets the latest version).
 * - **Never stranded.** A version the worker could not install
 *   (`VERSION_INSTALLATION_FAILED`: a file that would not download or did not
 *   match its hash) would otherwise leave the tab on the old build forever,
 *   and `unrecoverable` means the cached build cannot be served whole any
 *   more. Either way the worker is unregistered and its caches deleted, so
 *   the next load comes from the network. Nothing here ever reloads by
 *   itself: the player chooses the moment, and is never pulled out of a
 *   dungeon by a deploy (the static page handoff below is the one
 *   exception, off the game).
 * - **The prompt only when a reload changes something** (owner, 2026-12-02:
 *   a player already on the newest build was asked to reload on every
 *   load). A worker that fails in THIS browser fails again after the
 *   reload, so a dropped worker puts the prompt up only when the server
 *   serves another build than the one this tab booted, or, once per build,
 *   when the tab booted from the worker's cache. The build it failed on is
 *   remembered (`worker-registration.ts`): no worker registers again on
 *   that build, and one report says why it failed, once per build per
 *   device. A newer deploy tries the worker once more.
 * - **A static page the worker answered** (#5123): a worker from before
 *   `ngsw-config.json` excluded `/about/`, `/guide/`, `/wiki/<page>/` and the
 *   language trees answers them with the cached game.
 *   `StaticPageHandoffComponent` calls {@link activateLatestVersion} and then
 *   reloads ONCE (its own per-path guard), so the navigation reaches the
 *   newest manifest and from there the network. That page is not the game,
 *   so nobody is pulled out of play; it is the one reload not the player's.
 * - **The kill switch** is the worker's own: deploy without `ngsw.json` (a
 *   404, never the SPA fallback, for a `.json`) and every installed worker
 *   deletes its caches and unregisters itself on its next check.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdateService {
    private readonly updates = inject(SwUpdate, { optional: true });
    private readonly document = inject(DOCUMENT);
    private readonly reloadPage = inject(APP_UPDATE_RELOAD);
    private readonly destroyRef = inject(DestroyRef);
    private readonly build = inject(BuildVersionService);
    /** A `chunkFailed` check under way: a burst of failed chunks asks the server once. */
    private checkingChunk: Promise<void> | null = null;
    /** A worker being taken away; Reload waits for it, so the old worker cannot answer. */
    private dropping: Promise<void> | null = null;
    /** The worker already failed on the build this tab booted: no checks, no worker. */
    private workerRetired = false;
    /** Whether a worker answered this tab's navigation (read before anything registers). */
    private readonly controlledAtBoot = !!this.serviceWorkers()?.controller;
    /** Builds reported from this tab when there is no storage to remember them in. */
    private readonly reportedHere = new Set<string>();
    private reportWorkerFailure: ((report: WorkerFailureReport) => void) | null = null;
    private readonly pendingReports: WorkerFailureReport[] = [];

    private readonly ready = signal(false);
    private readonly dismissed = signal(false);
    private started = false;

    /** A newer build is waiting for a reload, and the player has not said Later. */
    readonly prompting = computed(() => this.ready() && !this.dismissed());

    start(): void {
        const updates = this.updates;
        if (this.started || !updates?.isEnabled) return;
        this.started = true;

        const versions = updates.versionUpdates.subscribe(event => {
            if (event.type === 'VERSION_READY') this.offer();
            else if (event.type === 'VERSION_INSTALLATION_FAILED') void this.workerFailed(event.type, event.error);
        });
        const broken = updates.unrecoverable.subscribe(event => void this.workerFailed(event.type, event.reason));

        const check = () => {
            if (!this.workerRetired) void updates.checkForUpdate().catch(() => undefined);
        };
        const timer = setInterval(check, BALANCE.appUpdate.checkIntervalMs);
        const onVisible = () => {
            if (this.document.visibilityState === 'visible') check();
        };
        this.document.addEventListener('visibilitychange', onVisible);
        check();
        void this.retireIfFailedHere();

        this.destroyRef.onDestroy(() => {
            versions.unsubscribe();
            broken.unsubscribe();
            clearInterval(timer);
            this.document.removeEventListener('visibilitychange', onVisible);
        });
    }

    /**
     * Reload now: the navigation is served the newest build. A worker still
     * being taken away is gone first (unregistered, its caches deleted), so
     * a press during that cannot be answered from the old worker's cache.
     */
    async reload(): Promise<void> {
        const dropping = this.dropping;
        if (dropping) {
            // Bounded: a browser whose unregister never answers still reloads.
            let timer: ReturnType<typeof setTimeout> | undefined;
            const bound = new Promise<void>(resolve => {
                timer = setTimeout(resolve, BALANCE.appUpdate.reloadWaitMs);
            });
            await Promise.race([dropping.catch(() => undefined), bound]);
            clearTimeout(timer);
        }
        this.reloadPage();
    }

    /**
     * Where the once-per-build worker failure report goes. `CrashReportService`
     * calls this (it already depends on this service, so this one cannot
     * inject it); a failure found before then waits for it.
     */
    reportWorkerFailuresTo(report: (failure: WorkerFailureReport) => void): void {
        this.reportWorkerFailure = report;
        for (const failure of this.pendingReports.splice(0)) this.report(failure);
    }

    /**
     * A lazy chunk failed to load (PMD-ONLINE-7). When the server is serving
     * another build than the one this tab booted, this tab is the old one
     * and the chunk's name is gone for good: Retry can never fetch it, so the
     * update prompt goes up (the reload is the player's, as for a deploy the
     * worker found). A worker in control already says so through
     * `unrecoverable`; this covers a tab with none (the first visit before
     * the worker took it, a browser without one, a worker dropped). The same
     * build served means the network failed, not the deploy: nothing
     * changes, and the scene's Retry and the connection banner speak.
     */
    chunkFailed(): Promise<void> {
        if (this.checkingChunk) return this.checkingChunk;
        const check = this.checkServedBuild().finally(() => {
            if (this.checkingChunk === check) this.checkingChunk = null;
        });
        this.checkingChunk = check;
        return check;
    }

    private async checkServedBuild(): Promise<void> {
        const booted = this.build.version();
        if (booted === DEV_BUILD_VERSION) return;
        const served = await this.build.servedVersion();
        if (served !== null && served !== booted) this.offer();
    }

    /**
     * Bring this tab onto the newest version the worker can fetch, so the
     * next navigation is answered by that version's manifest. Resolves false
     * at once when no worker controls this page (it came from the network),
     * and otherwise true once the check and the activation have answered or
     * `BALANCE.appUpdate.handoffTimeoutMs` has passed, whichever is first: a
     * worker that cannot reach the server never holds the caller up.
     */
    async activateLatestVersion(): Promise<boolean> {
        const updates = this.updates;
        const controller = this.document.defaultView?.navigator.serviceWorker?.controller;
        if (!updates?.isEnabled || !controller) return false;
        const settle = async () => {
            await updates.checkForUpdate().catch(() => false);
            await updates.activateUpdate().catch(() => false);
        };
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<void>(resolve => {
            timer = setTimeout(resolve, BALANCE.appUpdate.handoffTimeoutMs);
        });
        await Promise.race([settle(), timeout]);
        clearTimeout(timer);
        return true;
    }

    /** Not now. The next load is the new build anyway; a newer deploy asks again. */
    later(): void {
        this.dismissed.set(true);
    }

    private offer(): void {
        this.dismissed.set(false);
        this.ready.set(true);
    }

    /** One drop at a time: events that arrive while one runs share it. */
    private workerFailed(event: string, error: string): Promise<void> {
        if (this.dropping) return this.dropping;
        const drop = this.dropWorker(event, error).finally(() => {
            if (this.dropping === drop) this.dropping = null;
        });
        this.dropping = drop;
        return drop;
    }

    /**
     * The cached build can no longer be trusted: remember the build it failed
     * on, say why (once), take the worker and its caches away, and ask for
     * the reload only when it would bring another build than this tab's.
     */
    private async dropWorker(event: string, error: string): Promise<void> {
        const booted = this.build.version();
        // Measured before the caches go, which changes the figure.
        const [served, estimate] = await Promise.all([this.build.servedVersion(), this.storageEstimate()]);
        const failedOn = served ?? (booted !== DEV_BUILD_VERSION ? booted : null);
        const record = failedOn === null ? 'unsaved' : recordWorkerFailedBuild(this.storage(), failedOn);
        if (failedOn !== null && (record === 'recorded' || (record === 'unsaved' && !this.reportedHere.has(failedOn)))) {
            this.reportedHere.add(failedOn);
            this.report({
                event,
                error,
                build: failedOn,
                browser: browserLabel(this.document.defaultView?.navigator.userAgent ?? ''),
                ...estimate,
                controlledAtBoot: this.controlledAtBoot,
                controlledNow: !!this.serviceWorkers()?.controller,
            });
        }
        await this.removeWorker();
        // Gone for the rest of this tab: a check would wait on a worker forever.
        this.workerRetired = true;

        // A reload changes something when the server has another build than
        // the one this tab booted, or when the tab came from the worker's
        // cache (once per build: a worker that keeps answering after it was
        // unregistered must not bring the prompt back on every load). The
        // same build from the network, or a server that cannot say, is the
        // loop the owner saw: no prompt, the worker is simply gone.
        const newerServed = served !== null && booted !== DEV_BUILD_VERSION && served !== booted;
        const fromCache = served !== null && this.controlledAtBoot && record === 'recorded';
        if (newerServed || fromCache) this.offer();
    }

    /**
     * The build this tab booted is one this device's worker already failed
     * on: none was registered (`workerRegistrationGate`), and any left from
     * before is taken away now, quietly, with no more update checks.
     */
    private async retireIfFailedHere(): Promise<void> {
        await this.build.load();
        if (!workerRetiredFor(this.storage(), this.build.version())) return;
        this.workerRetired = true;
        await this.removeWorker();
    }

    /** Unregister every worker of this origin and delete the caches it kept (`ngsw:` names). */
    private async removeWorker(): Promise<void> {
        try {
            const registrations = (await this.serviceWorkers()?.getRegistrations()) ?? [];
            await Promise.all(registrations.map(registration => registration.unregister()));
        } catch {
            /* nothing more to do here: the next load still asks the network first */
        }
        try {
            const caches = this.document.defaultView?.caches;
            if (!caches) return;
            const names = await caches.keys();
            await Promise.all(names.filter(name => name.startsWith('ngsw:')).map(name => caches.delete(name)));
        } catch {
            /* cache storage refused: the unregistered worker no longer answers anyway */
        }
    }

    private async storageEstimate(): Promise<Pick<WorkerFailureReport, 'quota' | 'usageBytes' | 'quotaBytes'>> {
        try {
            const estimate = await this.document.defaultView?.navigator.storage?.estimate();
            const usage = estimate?.usage ?? null;
            const quota = estimate?.quota ?? null;
            if (usage === null || quota === null || quota <= 0) return { quota: 'unknown', usageBytes: usage, quotaBytes: quota };
            return { quota: usage / quota >= BALANCE.appUpdate.quotaFullShare ? 'full' : 'ok', usageBytes: usage, quotaBytes: quota };
        } catch {
            return { quota: 'unknown', usageBytes: null, quotaBytes: null };
        }
    }

    private report(failure: WorkerFailureReport): void {
        if (!this.reportWorkerFailure) {
            this.pendingReports.push(failure);
            return;
        }
        try {
            this.reportWorkerFailure(failure);
        } catch {
            /* a report that cannot be sent never stops the worker being taken away */
        }
    }

    private serviceWorkers(): ServiceWorkerContainer | undefined {
        return this.document.defaultView?.navigator.serviceWorker;
    }

    private storage(): Storage | null {
        try {
            return this.document.defaultView?.localStorage ?? null;
        } catch {
            return null;
        }
    }
}
