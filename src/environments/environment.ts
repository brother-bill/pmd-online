export const environment = {
    production: false,
    apiBaseUrl: '/api', // Use relative path so requests go through nginx proxy on same origin
    // Google web SSO client id (the GOOGLE_SSO_CLIENT_ID api-time verifies
    // against). Public value, safe in the bundle; empty = sign-in disabled.
    googleClientId: '628853327774-m50erh7j1e3d6kt6ev4kpdbgjj6huka8.apps.googleusercontent.com',
    // Dev uses the prod R2 CDN (decision 2026-07-05): one canonical asset
    // origin, so dev always exercises prod image serving. Requires the CDN's
    // CORS to allow dev origins — see STATUS.md "needs the user".
    assetBaseUrl: 'https://assets.tahatime.com',
    /**
     * What this build calls itself, stamped onto every unlock-ledger row
     * (owner 2026-09-21) so an operator triaging a flag can ask "which build
     * granted this?" before asking anything about the player.
     *
     * Hand-maintained for now, and deliberately so: the alternative — a hash
     * the CI stamps in — needs a build step nothing here has, and a version
     * that lies about which code ran is worse than a coarse one that does not.
     * Bump it when a release changes anything a grant path does.
     */
    clientVersion: 'pmd-0.0.1',
};
