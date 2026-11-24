import { pmdApiFetch, type PmdApiSession } from './pmd-api';

/**
 * One api-time request, start to answer: the timeout, the session, the JSON
 * body both ways, the schema and the reading of a refusal (audit PMD-07).
 *
 * Before this, every service that talked to api-time wrapped
 * {@link pmdApiFetch} in its own `AbortController` + `setTimeout` +
 * `res.json().catch(...)` + status ladder, so a fix to one of them (the
 * timeout covering the 401 renewal, say, which only the rescue completion's
 * did) reached one service and not the other twenty-four. Those parts live
 * here now. What a refusal MEANS (a gift withdrawn, a roster full, show the
 * cached listings) stays with the service, which reads it off
 * {@link PmdRequestRefused}.
 *
 * Never throws and never rejects: every way a request can end is a value.
 *
 * Reads that the Post and the Guild Register share go through
 * `PmdReadService`, which is built on this, for its dedupe, cache and shared
 * 429 backoff.
 *
 * A NEW call does not come here: it is a route definition from
 * `@singularity/pmd-contracts` through `pmdRoute` (`pmd-route.ts`), which
 * gives these same results.
 */

/**
 * How a request that did not deliver `data` ended.
 *
 * - `offline`: no answer at all. A network error, DNS, a CORS failure.
 * - `timeout`: no answer within `timeoutMs`. The bound covers the whole
 *   request: the send, the session renewal and retry after a 401, and the
 *   read of the body.
 * - `aborted`: the caller's own `signal` cancelled it.
 * - `signed-out`: a 401 the session could not renew (or no session given).
 * - `rate-limited`: a 429. `retryAfter` carries the header for
 *   `retryAfterDelayMs`.
 * - `unavailable`: a 5xx. The server may or may not have done the work.
 * - `refused`: any other 4xx (or a non-ok answer with no status): the
 *   server's definite no. Its reason is in `body` (`{ code }` on api-time).
 * - `malformed`: a 2xx whose body is not JSON, or fails `schema`. The server
 *   did the work, but this build cannot read what it said.
 */
export type PmdRefusal =
    | 'offline'
    | 'timeout'
    | 'aborted'
    | 'signed-out'
    | 'rate-limited'
    | 'unavailable'
    | 'refused'
    | 'malformed';

/** What a zod schema offers. Anything else with the same `safeParse` will do. */
export interface PmdResponseSchema<T> {
    safeParse(value: unknown): { success: true; data: T } | { success: false; error?: unknown };
}

/**
 * A `parse` function (the shape, or null for "not this shape") as a
 * {@link PmdResponseSchema}, for the callers that check a body by hand.
 */
export function parsedBy<T>(parse: (body: unknown) => T | null): PmdResponseSchema<T> {
    return {
        safeParse: body => {
            const data = parse(body);
            return data === null ? { success: false } : { success: true, data };
        },
    };
}

export interface PmdRequestOptions<T> {
    /** Leading slash, query included, on api-time's base (`pmdApiUrl`). */
    path: string;
    /** GET unless said otherwise. */
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    /** Sent as JSON with `Content-Type: application/json`. Absent: no body, no header. */
    body?: unknown;
    /** Extra request headers (an `Idempotency-Key`). Never an auth header: the session is cookies. */
    headers?: Record<string, string>;
    /** Checks a 2xx body. Without one, `data` is the parsed JSON, null when there is none. */
    schema?: PmdResponseSchema<T>;
    /** Gives up after this long. Every call names its own bound, from `balance.config.ts`. */
    timeoutMs: number;
    /**
     * Renews the session once on a 401 and retries once (`pmdApiFetch`).
     * `PmdAuthService` passes itself. Absent for a `@Public()` route, or
     * where a renewal would spoil the request (the clock's round trip).
     */
    session?: PmdApiSession;
    /** The caller's own cancellation (a scene left, an account switched). */
    signal?: AbortSignal;
    /** `fetch`'s cache mode (`'no-store'` for a link poll). */
    cache?: RequestCache;
}

export interface PmdRequestOk<T> {
    ok: true;
    status: number;
    data: T;
}

export interface PmdRequestRefused {
    ok: false;
    refusal: PmdRefusal;
    /** The HTTP status, null when the server never answered. */
    status: number | null;
    /** The answer's JSON body (api-time's `{ code, reason }`), null when there was none or it was not JSON. */
    body: unknown;
    /**
     * The answer's headers, null when there was no answer. Only `get` is
     * promised: `pmdRequest` hands over fetch's `Headers`, `pmdCall`
     * HttpClient's `HttpHeaders`.
     */
    headers: { get(name: string): string | null } | null;
    /** `Retry-After` as sent, for `retryAfterDelayMs`; null when absent. */
    retryAfter: string | null;
    /** A `malformed` answer's schema error (zod's issues), for the console. */
    parseError?: unknown;
}

export type PmdRequestResult<T> = PmdRequestOk<T> | PmdRequestRefused;

/** Why a status refused a request. Exported for callers that classify a `Response` of their own. */
export function refusalForStatus(status: number | null | undefined): PmdRefusal {
    if (status === 401) return 'signed-out';
    if (status === 429) return 'rate-limited';
    if (typeof status === 'number' && status >= 500) return 'unavailable';
    return 'refused';
}

export async function pmdRequest<T = unknown>(options: PmdRequestOptions<T>): Promise<PmdRequestResult<T>> {
    const { path, method = 'GET', body, headers, schema, timeoutMs, session, signal, cache } = options;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, timeoutMs);
    const cancel = () => controller.abort();
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) controller.abort();
    const json = body !== undefined;
    const init: RequestInit = {
        method,
        signal: controller.signal,
        ...(json || headers ? { headers: { ...(json ? { 'Content-Type': 'application/json' } : {}), ...headers } } : {}),
        ...(json ? { body: JSON.stringify(body) } : {}),
        ...(cache ? { cache } : {}),
    };
    try {
        // Raced against the abort, not just handed the signal: a renewal
        // after a 401 does not take it, and a body can stall after the
        // headers. Only OUR wait is cancelled; a late renewal can only retry
        // with the aborted signal, which sends nothing.
        const answer = await untilAborted((async () => {
            const res = await pmdApiFetch(path, init, session);
            let parsed: unknown = null;
            let readable = true;
            try {
                parsed = await res.json();
            } catch {
                readable = false;
            }
            return { res, parsed, readable };
        })(), controller.signal);
        const { res, parsed, readable } = answer;
        if (res.ok) {
            if (schema) {
                if (!readable) return { ...refused('malformed', res, null), parseError: 'not JSON' };
                const checked = schema.safeParse(parsed);
                if (checked.success) return { ok: true, status: res.status, data: checked.data };
                return { ...refused('malformed', res, parsed), parseError: checked.error };
            }
            return { ok: true, status: res.status, data: parsed as T };
        }
        return refused(refusalForStatus(res.status), res, parsed);
    } catch {
        const refusal: PmdRefusal = timedOut ? 'timeout' : signal?.aborted ? 'aborted' : 'offline';
        return { ok: false, refusal, status: null, body: null, headers: null, retryAfter: null };
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
    }
}

function refused(refusal: PmdRefusal, res: Response, body: unknown): PmdRequestRefused {
    // A hand-made answer (a spec's stub) may carry no headers.
    const headers = (res.headers as Headers | undefined) ?? null;
    return {
        ok: false,
        refusal,
        status: typeof res.status === 'number' ? res.status : null,
        body,
        headers,
        retryAfter: headers?.get('Retry-After') ?? null,
    };
}

/** `work`, or a rejection the moment `signal` aborts, whichever comes first. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
    if (signal.aborted) {
        work.catch(() => undefined);
        return Promise.reject(signal.reason);
    }
    return new Promise<T>((resolve, reject) => {
        const abort = () => reject(signal.reason);
        signal.addEventListener('abort', abort, { once: true });
        work.then(value => {
            signal.removeEventListener('abort', abort);
            resolve(value);
        }, (error: unknown) => {
            signal.removeEventListener('abort', abort);
            reject(error);
        });
    });
}
