import { DestroyRef, Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { SwUpdate } from '@angular/service-worker';
import { BALANCE } from '../../../shared/config/balance.config';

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
 *   chooses the moment, and is never pulled out of a dungeon by a deploy.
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
