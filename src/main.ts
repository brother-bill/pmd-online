import { captureBrowserAuthCallback } from './app/core/services/auth/browser-auth-callback';
import { CHUNK_RETRY_DELAYS_MS, inlineBootFallback } from './app/core/boot/boot-watch';
import { retryWithBackoff } from './app/core/boot/retry-with-backoff';

captureBrowserAuthCallback();

// The app is dynamic-imported so the heavy chunks (Phaser, game code, CDN
// asset loading) stay out of the first script. The pre-bootstrap password gate
// that used to wait here was removed for the public launch (owner, 2026-10-16).
//
// index.html's inline boot notice is on screen meanwhile (boot-watch.ts): a
// chunk that fails to download is retried with backoff, and one that never
// arrives leaves the notice offering Reload rather than an endless splash.
const boot = inlineBootFallback();
void (async () => {
    const [{ bootstrapApplication }, { appConfig }, { AppComponent }] = await retryWithBackoff(
        () =>
            Promise.all([
                import('@angular/platform-browser'),
                import('./app/app.config'),
                import('./app/app.component'),
            ]),
        CHUNK_RETRY_DELAYS_MS,
        retryNow => boot?.retryWith(retryNow),
    );
    boot?.step('step_start');
    await bootstrapApplication(AppComponent, appConfig);
})().catch(err => {
    console.error(err);
    boot?.fail();
});
