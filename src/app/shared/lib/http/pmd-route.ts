import type { HttpClient } from '@angular/common/http';
import { callRoute } from '@singularity/ngx-utils';
import type { CallableRoute, CallRouteInput } from '@singularity/ngx-utils';
import type { z } from 'zod';
import { apiBase } from './online-features';
import { pmdCall, type PmdCallOptions, type PmdCallSend } from './pmd-call';
import type { PmdRequestResult } from './pmd-request';

/**
 * One api-time call to a typed route definition: the PMD routes in
 * `@singularity/pmd-contracts` (`pmdSave.pmdGetSave`), the auth routes in
 * `@singularity/auth-contract`. The request is ngx-utils' `callRoute` (the
 * path template filled, the route's own query keys, a JSON body only where
 * the route has one) and everything after it is {@link pmdCall}'s: the same
 * {@link PmdRequestResult}, the same refusals, the same bound over the whole
 * call and the same single session renewal on a 401.
 *
 * ```ts
 * private readonly http = inject(HttpClient);
 *
 * pmdRoute(pmdSave.pmdGetSave, { query: { slot } }, {
 *     http: this.http, schema: SaveShape, timeoutMs: BALANCE.x, session: this.auth,
 * });
 * ```
 *
 * `input` is the route's wire form (`PmdRouteInput`), so TypeScript holds a
 * caller to the route's params, query and body. A route that declares
 * request headers (`Idempotency-Key`) takes them as `headers`, typed from
 * the route the same way. The response is still checked by `schema` when
 * one is given, never by the route's declared body: the route describes what
 * api-time sends, the schema what this caller reads.
 *
 * Every request goes with credentials (the session cookies), as the
 * generated client's did before it. In a build with no server the call answers `offline` without
 * building a request, as `pmdCall` does.
 */

/** The request headers route `R` declares, in their wire form; nothing for a route with none. */
export type PmdRouteHeaders<R> = R extends { readonly headers: infer H extends z.ZodType } ? z.input<H> : never;

/**
 * Route `R`'s params, query and body in their wire form: `CallRouteInput`
 * without its `headers`, which a caller gives beside the base (as
 * {@link PmdRouteRequest}'s `headers`) and `callRoute` sends.
 */
export type PmdRouteInput<R extends CallableRoute> = Omit<CallRouteInput<R>, 'headers'>;

/** Where and how {@link pmdRouteSend} sends: the base, and the route's declared headers. */
export type PmdRouteRequest<R> = {
    /** Prefixed to the route's path. Defaults to `apiBase()`, api-time's base in this build. */
    baseUrl?: string;
} & ([PmdRouteHeaders<R>] extends [never]
    ? { headers?: never }
    : { /** The route's declared request headers (`Idempotency-Key`). */ headers: PmdRouteHeaders<R> });

export type PmdRouteOptions<R, T> = PmdCallOptions<T> & PmdRouteRequest<R> & {
    /** The app's HttpClient (`inject(HttpClient)`), so the interceptors run. */
    http: HttpClient;
};

export function pmdRoute<R extends CallableRoute, T = unknown>(
    route: R,
    input: PmdRouteInput<R>,
    options: PmdRouteOptions<R, T>,
): Promise<PmdRequestResult<T>> {
    const { http, baseUrl, headers, ...call } = options;
    return pmdCall<T>(routeSend(http, route, input, baseUrl, headers), call);
}

/**
 * The `send` {@link pmdRoute} hands `pmdCall`, for a caller that passes one
 * on itself (`PmdReadService.read`, a service that runs several routes
 * through one refusal handler): `route` with `input`, through `http`, on the
 * context `pmdCall` gives it.
 */
export function pmdRouteSend<R extends CallableRoute>(
    http: HttpClient,
    route: R,
    input: PmdRouteInput<R>,
    ...[request]: [PmdRouteHeaders<R>] extends [never] ? [request?: PmdRouteRequest<R>] : [request: PmdRouteRequest<R>]
): PmdCallSend {
    return routeSend(http, route, input, request?.baseUrl, request?.headers);
}

function routeSend<R extends CallableRoute>(
    http: HttpClient,
    route: R,
    input: PmdRouteInput<R>,
    baseUrl: string = apiBase(),
    headers?: unknown,
): PmdCallSend {
    const client = apiTimeClient(http);
    // The route's own headers ride in callRoute's input; `PmdRouteRequest` already held the caller to them.
    const request = (headers === undefined ? input : { ...input, headers }) as CallRouteInput<R>;
    return context => callRoute(client, route, request, { context, baseUrl });
}

/**
 * `http` as api-time is called: with credentials (the session cookies, as
 * the generated client sent them and as `pmdApiFetch` sends them, whether or
 * not `authInterceptor` is in the chain). ngx-utils' `callRoute` sends a
 * route's params, query, declared headers and body but not the credentials
 * mode, and sends through `HttpClient.request` alone, so it is added there.
 */
function apiTimeClient(http: HttpClient): HttpClient {
    const request = (method: string, url: string, options: object = {}) =>
        http.request(method, url, { ...options, withCredentials: true } as Parameters<HttpClient['request']>[2]);
    return Object.assign(Object.create(http) as HttpClient, { request });
}
