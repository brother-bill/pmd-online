import { environment } from '../../../../environments/environment';

/**
 * The two halves of every fetch-based api-time call: where it goes and who
 * is asking.
 *
 * Every service that talks to api-time used to rebuild both by hand. They
 * stay on `fetch`: `app.config.ts` registers `provideApiAvailability({
 * monitorFetch: true })`, which wraps `fetch` and counts every request under
 * `environment.apiBaseUrl` towards the API-down banner — the same base this
 * file builds on — and each service's failure handling (null or throw,
 * Retry-After, a 401) is written against a `Response`, not an Observable.
 *
 * Pure on purpose, too. `PmdAuthService` builds its own refresh and
 * current-user URLs with `pmdApiUrl`, so nothing in here may ever inject it
 * — the token stays the caller's to fetch, and with it what a missing token
 * means (null, false, a throw), which differs per service.
 */

/** `path` (leading slash, query included) on api-time's base URL. */
export function pmdApiUrl(path: string): string {
    return `${environment.apiBaseUrl.replace(/\/+$/, '')}${path}`;
}

/** The `Authorization` header for a bearer token. Spread it beside the call's other headers. */
export function bearerHeader(token: string): { Authorization: string } {
    return { Authorization: `Bearer ${token}` };
}

/**
 * {@link bearerHeader} when there is a token, no header when there is not.
 * For a `@Public()` route that a guest may call too, where the token only
 * changes who the server counts the request against.
 */
export function optionalBearerHeader(token: string | null | undefined): Record<string, string> {
    return token ? bearerHeader(token) : {};
}
