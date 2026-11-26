import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import type { HttpResponse } from '@angular/common/http';
import { SKIP_SESSION_REFRESH } from '@singularity/ngx-auth';
import { Subscription, catchError, defer, from, switchMap, throwError } from 'rxjs';
import type { Observable } from 'rxjs';
import type { PmdApiSession } from './pmd-api';
import { apiConfigured } from './online-features';
import { refusalForStatus, type PmdRefusal, type PmdRequestRefused, type PmdRequestResult, type PmdResponseSchema } from './pmd-request';

/**
 * One api-time call through HttpClient, with `pmdRequest`'s results: the same
 * {@link PmdRequestResult}, the same {@link PmdRefusal} for every way a call
 * can end, the same bound over the whole call. A service moved off
 * `pmdRequest` keeps its refusal handling as it is.
 *
 * `send` makes the request on the context it is handed, and observes the
 * whole response. A call to a route definition is `pmdRoute` (`pmd-route.ts`),
 * which builds `send` from ngx-utils' `callRoute`:
 *
 * ```ts
 * pmdCall(pmdRouteSend(this.http, pmdSave.pmdGetSave, { query: { slot } }), {
 *     schema: SaveShape, timeoutMs: BALANCE.x, session: this.auth,
 * });
 * ```
 *
 * The context always carries ngx-auth's `SKIP_SESSION_REFRESH`, so
 * `authInterceptor` never answers a 401 itself. The session is renewed here,
 * and only when `session` is given, exactly as `pmdApiFetch` renews it: once,
 * then `send` is subscribed once more. That keeps a guest's 401 from
 * refreshing anything, keeps the clock's round trip free of a renewal, and
 * leaves the 401 as `signed-out` when the renewal fails or cannot be reached.
 *
 * Never throws and never rejects. In a build with no server
 * (`apiConfigured()` false) it answers `offline` at once, without calling
 * `send`.
 */

export interface PmdCallOptions<T> {
    /** Checks a 2xx body. Without one, `data` is the body as HttpClient read it, null when there is none. */
    schema?: PmdResponseSchema<T>;
    /** Gives up after this long: the send, the renewal and the retry. From `balance.config.ts`. */
    timeoutMs: number;
    /** Renews the session once on a 401 and retries once. `PmdAuthService` passes itself. */
    session?: PmdApiSession;
    /** The caller's own cancellation. It unsubscribes, which cancels the XHR. */
    signal?: AbortSignal;
}

/** Makes the request on `context`, observing the response (`observe: 'response'`). */
export type PmdCallSend = (context: HttpContext) => Observable<HttpResponse<unknown>>;

export function pmdCall<T = unknown>(send: PmdCallSend, options: PmdCallOptions<T>): Promise<PmdRequestResult<T>> {
    const { schema, timeoutMs, session, signal } = options;
    if (signal?.aborted) return Promise.resolve(unanswered('aborted'));
    // The community build has no server: `send` is never called, so no
    // request is even built (`offlineBuildInterceptor` would refuse it).
    if (!apiConfigured()) return Promise.resolve(unanswered('offline'));
    return new Promise<PmdRequestResult<T>>(resolve => {
        let settled = false;
        const subscription = new Subscription();
        const finish = (result: PmdRequestResult<T>) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            signal?.removeEventListener('abort', cancel);
            // Unsubscribing cancels the XHR, and drops a renewal still out:
            // a late one can no longer resubscribe `send`.
            subscription.unsubscribe();
            resolve(result);
        };
        const cancel = () => finish(unanswered('aborted'));
        const timer = setTimeout(() => finish(unanswered('timeout')), timeoutMs);
        signal?.addEventListener('abort', cancel, { once: true });

        const attempt = () => defer(() => send(new HttpContext().set(SKIP_SESSION_REFRESH, true)));
        const call = attempt().pipe(
            catchError((error: unknown) => {
                if (!session || !(error instanceof HttpErrorResponse) || error.status !== 401) return throwError(() => error);
                // A renewal that rejects is one that failed: the 401 stands.
                return from(session.renewSession().catch(() => false)).pipe(
                    switchMap(renewed => (renewed ? attempt() : throwError(() => error))),
                );
            }),
        );
        // A send that answers synchronously has already closed `subscription`,
        // and adding to a closed one unsubscribes at once.
        subscription.add(call.subscribe({
            next: response => finish(answered(response, schema)),
            error: (error: unknown) => finish(failed(error)),
            complete: () => finish(unanswered('offline')),
        }));
    });
}

function answered<T>(response: HttpResponse<unknown>, schema: PmdResponseSchema<T> | undefined): PmdRequestResult<T> {
    const body = response.body ?? null;
    if (!schema) return { ok: true, status: response.status, data: body as T };
    const checked = schema.safeParse(body);
    if (checked.success) return { ok: true, status: response.status, data: checked.data };
    return { ...refusal('malformed', response.status, body, response.headers), parseError: checked.error };
}

function failed(error: unknown): PmdRequestRefused {
    if (!(error instanceof HttpErrorResponse) || error.status === 0) return unanswered('offline');
    // HttpClient reports a 2xx whose body it could not read as an error.
    if (error.status >= 200 && error.status < 300) {
        return { ...refusal('malformed', error.status, null, error.headers), parseError: 'not JSON' };
    }
    return refusal(refusalForStatus(error.status), error.status, readBody(error.error), error.headers);
}

/** An error body as `pmdRequest` reads one: JSON, or null when it is not. */
function readBody(body: unknown): unknown {
    if (typeof body !== 'string') return body ?? null;
    try {
        return JSON.parse(body) as unknown;
    } catch {
        return null;
    }
}

function refusal(
    kind: PmdRefusal,
    status: number,
    body: unknown,
    headers: PmdRequestRefused['headers'],
): PmdRequestRefused {
    return { ok: false, refusal: kind, status, body, headers, retryAfter: headers?.get('Retry-After') ?? null };
}

function unanswered(kind: PmdRefusal): PmdRequestRefused {
    return { ok: false, refusal: kind, status: null, body: null, headers: null, retryAfter: null };
}
