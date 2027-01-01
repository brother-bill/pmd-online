// First, before anything that declares a zod schema is evaluated: the site's
// CSP has no 'unsafe-eval', and zod's eval probe is reported as a violation
// even though it is caught (zod-jitless.ts, audit 2026-11 PMD-02).
import './app/core/boot/zod-jitless';
import { PACKS_AS_SHIPPED_KEY, devToolStorage, readDevToolToggles } from './app/core/services/dev-state/dev-tool-toggles';
import { convertFurniture, usePacks, useYardPieces } from './app/shared/config/pack-assets';
import { environment } from './environments/environment';
import { captureBrowserAuthCallback, returnBrowserAuthCallback } from './app/core/services/auth/browser-auth-callback';
import { CHUNK_RETRY_DELAYS_MS, inlineBootFallback } from './app/core/boot/boot-watch';
import { browserBootPage, forgetBootReloads, reloadForMissingCode } from './app/core/boot/boot-code-reload';
import { isCodeDownloadFailure } from './app/shared/lib/util/code-download-failure';

captureBrowserAuthCallback();

// Before the app loads: some of its tables are built for the art they are in.
const devTools = readDevToolToggles(devToolStorage());
// The browser suite's build has none of it, but for a spec that turns it on for its own page as the shipped build has it, and answers the packs' files itself.
const asShipped = environment.debugHooks && !environment.packsUrl && devToolStorage()?.getItem(PACKS_AS_SHIPPED_KEY) === '1';
if (asShipped || (environment.packsUrl && !devTools.classicCamp)) usePacks();
if (asShipped || environment.furnitureConversion || (environment.packsUrl && devTools.convertFurniture)) convertFurniture();
if (asShipped || (environment.packsUrl && (environment.yardPieces || devTools.yardPieces))) useYardPieces();

// The app is dynamic-imported so the heavy chunks (Phaser, game code, CDN
// asset loading) stay out of the first script. The pre-bootstrap password gate
// that used to wait here was removed for the public launch (owner, 2026-10-16).
//
// index.html's inline boot notice is on screen meanwhile (boot-watch.ts): a
// chunk that fails to download reloads the page with backoff (importing it
// again cannot work, boot-code-reload.ts), and one that never arrives leaves
// the notice offering Reload rather than an endless splash.
const boot = inlineBootFallback();
const page = browserBootPage(returnBrowserAuthCallback, boot?.reloadFresh);

function importApp() {
    return Promise.all([
        import('@angular/platform-browser'),
        import('./app/app.config'),
        import('./app/app.component'),
    ]);
}

void (async () => {
    let app: Awaited<ReturnType<typeof importApp>>;
    try {
        app = await importApp();
    } catch (error) {
        if (
            isCodeDownloadFailure(error) &&
            (await reloadForMissingCode(CHUNK_RETRY_DELAYS_MS, page, retryNow => boot?.retryWith(retryNow))) === 'reloading'
        ) {
            return;
        }
        throw error;
    }
    forgetBootReloads(page);
    const [{ bootstrapApplication }, { appConfig }, { AppComponent }] = app;
    boot?.step('step_start');
    await bootstrapApplication(AppComponent, appConfig);
})().catch(err => {
    console.error(err);
    boot?.fail();
});
