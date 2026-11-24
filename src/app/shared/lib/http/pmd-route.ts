import { HttpHeaders } from '@angular/common/http';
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
 * `input` is the route's wire form (`CallRouteInput`), so TypeScript holds a
 * caller to the route's params, query and body. A route that declares
 * request headers (`Idempotency-Key`) takes them as `headers`, typed from
 * the route the same way. The response is still checked by `schema` when
 * one is given, never by the route's declared body: the route describes what
 * api-time sends, the schema what this caller reads.
 *
 * Every request goes with credentials (the session cookies), as the
 * generated client's did. In a build with no server the call answers `offline` without
 * building a request, as `pmdCall` does.
 */

/** The request headers route `R` declares, in their wire form; nothing for a route with none. */
export type PmdRouteHeaders<R> = R extends { readonly headers: infer H extends z.ZodType } ? z.input<H> : never;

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
    input: CallRouteInput<R>,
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
    input: CallRouteInput<R>,
    ...[request]: [PmdRouteHeaders<R>] extends [never] ? [request?: PmdRouteRequest<R>] : [request: PmdRouteRequest<R>]
): PmdCallSend {
    return routeSend(http, route, input, request?.baseUrl, request?.headers);
}

function routeSend<R extends CallableRoute>(
    http: HttpClient,
    route: R,
    input: CallRouteInput<R>,
    baseUrl: string = apiBase(),
    headers?: unknown,
): PmdCallSend {
    const client = apiTimeClient(http, (headers ?? {}) as Readonly<Record<string, string>>);
    return context => callRoute(client, route, input, { context, baseUrl });
}

/**
 * `http` as api-time is called: with credentials (the session cookies, as
 * the generated client sent them and as `pmdApiFetch` sends them, whether or
 * not `authInterceptor` is in the chain), and with `headers` on the request.
 * ngx-utils' `callRoute` reads a route's params, query and body but not its
 * declared request headers or the credentials mode, and sends through
 * `HttpClient.request` alone, so both are added there. Narrow this to the
 * credentials once `callRoute` takes headers.
 */
function apiTimeClient(http: HttpClient, headers: Readonly<Record<string, string>>): HttpClient {
    const request = (method: string, url: string, options: { headers?: HttpHeaders } = {}) => {
        let merged = options.headers ?? new HttpHeaders();
        for (const [name, value] of Object.entries(headers)) merged = merged.set(name, value);
        return http.request(method, url, { ...options, headers: merged, withCredentials: true } as Parameters<HttpClient['request']>[2]);
    };
    return Object.assign(Object.create(http) as HttpClient, { request });
}
