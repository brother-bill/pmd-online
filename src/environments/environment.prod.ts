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
     * The public DSN of the `pmd-online` Sentry project (org tahatime-llc,
     * created 2026-09-28) — public by design, like `googleClientId`. The SDK
     * is bundled and loaded on the first report only, initialised errors-only
     * — see `CrashReportService`.
     */
    sentryDsn: 'https://8ca24e97f68771e611cbfb693075489c@o4510095783886848.ingest.us.sentry.io/4512166797377536',
    /**
     * Where the SDK posts its envelopes instead of `*.ingest.sentry.io`, which
     * ad blockers block: api-time's tunnel, on this origin through the same
     * `/api` proxy as every other call. It forwards an envelope only when the
     * envelope's DSN is the one above. See `environment.ts`.
     */
    sentryTunnel: '/api/pmd/issues',
    /**
     * The Zosma relay (doc 50 §7.3), launched 2026-09-30, open to every
     * signed-in player. Who may join is api-time's `pmd.world.open` flag; the
     * server's `WORLD_OPEN=false` is the kill switch. See `environment.ts`.
     */
    worldUrl: 'wss://world.pmd-online.com',
    /**
     * Settings → Credits links here. Empty until the public repository
     * exists, which hides the link; see `environment.ts`.
     */
    repositoryUrl: '',
    serviceWorker: true,
    /**
     * Where the purchased art packs' files are, with a slash at the end
     * (`shared/config/pack-assets.ts`); empty = the packs are off. Dev reads
     * them from this computer's own pack server. The files must be on the CDN
     * before a build with this address ships. A changed set of files gets a
     * folder of its own (`v2`), so no cached copy is ever stale.
     */
    packsUrl: 'https://assets.tahatime.com/packs/v1/',
    /**
     * Turn the furniture players own into the packs' (`furniture-swaps.config.ts`; owner's yes, 2026-12-23).
     * It does nothing until `packsUrl` is set, for what players are given would have no art before.
     */
    furnitureConversion: true,
    yardPieces: true,
    // Always the published PMD_REGISTRY_PUBLIC_KEY: a production build never
    // reads this (registryPublicKeyFor), and environment.spec.ts keeps it empty.
    registryPublicKey: '',
};
