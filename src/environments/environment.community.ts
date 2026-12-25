/**
 * The community build (`ng build --configuration community`,
 * `pnpm run build:community`): the game for anyone building the public
 * repository, fully offline. It talks to no server of ours and to no third
 * party, and `community-build.spec.ts` (e2e) proves it with every host but
 * localhost blocked.
 *
 * - `apiBaseUrl: ''`: no api-time. Nothing is ever requested from it
 *   (`apiConfigured()` in `shared/config/online-features.ts` is the one
 *   read), and every feature that needs it says "online features are not
 *   available in this build" (`online_unavailable.*` in en.json) instead of
 *   trying.
 * - `googleClientId: ''`: no sign-in, so Google's script is never loaded.
 * - `sentryDsn` / `sentryTunnel: ''`: crash reports stay in the console,
 *   and the SDK chunk is never fetched.
 * - `worldUrl: ''`: no Zosma. Parties over P2P still need public signaling
 *   relays, so those stay closed too (`onlineFeaturesAvailable()`).
 * - `assetBaseUrl: '/assets-local'`: sprites, maps, sounds and the rest come
 *   from the same origin. Put a copy of the asset tree in
 *   `apps/pmd-online/assets-local/` (gitignored) and the build serves it
 *   there; see README.md, "Building".
 *
 * Production-shaped otherwise (optimised, logger at ERROR), with no service
 * worker: whoever serves the folder decides its caching.
 */
export const environment = {
    production: true,
    apiBaseUrl: '',
    googleClientId: '',
    assetBaseUrl: '/assets-local',
    debugHooks: false,
    sentryDsn: '',
    sentryTunnel: '',
    worldUrl: '',
    repositoryUrl: '',
    serviceWorker: false,
    /**
     * Where the purchased art packs' files are, with a slash at the end
     * (`shared/config/pack-assets.ts`); empty = the packs are off. Dev reads
     * them from this computer's own pack server. Production stays empty until
     * the owner has put the files on the CDN (`environment.spec.ts`).
     */
    packsUrl: '',
    furnitureConversion: false,
    yardPieces: false,
    // A production build: always the published key (environment.ts says more).
    registryPublicKey: '',
};
