export const environment = {
    apiBaseUrl: '/api', // Use relative path so requests go through nginx proxy on same origin
    // Google web SSO client id (the GOOGLE_SSO_CLIENT_ID api-time verifies
    // against). Public value, safe in the bundle; empty = sign-in disabled.
    googleClientId: '628853327774-234840ugrhachm6bhciiqsg73eoqu7ue.apps.googleusercontent.com',
    production: true,
    assetBaseUrl: 'https://assets.tahatime.com',
    /** Never true in a shipped build — see `environment.ts` for the why. */
    debugHooks: false,
    /** Empty until the app has a Sentry project — see `CrashReportService`. */
    sentryLoaderUrl: '',
};
