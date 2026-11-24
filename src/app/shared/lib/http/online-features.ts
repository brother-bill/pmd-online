import { HttpErrorResponse } from '@angular/common/http';
import type { HttpInterceptorFn } from '@angular/common/http';
import { InjectionToken } from '@angular/core';
import { throwError } from 'rxjs';
import { environment } from '../../../../environments/environment';

/**
 * Whether this build has a server at all (the community build,
 * `environment.community.ts`, has none).
 *
 * `environment.apiBaseUrl` is api-time's base, `/api` in every build of ours.
 * Empty means there is no api-time behind this build: nothing may be asked of
 * it, and every feature that needs it (sign-in, cloud saves, friends, the
 * market, rescues, the daily board, patch notes, transfers, the Minecraft
 * link, issue reports, parties, Zosma) says so with `online_unavailable.*`
 * instead of trying. This is the one read of that fact; nothing compares
 * `apiBaseUrl` itself.
 */
export function apiConfigured(base: string = environment.apiBaseUrl): boolean {
    return base.trim() !== '';
}

/**
 * What stands in for api-time's base when there is none: a same-origin path
 * no request ever reaches. `apiBase()` hands it to everything that builds an
 * API URL (`pmdRoute`, the generated client, `pmdApiUrl`, the availability
 * and health monitors), so an API URL still looks like one, and both ways out refuse it
 * before the network: `offlineBuildInterceptor` for HttpClient,
 * `pmdApiFetch` for fetch.
 *
 * An empty base is not left as it is because the monitors would read it as
 * "every same-origin URL is the API" (`''` prefixes every path), and a
 * relative `/pmd/save` would go to the static host as a real request.
 */
export const NO_API_BASE = '/no-api';

/** api-time's base, or {@link NO_API_BASE} in a build with no server. */
export function apiBase(base: string = environment.apiBaseUrl): string {
    return apiConfigured(base) ? base : NO_API_BASE;
}

/** Whether `url` is under {@link NO_API_BASE} (relative or absolute, same origin). */
export function isNoApiUrl(url: string): boolean {
    const origin = typeof window === 'undefined' ? 'http://localhost' : window.location.origin;
    try {
        const target = new URL(url, origin);
        return target.origin === origin && (target.pathname === NO_API_BASE || target.pathname.startsWith(`${NO_API_BASE}/`));
    } catch {
        return false;
    }
}

/**
 * The online features, as a service reads them: true in every build with a
 * server. A spec provides `false` to see the community build.
 */
export const ONLINE_FEATURES = new InjectionToken<boolean>('ONLINE_FEATURES', {
    providedIn: 'root',
    factory: () => apiConfigured(),
});

/** What `pmdApiFetch` rejects with in a build with no server: nothing was sent. */
export class OnlineFeaturesUnavailableError extends Error {
    constructor(readonly url: string) {
        super(`online features are not available in this build (no request to ${url})`);
        this.name = 'OnlineFeaturesUnavailableError';
    }
}

/**
 * Refuses an HttpClient request under {@link NO_API_BASE} without sending it:
 * the status-0 error a request with no answer gets, which `pmdCall` reads as
 * `offline`. First in the chain, so nothing after it (the session refresh,
 * the monitors) sees the request either. In a build with a server no URL is
 * under that base, and every request passes straight through.
 */
export const offlineBuildInterceptor: HttpInterceptorFn = (request, next) => {
    if (!isNoApiUrl(request.url)) return next(request);
    return throwError(() => new HttpErrorResponse({
        url: request.url,
        status: 0,
        statusText: 'online features are not available in this build',
    }));
};
