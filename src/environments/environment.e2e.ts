/**
 * The environment the Playwright suite is built against (`ng build
 * --configuration e2e`, served statically on 4201 by `pnpm run e2e:serve`).
 *
 * It is the DEV environment plus `debugHooks`, and that combination is the
 * whole point:
 *
 * - `production: false` keeps the pre-bootstrap password gate out of the way
 *   (`password-gate.ts` returns early) and leaves the logger at DEBUG, so the
 *   console a spec reads is the console it read under `ng serve`.
 * - `debugHooks: true` re-opens the two gates an optimised build closes —
 *   `__pmdTestApi` and the F3 debug menu — which are `isDevMode()`-gated and
 *   would otherwise need `?debug` on every URL. See `environment.ts` for why
 *   `?debug` was the wrong lever.
 *
 * The build itself is optimised (minified, no source maps), which is the
 * reason this configuration exists at all: the suite used to run against
 * `ng serve --configuration development`, re-parsing an unminified Phaser on
 * every one of ~120 page loads.
 */
export const environment = {
    production: false,
    apiBaseUrl: '/api', // Use relative path so requests go through nginx proxy on same origin
    // Google web SSO client id (the GOOGLE_SSO_CLIENT_ID api-time verifies
    // against). Public value, safe in the bundle; empty = sign-in disabled.
    googleClientId: '628853327774-m50erh7j1e3d6kt6ev4kpdbgjj6huka8.apps.googleusercontent.com',
    // Same canonical R2 CDN as dev and prod — a spec that loads sprites loads
    // the real ones.
    assetBaseUrl: 'https://assets.tahatime.com',
    debugHooks: true,
    /** Never report from the suite — see `CrashReportService`. */
    sentryDsn: '',
    sentryTunnel: '',
    /** No Zosma relay for the suite; see `environment.ts`. */
    worldUrl: '',
    /** No source link until the public repository exists; see `environment.ts`. */
    repositoryUrl: '',
};
