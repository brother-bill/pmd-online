export const environment = {
    production: false,
    apiBaseUrl: '/api', // Use relative path so requests go through nginx proxy on same origin
    // Google web SSO client id (the GOOGLE_SSO_CLIENT_ID api-time verifies
    // against). Public value, safe in the bundle; empty = sign-in disabled.
    googleClientId: '628853327774-m50erh7j1e3d6kt6ev4kpdbgjj6huka8.apps.googleusercontent.com',
    // Dev reads assets from a folder on this machine (owner, 2026-12-03),
    // served on this same path by `pnpm dev` (scripts/dev.mjs): the
    // `assets-local/` folder or `PMD_ASSETS_DIR`, the same path the community
    // build uses. It replaced the 2026-07-05 choice of the production CDN, so
    // nobody running the repository loads from the project's CDN by default.
    // `?assets=https://assets.tahatime.com` still borrows the CDN
    // (docs/asset-cdn.md), until it stops answering other origins.
    assetBaseUrl: '/assets-local',
    /**
     * Install the debug hooks (`__pmdTestApi`) without the dev flag.
     *
     * Only the `e2e` build configuration sets this. A dev build does not need
     * it — `isDevMode()` already opens the same gates — and a production build
     * must never carry it, which `environment.spec.ts` asserts.
     *
     * It exists because the e2e suite is served from an OPTIMISED build, and
     * an optimised build is `ngDevMode: false` by construction (the builder
     * defines it, and its own comment forbids defining it back to true). The
     * alternative — putting `?dev` (or its alias `?debug`) on every spec URL
     * — would have opened the Dev tools gate (the hub, its hotkeys, the
     * Colosseum preview). The suite is supposed to play like a player, so
     * this flag turns on the hooks and nothing else.
     */
    debugHooks: false,
    /**
     * The Sentry project's public DSN; empty = reports go to the console only
     * and the SDK chunk is never fetched. Loaded on the first report, never at
     * boot — see `CrashReportService`. Dev and e2e stay empty
     * (`environment.spec.ts`).
     */
    sentryDsn: '',
    /**
     * A same-origin path the SDK posts reports to instead of Sentry's ingest
     * host (Sentry's `tunnel` option); the server behind it forwards each
     * envelope to the one project `sentryDsn` names. Empty = straight to
     * Sentry, which every common ad-block list blocks. Only read when
     * `sentryDsn` is set.
     */
    sentryTunnel: '',
    /**
     * The Zosma world relay (doc 50 §7.3), e.g. `wss://world.pmd-online.com`;
     * its directory (`GET /worlds`) is the same host over https. Empty means
     * no world at all: no Zosma row, and `joinWorld` opens nothing. Empty in
     * every build until the launch PR sets it in prod (`environment.spec.ts`).
     */
    worldUrl: '',
    /**
     * The game's public source repository, linked from Settings → Credits.
     * Empty = no link at all (the screen still credits everyone), which is
     * every build until the public repository exists. Must be https when set
     * (`environment.spec.ts`).
     */
    repositoryUrl: '',
    /**
     * Register the service worker (`ngsw-config.json`, the offline app shell:
     * returning players boot from local cache even when the CDN is slow).
     * Only the production build carries the worker at all (angular.json's
     * `serviceWorker`); dev would serve stale code from it between edits,
     * and the e2e suite must boot what it just built. `environment.spec.ts`
     * pins all three.
     */
    serviceWorker: false,
    /**
     * Where the purchased art packs' files are, with a slash at the end
     * (`shared/config/pack-assets.ts`); empty = the packs are off. Dev reads
     * them from this computer's own pack server. Production stays empty until
     * the owner has put the files on the CDN (`environment.spec.ts`).
     */
    packsUrl: 'http://localhost:8098/',
    /** Turn the furniture players own into the packs' (`furniture-swaps.config.ts`). Production's is on; here Dev tools can switch it on. */
    furnitureConversion: false,
    /** The yard furnished with the packs' pieces. Production's stays off until whoever visits a camp is shown them too (#7720); there, and wherever the packs are, Dev tools can switch it on. */
    yardPieces: true,
    /**
     * The public half of the key a LOCAL api-time signs attestations with
     * (base64 of the raw 32 bytes); empty = the published
     * `PMD_REGISTRY_PUBLIC_KEY`, which only the production server signs with.
     * Read by `REGISTRY_ATTESTATION_PUBLIC_KEY` through `registryPublicKeyFor`,
     * and never in a production build, which always takes the published key.
     *
     * A local api-time signs with an ephemeral key that dies with the
     * process: it refuses to boot with a `PMD_REGISTRY_PRIVATE_KEY` that is
     * not the published key's private half (api-time's
     * `RegistryKeyService`, rule 2). So against it every attestation, and so
     * every Spar seat, is refused as bad-signature. To spar locally, put that
     * process's public half (base64 of the raw 32 bytes) here, in your
     * working copy only (`environment.spec.ts` keeps the committed value
     * empty), or hand it over at run time in a dev build with
     * `__pmdTestApi.useRegistryKey(key)`, which lasts until a reload. Either
     * way it has to be read again after every api-time restart.
     *
     * The e2e build leaves it empty too: `dojo-seal.spec.ts` hands its
     * per-run key over through `__pmdTestApi.useRegistryKey`.
     */
    registryPublicKey: '',
};
