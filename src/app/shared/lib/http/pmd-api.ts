import { apiBase, apiConfigured, OnlineFeaturesUnavailableError } from './online-features';

/**
 * Every fetch-based api-time call: where it goes, and that it goes with the
 * player's session cookies.
 *
 * They stay on `fetch`: `app.config.ts` registers `provideApiAvailability({
 * monitorFetch: true })`, which wraps `fetch` and counts every request under
 * `environment.apiBaseUrl` towards the API-down banner — the same base this
 * file builds on — and each service's failure handling (null or throw,
 * Retry-After, a 401) is written against a `Response`, not an Observable.
 * HttpClient requests get the same session from ngx-auth's `authInterceptor`.
 *
 * The session is cookies (owner, 2026-11-10, LIB-05): httpOnly, set and
 * renewed by api-time, never read by this app. So no call here attaches an
 * auth header, and none may: there is no token to put in one
 * (`cookie-session.spec.ts`).
 *
 * Pure on purpose. `PmdAuthService` passes itself in as the
 * {@link PmdApiSession}, so nothing in here injects it.
 */

/**
 * `path` (leading slash, query included) on api-time's base URL. In a build
 * with no server that base is `NO_API_BASE` (`online-features.ts`), which
 * nothing ever fetches.
 */
export function pmdApiUrl(path: string): string {
    return `${apiBase().replace(/\/+$/, '')}${path}`;
}

/**
 * What {@link pmdApiFetch} asks when api-time refuses a request with a 401:
 * renew the session cookies, true when that worked and the request is worth
 * one retry. `PmdAuthService` is the one implementation.
 */
export interface PmdApiSession {
    renewSession(): Promise<boolean>;
}

/**
 * `fetch(pmdApiUrl(path), init)` with the session cookies
 * (`credentials: 'include'`, whatever `init` says).
 *
 * With a `session`, a 401 is answered the way `authInterceptor` answers one:
 * the session is renewed once and the request retried once. The access
 * cookie lives 15 minutes and a sleeping tab's renewal timer does not run,
 * so the first request after a wake would otherwise read as signed out.
 * When the renewal fails, the 401 is what the caller gets. Without a
 * `session` (a public route, which never answers 401) it is one plain request.
 *
 * `init.body` is sent twice on a retry, so it must be a string, FormData or
 * the like, never a stream.
 *
 * In a build with no server (`apiConfigured()` false) it rejects with
 * `OnlineFeaturesUnavailableError` and sends nothing.
 */
export async function pmdApiFetch(path: string, init: RequestInit = {}, session?: PmdApiSession): Promise<Response> {
    const url = pmdApiUrl(path);
    // The community build has no server: refuse here, before the network,
    // the way an unreachable server would (`pmdRequest` reads it `offline`).
    if (!apiConfigured()) throw new OnlineFeaturesUnavailableError(url);
    const send = () => fetch(url, { ...init, credentials: 'include' });
    const res = await send();
    if (res.status !== 401 || !session) return res;
    return (await session.renewSession()) ? send() : res;
}
