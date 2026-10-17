import { captureBrowserAuthCallback } from './app/core/services/auth/browser-auth-callback';

captureBrowserAuthCallback();

// The app is dynamic-imported so the heavy chunks (Phaser, game code, CDN
// asset loading) stay out of the first script. The pre-bootstrap password gate
// that used to wait here was removed for the public launch (owner, 2026-10-16).
void (async () => {
    const [{ bootstrapApplication }, { appConfig }, { AppComponent }] = await Promise.all([
        import('@angular/platform-browser'),
        import('./app/app.config'),
        import('./app/app.component'),
    ]);
    await bootstrapApplication(AppComponent, appConfig);
})().catch(err => console.error(err));
