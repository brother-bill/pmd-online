import { passwordGate } from './password-gate';

// The app is dynamic-imported AFTER the gate so the heavy chunks (Phaser,
// game code, CDN asset loading) don't even download until it passes.
// Dev builds resolve the gate immediately.
void (async () => {
    await passwordGate();
    const [{ bootstrapApplication }, { appConfig }, { AppComponent }] = await Promise.all([
        import('@angular/platform-browser'),
        import('./app/app.config'),
        import('./app/app.component'),
    ]);
    await bootstrapApplication(AppComponent, appConfig);
})().catch(err => console.error(err));
