import { DestroyRef, Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { SwUpdate } from '@angular/service-worker';
import type { NavigationError } from '@angular/router';
import { BALANCE } from '../../../shared/config/balance.config';
import { isCodeDownloadMessage } from '../../../shared/lib/util/code-download-failure';
import { within } from '../../../shared/lib/util/within';
import { BuildVersionService, DEV_BUILD_VERSION } from '../build-version/build-version.service';
import { compareBuilds, type BuildIdentity, type BuildVerdict } from '../build-version/build-identity';
import { recordWorkerFailedBuild, workerRetiredFor } from './worker-registration';

/**
 * A lazy chunk that did not load, as each engine words it, or as Angular does
 * for a `@defer` block's (NG0750): `code-download-failure.ts` has the words.
 * After a deploy, an old tab asks for chunk names the server no longer has
 * (Sentry PMD-ONLINE-7).
 */
export function isStaleChunkError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
    return isCodeDownloadMessage(message);
}

/**
 * The router's navigation error handler (`withNavigationErrorHandler` in
 * `app.config.ts`): a route's `loadComponent` whose chunk is gone (the wiki,
 * a static page's handoff) asks {@link AppUpdateService.chunkFailed} at once,
 * whoever awaits the navigation. The error itself goes on as before, to the
 * caller or the crash reporter.
 */
export function staleChunkNavigationError(navigation: NavigationError): void {
    if (isStaleChunkError(navigation.error)) void inject(AppUpdateService).chunkFailed();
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
        ['Yandex', /YaBrowser\/(\d+)/],
        ['Huawei Browser', /HuaweiBrowser\/(\d+)/],
        ['Mi Browser', /MiuiBrowser\/(\d+)/],
        ['UC Browser', /UCBrowser\/(\d+)/],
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

/**
 * Where a tab notes, as Reload is pressed, the main bundle it was running
 * (sessionStorage: a reload keeps it, a new tab does not). If the page that
 * comes back runs that same bundle, the reload did not reach the newer build,
 * and a window only another reload could close would be a trap: from then on
 * it can be put away ({@link AppUpdateService.mayPutOff}).
 */
export const RELOADED_FROM_KEY = 'pmd-update-reloaded-from';

/**
 * Where a tab notes the build it reloaded itself away from over a missing
 * chunk or any other sign of a stale build ({@link AppUpdateService.staleBuildSuspected}:
 * a Register catalog mismatch, #7062), in sessionStorage like
 * {@link RELOADED_FROM_KEY}: the main bundle, or the version string when the
 * page cannot name its bundle. A page that finds its own build here already
 * had its one reload for that build, whichever sign asked for it, so a second
 * sign puts the prompt up instead, and the reload can never loop.
 */
export const STALE_CHUNK_RELOAD_KEY = 'pmd-stale-chunk-reloaded-from';

/**
 * What the app tells {@link AppUpdateService} before it may reload by itself
 * over a missing chunk ({@link AppUpdateService.reloadForStaleChunksWith}).
 * The composition root fills it (`AppComponent`), since what is unsaved and
 * what a reload would cost belong to services that already depend on this
 * one through the crash reporter.
 */
export interface StaleChunkReloadHooks {
    /**
     * True while a reload would take something from the player that the
     * save does not hold yet (a dungeon floor in play: the run's quicksave
     * is at the floor's start). The update is offered instead.
     */
    held(): boolean;
    /**
     * Writes what is only in memory (the play time counted since the last
     * write). The reload waits for it, up to
     * `BALANCE.appUpdate.chunkReloadSaveMs`, and goes ahead if it fails.
     */
    save(): Promise<unknown>;
}

/**
 * This tab's build against the one the server serves now
 * ({@link AppUpdateService.compareServedBuild}). `served` is null when the
 * server could not say, or was not asked because this page cannot name its
 * own build; the verdict is then `unknown`.
 */
export interface StaleBuildCheck {
    readonly running: BuildIdentity;
    readonly served: BuildIdentity | null;
    readonly verdict: BuildVerdict;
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
 *   This asks for one at start, every `BALANCE.appUpdate.checkIntervalMs`
 *   (in view or not: a game stays in the foreground for hours), and whenever
 *   the tab comes back into view.
 * - **Nothing has to fail first** (#8125). The site keeps the files of the
 *   releases before this one, so an old tab's chunks go on loading. Where no
 *   worker can say a deploy is out (none registered, one taken away, or one
 *   with nothing new to this tab), the same interval compares this tab's
 *   build with the one the server serves.
 * - **"A new version is ready".** `VERSION_READY`, or that comparison, makes
 *   {@link prompting} true. `AppUpdateWindowService` (the shell's) puts the
 *   window up at a moment a reload spoils nothing, with Reload now as the one
 *   way out of it (owner 2027-01-02).
 * - **Never stranded.** A version the worker could not install
 *   (`VERSION_INSTALLATION_FAILED`: a file that would not download or did not
 *   match its hash) would otherwise leave the tab on the old build forever,
 *   and `unrecoverable` means the cached build cannot be served whole any
 *   more. Either way the worker is unregistered and its caches deleted, so
 *   the next load comes from the network. A deploy never reloads the page
 *   by itself: the player chooses the moment, and is never pulled out of a
 *   dungeon by one. The two exceptions are the static page handoff (off
 *   the game) and a chunk this build can no longer load (both below).
 * - **The prompt only when a reload changes something** (owner, 2026-12-02:
 *   a player already on the newest build was asked to reload on every
 *   load). A worker that fails in THIS browser fails again after the
 *   reload, so a dropped worker puts the prompt up only when the server
 *   serves another build than the one this tab booted, or, once per build,
 *   when the tab booted from the worker's cache. The build it failed on is
 *   remembered (`worker-registration.ts`): no worker registers again on
 *   that build, and one report says why it failed, once per build per
 *   device. A newer deploy tries the worker once more.
 * - **The prompt never shows on the newest build** (Discord report
 *   2026-12-02: Reload kept coming back, and only a hard refresh or a private
 *   window cleared it). Every reason to ask (a ready version, a dropped
 *   worker, a missing chunk) first compares this tab's main bundle with the
 *   one the server's `version.json` names (`build-identity.ts`). The same
 *   bundle is no prompt: the worker's manifest changes with every build,
 *   even one whose code did not, and `version()` is only what the server
 *   said at boot, not what this tab runs.
 * - **A reload that changed nothing is no trap** (owner 2027-01-02). Reload
 *   notes the bundle it leaves ({@link RELOADED_FROM_KEY}). On a page that
 *   comes back on that same bundle, whatever served the old one (the worker
 *   and its caches) is taken away, so the next load comes from the network,
 *   and the window can be put away ({@link mayPutOff}, {@link later}). It
 *   asks again after `BALANCE.appUpdate.askAgainMs`.
 * - **A static page the worker answered** (#5123): a worker from before
 *   `ngsw-config.json` excluded `/about/`, `/guide/`, `/wiki/<page>/` and the
 *   language trees answers them with the cached game.
 *   `StaticPageHandoffComponent` calls {@link activateLatestVersion} and then
 *   reloads ONCE (its own per-path guard), so the navigation reaches the
 *   newest manifest and from there the network. That page is not the game,
 *   so nobody is pulled out of play.
 * - **A missing chunk on an old tab** (PMD-ONLINE-7, {@link chunkFailed}):
 *   whatever the player just tried cannot load on this build any more, so
 *   the tab saves and reloads itself, once per build
 *   ({@link STALE_CHUNK_RELOAD_KEY}), unless a dungeon floor is in play,
 *   where the prompt goes up as before. Any other sign of an old tab (the
 *   Register refusing this build's acquisition catalog, #7062) takes the
 *   same path through {@link staleBuildSuspected}, under the same
 *   once-per-build guard.
 * - **A save from a newer build** ({@link offerIfStale}, PMD-ONLINE-HV):
 *   this tab cannot hold it, so it is left alone and the prompt goes up.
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
    /** A `staleBuildSuspected` check under way: a burst of signs asks the server once. */
    private checkingStale: Promise<void> | null = null;
    /** A worker being taken away; Reload waits for it, so the old worker cannot answer. */
    private dropping: Promise<void> | null = null;
    /** The worker already failed on the build this tab booted: no checks, no worker. */
    private workerRetired = false;
    /** Whether a worker answered this tab's navigation (read before anything registers). */
    private readonly controlledAtBoot = !!this.serviceWorkers()?.controller;
    /** Builds reported from this tab when there is no storage to remember them in. */
    private readonly reportedHere = new Set<string>();
    /** Set by the app at boot; without it a missing chunk only prompts. */
    private staleChunkHooks: StaleChunkReloadHooks | null = null;
    /** A reload over a stale build is saving and on its way: nothing else is asked. */
    private staleReloading = false;
    private reportWorkerFailure: ((report: WorkerFailureReport) => void) | null = null;
    private readonly pendingReports: WorkerFailureReport[] = [];

    /** Reload was pressed on this bundle and the page came back on it ({@link RELOADED_FROM_KEY}); read on first use. */
    private reloadStuck: boolean | null = null;
    private clearingStuckWorker: Promise<void> | null = null;
    private askAgain: ReturnType<typeof setTimeout> | undefined;

    private readonly ready = signal(false);
    private readonly dismissed = signal(false);
    private started = false;

    /** A newer build is waiting for a reload, and the player has not put it off ({@link later}). */
    readonly prompting = computed(() => this.ready() && !this.dismissed());

    start(): void {
        if (this.started) return;
        this.started = true;
        const updates = this.updates?.isEnabled ? this.updates : null;

        const versions = updates?.versionUpdates.subscribe(event => {
            if (event.type === 'VERSION_READY') void this.versionReady();
            else if (event.type === 'VERSION_INSTALLATION_FAILED') void this.workerFailed(event.type, event.error);
        });
        const broken = updates?.unrecoverable.subscribe(event => void this.workerFailed(event.type, event.reason));

        const check = () => {
            if (!updates || this.workerRetired) {
                void this.offerIfServed();
                return;
            }
            updates.checkForUpdate().then(
                // True: `VERSION_READY` says so itself.
                found => (found ? undefined : this.offerIfServed()),
                () => this.offerIfServed(),
            );
        };
        const timer = setInterval(check, BALANCE.appUpdate.checkIntervalMs);
        const onVisible = () => {
            if (this.document.visibilityState === 'visible') check();
        };
        this.document.addEventListener('visibilitychange', onVisible);
        if (updates) {
            // At start the worker alone is asked, so the boot's downloads are not joined by another.
            void updates.checkForUpdate().catch(() => undefined);
            void this.retireIfFailedHere();
        }

        this.destroyRef.onDestroy(() => {
            versions?.unsubscribe();
            broken?.unsubscribe();
            clearInterval(timer);
            clearTimeout(this.askAgain);
            this.document.removeEventListener('visibilitychange', onVisible);
        });
    }

    /**
     * Reload now: the navigation is served the newest build. A worker still
     * being taken away is gone first (unregistered, its caches deleted), so
     * a press during that cannot be answered from the old worker's cache.
     */
    async reload(): Promise<void> {
        const dropping = this.dropping ?? this.clearingStuckWorker;
        // Bounded: a browser whose unregister never answers still reloads.
        if (dropping) await within(dropping.catch(() => undefined), BALANCE.appUpdate.reloadWaitMs, undefined);
        this.noteReloadFrom();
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
     * Arms the reload over a missing chunk ({@link chunkFailed}). Called once,
     * by the app at boot (`AppComponent`); until then a missing chunk only
     * puts the prompt up, since nothing could be saved first.
     */
    reloadForStaleChunksWith(hooks: StaleChunkReloadHooks): void {
        this.staleChunkHooks = hooks;
    }

    /**
     * A lazy chunk failed to load (PMD-ONLINE-7): when the server serves
     * another build, the chunk's name is gone for good and Retry can never
     * fetch it. {@link staleBuildSuspected} decides what happens. A worker in
     * control may also say so through `unrecoverable`; this covers every tab,
     * with a worker or none.
     */
    chunkFailed(): Promise<void> {
        return this.staleBuildSuspected();
    }

    /**
     * Something this tab asked for suggests it is an old build: a lazy chunk
     * that would not load ({@link chunkFailed}), or the Register refusing the
     * acquisition catalog this bundle carries (#7062). When the server is
     * serving another build than the one this tab runs, the tab saves and
     * reloads itself onto the new build, once per build
     * ({@link reloadForStaleBuild}, {@link STALE_CHUNK_RELOAD_KEY}, shared by
     * every sign so two of them can never loop). A dungeon floor in play, a
     * second sign on the same build, or no session storage to guard the
     * reload with gets the update prompt instead (the reload is then the
     * player's, as for a deploy the worker found). The same build served
     * means a reload would change nothing: nothing happens, and the caller's
     * own words (the scene's Retry, the Register's line) speak.
     *
     * `check` is a comparison the caller already made
     * ({@link compareServedBuild}), so the server is not asked twice. Signs
     * that arrive while a check is under way share it.
     */
    staleBuildSuspected(check?: StaleBuildCheck): Promise<void> {
        if (this.checkingStale) return this.checkingStale;
        const run = this.actOnServedBuild(check).finally(() => {
            if (this.checkingStale === run) this.checkingStale = null;
        });
        this.checkingStale = run;
        return run;
    }

    /**
     * A save this tab was handed was written by a newer build than its own
     * (`save-fit.ts`): put the update prompt up when the server serves
     * another build. The prompt, not the reload {@link staleBuildSuspected}
     * makes: nothing on the device was changed, so the moment is the
     * player's, and at boot a worker may still be fetching the new build.
     * The same build served means a reload would change nothing.
     */
    async offerIfStale(): Promise<void> {
        if ((await this.compareServedBuild()).verdict === 'other') this.offer();
    }

    /** The interval's own look at the server. An offer already made, or put off, stands as it is. */
    private async offerIfServed(): Promise<void> {
        if (!this.ready()) await this.offerIfStale();
    }

    /**
     * Is there still something to reload for, and a connection to load it
     * over? Asked as the window is about to go up, and again as Reload is
     * pressed. False offline, or when the server does not answer within
     * `BALANCE.appUpdate.reloadWaitMs`; the offer stands. False for good when
     * the server serves this tab's own bundle again (a deploy rolled back).
     */
    async worthReloading(): Promise<boolean> {
        if (this.document.defaultView?.navigator.onLine === false) return false;
        const served = await within(this.build.servedBuild(), BALANCE.appUpdate.reloadWaitMs, null);
        if (served === null) return false;
        const { verdict, byBundle } = compareBuilds(this.build.running(), served);
        if (!byBundle || verdict !== 'same') return true;
        this.ready.set(false);
        return false;
    }

    /**
     * This tab's build against the one the server serves now. The server is
     * not asked when this page cannot name its own build (no bundle and no
     * version: the dev server), since nothing could be compared.
     */
    async compareServedBuild(): Promise<StaleBuildCheck> {
        const running = this.build.running();
        if (!running.main && running.version === null) return { running, served: null, verdict: 'unknown' };
        const served = await this.build.servedBuild();
        return { running, served, verdict: compareBuilds(running, served).verdict };
    }

    private async actOnServedBuild(given: StaleBuildCheck | undefined): Promise<void> {
        const check = given ?? (await this.compareServedBuild());
        if (check.verdict === 'other') await this.reloadForStaleBuild();
    }

    /**
     * The tab is an old build: a chunk it needs is gone, or the server's
     * data has moved on from it. Reload, after the save, unless that is not
     * safe to do by itself:
     *
     * - a reload pressed on this bundle already came back on it (the worker
     *   still serves it): {@link offer} takes the worker away and asks;
     * - the app never armed it, or a reload would spoil what the player is
     *   doing ({@link StaleChunkReloadHooks.held}): the prompt;
     * - this tab already reloaded itself away from this build, or cannot
     *   note that it did ({@link claimStaleChunkReload}): the prompt, so it
     *   can never loop.
     */
    private async reloadForStaleBuild(): Promise<void> {
        if (this.staleReloading) return;
        const hooks = this.staleChunkHooks;
        if (this.reloadDidNotHelp() || !hooks || hooks.held() || !this.claimStaleChunkReload()) {
            this.offer();
            return;
        }
        this.staleReloading = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const bound = new Promise<void>(resolve => {
            timer = setTimeout(resolve, BALANCE.appUpdate.chunkReloadSaveMs);
        });
        // A save that fails still reloads: the build cannot do what the player asked for.
        const save = Promise.resolve().then(() => hooks.save()).then(() => undefined, () => undefined);
        await Promise.race([save, bound]);
        clearTimeout(timer);
        await this.reload();
    }

    /**
     * Notes that this tab is reloading itself away from its build
     * ({@link STALE_CHUNK_RELOAD_KEY}). False when it already did that from
     * this build, when the page cannot name its build, or when there is no
     * session storage to note it in: each would let the reload repeat.
     */
    private claimStaleChunkReload(): boolean {
        const running = this.build.running();
        const build = running.main ?? running.version;
        if (build === null) return false;
        try {
            const session = this.session();
            if (!session || session.getItem(STALE_CHUNK_RELOAD_KEY) === build) return false;
            session.setItem(STALE_CHUNK_RELOAD_KEY, build);
            return session.getItem(STALE_CHUNK_RELOAD_KEY) === build;
        } catch {
            return false;
        }
    }

    /**
     * The worker has a newer manifest ready. Its manifest changes with every
     * build (`ngsw.json` carries a timestamp), so it is asked whether the
     * server's main bundle is this tab's: then the code is the newest already
     * and there is nothing to reload for. Only the bundles may say so: a tab
     * the worker answered from its cache read the server's version string at
     * boot, so the strings match while the code does not. A server that
     * cannot say leaves it to the worker.
     */
    private async versionReady(): Promise<void> {
        const served = await this.build.servedBuild();
        const { verdict, byBundle } = compareBuilds(this.build.running(), served);
        if (byBundle && verdict === 'same') return;
        this.offer();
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

    /**
     * Whether the player may put the update off: only once a reload came back
     * on this same build, or on a page that could not tell if one did (no
     * bundle name, or no session storage to note it in).
     */
    mayPutOff(): boolean {
        return this.reloadDidNotHelp() || !this.canNoteReload();
    }

    /** Not now: asked again after `BALANCE.appUpdate.askAgainMs`, or by the next deploy. */
    later(): void {
        this.dismissed.set(true);
        clearTimeout(this.askAgain);
        this.askAgain = setTimeout(() => this.dismissed.set(false), BALANCE.appUpdate.askAgainMs);
    }

    private offer(): void {
        if (this.reloadDidNotHelp()) void this.clearStuckWorker();
        this.dismissed.set(false);
        this.ready.set(true);
    }

    /**
     * True when this page runs the very bundle Reload was pressed on: the
     * reload was answered by the old build (a worker still serving its cache,
     * a stale copy on the way). A page on another bundle clears the note: that
     * reload worked.
     */
    private reloadDidNotHelp(): boolean {
        if (this.reloadStuck !== null) return this.reloadStuck;
        const running = this.build.runningMain();
        const session = this.session();
        let left: string | null = null;
        try {
            left = session?.getItem(RELOADED_FROM_KEY) ?? null;
            if (left !== null && left !== running) session?.removeItem(RELOADED_FROM_KEY);
        } catch {
            /* no session storage: nothing was noted, so nothing is stuck */
        }
        this.reloadStuck = running !== null && left === running;
        return this.reloadStuck;
    }

    /** Reload is about to leave this bundle; the next page checks it left (see {@link reloadDidNotHelp}). */
    private noteReloadFrom(): void {
        const running = this.build.runningMain();
        if (!running) return;
        try {
            this.session()?.setItem(RELOADED_FROM_KEY, running);
        } catch {
            /* no session storage: the guard is off, the reload still happens */
        }
    }

    /** Would {@link noteReloadFrom} leave a note the next page can read? */
    private canNoteReload(): boolean {
        if (!this.build.runningMain()) return false;
        const probe = `${RELOADED_FROM_KEY}.probe`;
        try {
            const session = this.session();
            if (!session) return false;
            session.setItem(probe, '1');
            const kept = session.getItem(probe) === '1';
            session.removeItem(probe);
            return kept;
        } catch {
            return false;
        }
    }

    /** The reload came back on the old bundle: take away what served it, once, quietly. */
    private clearStuckWorker(): Promise<void> {
        this.clearingStuckWorker ??= this.removeWorker().then(() => {
            this.workerRetired = true;
        });
        return this.clearingStuckWorker;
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
        const [servedBuild, estimate] = await Promise.all([this.build.servedBuild(), this.storageEstimate()]);
        const served = servedBuild?.version ?? null;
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

        if (this.reloadHelpsAfterDrop(servedBuild, record)) this.offer();
    }

    /**
     * After the worker is gone, would a reload bring another build?
     *
     * When both main bundles are known they say it outright (`same`: no
     * prompt), except that a tab the worker answered from its cache, on a
     * build this device already failed on, is not asked again: the last
     * reload evidently did not get past that worker.
     *
     * Without them, the version strings: a server on another build than
     * the one this tab booted, or a tab that came from the worker's cache
     * (once per build, for the same reason). The same build from the
     * network, or a server that cannot say, is the loop the owner saw: no
     * prompt, the worker is simply gone.
     */
    private reloadHelpsAfterDrop(served: BuildIdentity | null, record: ReturnType<typeof recordWorkerFailedBuild>): boolean {
        if (served === null) return false;
        const { verdict, byBundle } = compareBuilds(this.build.running(), served);
        if (byBundle) return verdict === 'other' && !(this.controlledAtBoot && record === 'known');
        const booted = this.build.version();
        const newerServed = served.version !== null && booted !== DEV_BUILD_VERSION && served.version !== booted;
        const fromCache = this.controlledAtBoot && record === 'recorded';
        return newerServed || fromCache;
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

    private session(): Storage | null {
        try {
            return this.document.defaultView?.sessionStorage ?? null;
        } catch {
            return null;
        }
    }
}
