/**
 * The environment the Playwright suite is built against (`ng build
 * --configuration e2e`, served statically on 4201 by `pnpm run e2e:serve`).
 *
 * It is the DEV environment plus `debugHooks`, and that combination is the
 * whole point:
 *
 * - `production: false` leaves the logger at DEBUG, so the console a spec
 *   reads is the console it read under `ng serve`.
 * - `debugHooks: true` re-opens the gate an optimised build closes —
 *   `__pmdTestApi` — which is `isDevMode()`-gated and would otherwise need
 *   the dev flag on every URL. See `environment.ts` for why the flag was
 *   the wrong lever. (The F3 Dev tools hub wants `?dev` in this build.)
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
    // The CDN's files on this origin, not the CDN itself (epic 77: the CDN is
    // to refuse any Origin but pmd-online.com, and a browser on localhost
    // sends one on every fetch and XHR). Same path as the dev and community
    // builds. The suite answers it from its disk mirror of the CDN
    // (e2e/helpers/asset-mirror.ts), and `pnpm run e2e:serve` from the CDN
    // itself (scripts/lib/asset-proxy.mjs), both fetched by Node with no
    // Origin, so a spec that loads sprites still loads the real ones.
    assetBaseUrl: '/assets-local',
    debugHooks: true,
    /** Never report from the suite — see `CrashReportService`. */
    sentryDsn: '',
    sentryTunnel: '',
    /** No Zosma relay for the suite; see `environment.ts`. */
    worldUrl: '',
    /** No source link until the public repository exists; see `environment.ts`. */
    repositoryUrl: '',
    serviceWorker: false,
    /**
     * Where the purchased art packs' files are, with a slash at the end
     * (`shared/config/pack-assets.ts`); empty = the packs are off. Dev reads
     * them from this computer's own pack server. Production stays empty until
     * the owner has put the files on the CDN (`environment.spec.ts`).
     */
    packsUrl: '/assets-local/packs/v1/',
    furnitureConversion: false,
    yardPieces: true,
    // The published key; dojo-seal.spec.ts hands over its own per-run key
    // through __pmdTestApi.useRegistryKey (environment.ts says more).
    registryPublicKey: '',
};
