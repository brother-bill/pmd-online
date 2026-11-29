import { DestroyRef, Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { SwUpdate } from '@angular/service-worker';
import { BALANCE } from '../../../shared/config/balance.config';
import { BuildVersionService, DEV_BUILD_VERSION } from '../build-version/build-version.service';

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
 *   more. Either way the worker is unregistered, so the next load comes from
 *   the network, and the prompt asks for that reload. Nothing here ever
 *   reloads by itself, so a fault that recurs cannot loop: the player
 *   chooses the moment, and is never pulled out of a dungeon by a deploy
 *   (the static page handoff below is the one exception, off the game).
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
            else if (event.type === 'VERSION_INSTALLATION_FAILED') void this.dropWorker();
        });
        const broken = updates.unrecoverable.subscribe(() => void this.dropWorker());

        const check = () => void updates.checkForUpdate().catch(() => undefined);
        const timer = setInterval(check, BALANCE.appUpdate.checkIntervalMs);
        const onVisible = () => {
            if (this.document.visibilityState === 'visible') check();
        };
        this.document.addEventListener('visibilitychange', onVisible);
        check();

        this.destroyRef.onDestroy(() => {
            versions.unsubscribe();
            broken.unsubscribe();
            clearInterval(timer);
            this.document.removeEventListener('visibilitychange', onVisible);
        });
    }

    /** Reload now: the navigation is served the newest build. */
    reload(): void {
        this.reloadPage();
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

    /** The cached build can no longer be trusted: take the worker away, then ask for the reload. */
    private async dropWorker(): Promise<void> {
        const container = this.document.defaultView?.navigator.serviceWorker;
        try {
            const registrations = (await container?.getRegistrations()) ?? [];
            await Promise.all(registrations.map(registration => registration.unregister()));
        } catch {
            /* nothing more to do here: the prompt still offers the reload */
        }
        this.offer();
    }
}
