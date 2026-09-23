import { passwordGate } from './password-gate';

// The app is dynamic-imported AFTER the gate so the heavy chunks (Phaser,
// game code, CDN asset loading) don't even download until it passes.
// Dev builds resolve the gate immediately.
void (async () => {
    await passwordGate();
    // Doc 44 spike: the 3D fishing experiment runs INSTEAD of the game — no
    // Angular, no save, no session — and its chunk (three.js included) is
    // only ever requested behind this flag.
    if (new URLSearchParams(location.search).get('fishing3d') === '1') {
        document.querySelector('app-root')?.remove();
        const { mountFishing3dSpike } = await import('./app/features/fishing-3d-spike/fishing-3d-spike');
        await mountFishing3dSpike(document.body);
        return;
    }
    const [{ bootstrapApplication }, { appConfig }, { AppComponent }] = await Promise.all([
        import('@angular/platform-browser'),
        import('./app/app.config'),
        import('./app/app.component'),
    ]);
    await bootstrapApplication(AppComponent, appConfig);
})().catch(err => console.error(err));
