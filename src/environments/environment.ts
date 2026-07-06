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
};
