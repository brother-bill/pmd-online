export const environment = {
    apiBaseUrl: '/api', // Use relative path so requests go through nginx proxy on same origin
    // Google web SSO client id (the GOOGLE_SSO_CLIENT_ID api-time verifies
    // against). Public value, safe in the bundle; empty = sign-in disabled.
    googleClientId: '628853327774-234840ugrhachm6bhciiqsg73eoqu7ue.apps.googleusercontent.com',
    production: true,
    assetBaseUrl: 'https://assets.tahatime.com',
    /** Never true in a shipped build — see `environment.ts` for the why. */
    debugHooks: false,
    /**
     * The Loader Script of the `pmd-online` Sentry project (org tahatime-llc,
     * created 2026-09-28). The key in it is the project's public DSN key —
     * public by design, like `googleClientId`. Fetched on the first report
     * only, and initialised errors-only — see `CrashReportService`.
     */
    sentryLoaderUrl: 'https://js.sentry-cdn.com/8ca24e97f68771e611cbfb693075489c.min.js',
    /**
     * The Zosma relay (doc 50 §7.3), launched 2026-09-30, open to every
     * signed-in player. Who may join is api-time's `pmd.world.open` flag; the
     * server's `WORLD_OPEN=false` is the kill switch. See `environment.ts`.
     */
    worldUrl: 'wss://world.pmd-online.com',
};
