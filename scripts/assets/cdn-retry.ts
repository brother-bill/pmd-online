/**
 * The one retry policy for a script that asks the asset tree whether a file
 * is there.
 *
 * Why. Our CDN has (or is about to have) a per-IP rate-limiting rule (#5421):
 * past the limit, Cloudflare answers 429 and blocks that IP for 10 s. The
 * validators used to retry for ~1.5 s and then read whatever they got as
 * "missing", so a 429 failed CI with a false miss, and `sync:sprite-coverage`
 * would have written it into `sprite-coverage.ts` (the 2026-12-14 request-rate
 * record, "Which tools need to back off").
 *
 * The policy, per request:
 *
 * - **2xx** is the file.
 * - **429** is not an answer about the file. The client waits out the block:
 *   `Retry-After` (seconds or an HTTP date), never less than
 *   `rateLimitWaitMs` (10 s) and never more than `maxRateLimitWaitMs`, and asks
 *   again, up to `rateLimitRetries` times. The wait is SHARED by every request
 *   made through the same client, so a sweep stops sending while the block
 *   lasts instead of renewing it from every worker. A 429 that outlasts the
 *   budget ends as `rate-limited`, which a caller reports as "not checked",
 *   never as missing.
 * - **408, 409 and 5xx**, or a network error (status 0), are transient: the
 *   short backoff (`backoffMs` × attempt) up to `attempts` tries, then
 *   `no-answer`. The CDN gives a 409 at random under a sweep.
 * - **Any other 4xx** (a 404, say) is an answer. With `confirmMisses` (the
 *   default) it is asked again on the same short backoff and counts only when
 *   it repeats: on 2026-07-22 a tileset on the CDN since April 404'd one run.
 *   It ends as `absent`, the one kind a caller may call missing.
 *
 * Plain TypeScript (no enums, no parameter properties): `sync-sprite-coverage`
 * runs under `--experimental-strip-types`.
 */

/** What the client reads off a response. `fetch`'s `Response` is one. */
export interface CdnResponse {
    ok: boolean;
    status: number;
    headers?: { get(name: string): string | null };
}

export interface CdnRequestInit {
    method: 'GET' | 'HEAD';
    signal?: AbortSignal;
}

export type CdnFetch<R extends CdnResponse> = (url: string, init: CdnRequestInit) => Promise<R>;

export interface CdnRetryPolicy {
    /** Tries for a transient failure, or a miss being confirmed (the first included). */
    attempts: number;
    /** The short backoff: the wait before try n+1 is `backoffMs * n`. */
    backoffMs: number;
    /** The least a 429 waits, whatever `Retry-After` says: Cloudflare's block lasts 10 s. */
    rateLimitWaitMs: number;
    /** The most one 429 waits, so a wild `Retry-After` cannot park a run. */
    maxRateLimitWaitMs: number;
    /** How many times one request waits out a 429 before it ends as `rate-limited`. */
    rateLimitRetries: number;
    /** Ask a 4xx again before it counts (validators); false takes the first one. */
    confirmMisses: boolean;
    /** Per-try timeout, 0 for none. */
    timeoutMs: number;
}

export const CDN_RETRY: Readonly<CdnRetryPolicy> = {
    attempts: 3,
    backoffMs: 500,
    rateLimitWaitMs: 10_000,
    maxRateLimitWaitMs: 60_000,
    rateLimitRetries: 6,
    confirmMisses: true,
    timeoutMs: 0,
};

export type CdnAnswer<R> =
    /** The tree served it. */
    | { kind: 'ok'; status: number; response: R }
    /** The tree said it does not have it (a 4xx other than 408, 409 or 429), every time it was asked. */
    | { kind: 'absent'; status: number }
    /** Still 429 after every wait. Says nothing about the file. */
    | { kind: 'rate-limited'; status: 429 }
    /** 408, 409, 5xx or a network error (status 0) on every try. Says nothing about the file either. */
    | { kind: 'no-answer'; status: number };

export interface CdnClientDeps<R extends CdnResponse> {
    fetch: CdnFetch<R>;
    sleep: (ms: number) => Promise<void>;
    /** Epoch ms; reads an HTTP-date `Retry-After` and the shared pause. */
    now: () => number;
    /** One line when a 429 starts a pause (stderr in the scripts). */
    log: (line: string) => void;
}

export interface CdnClient<R extends CdnResponse> {
    request(url: string, method?: 'GET' | 'HEAD'): Promise<CdnAnswer<R>>;
}

/**
 * `Retry-After` in ms from `nowMs`, or null when it is missing or unreadable.
 * Seconds (`"10"`) or an HTTP date; a date in the past is 0.
 */
export function parseRetryAfter(value: string | null | undefined, nowMs: number): number | null {
    const text = value?.trim();
    if (!text) return null;
    if (/^\d+$/.test(text)) return Number(text) * 1000;
    // A number that is not delta-seconds (`-5`, `1.5`) is not a date either, whatever Date.parse makes of it.
    if (/^[-+.\d]+$/.test(text)) return null;
    const at = Date.parse(text);
    if (Number.isNaN(at)) return null;
    return Math.max(0, at - nowMs);
}

/** How long a 429 pauses: `Retry-After` held to [rateLimitWaitMs, maxRateLimitWaitMs]. */
export function rateLimitPauseMs(retryAfterMs: number | null, policy: Pick<CdnRetryPolicy, 'rateLimitWaitMs' | 'maxRateLimitWaitMs'> = CDN_RETRY): number {
    const wanted = retryAfterMs ?? policy.rateLimitWaitMs;
    return Math.min(policy.maxRateLimitWaitMs, Math.max(policy.rateLimitWaitMs, wanted));
}

/** A status that says nothing about the file: ask again after the short backoff. */
export function isTransientStatus(status: number): boolean {
    return status === 0 || status === 408 || status === 409 || status >= 500;
}

/** The answer as a report reads it: the status, or why there is none. */
export function describeAnswer(answer: CdnAnswer<unknown>): string {
    switch (answer.kind) {
        case 'ok':
        case 'absent':
            return String(answer.status);
        case 'rate-limited':
            return 'not checked: rate-limited (429), not a miss';
        case 'no-answer':
            return answer.status ? `not checked: ${answer.status} on every try` : 'not checked: no answer';
    }
}

/** True for the answers that say nothing about the file. */
export function isUnchecked(answer: CdnAnswer<unknown>): answer is Extract<CdnAnswer<unknown>, { kind: 'rate-limited' | 'no-answer' }> {
    return answer.kind === 'rate-limited' || answer.kind === 'no-answer';
}

export function createCdnClient<R extends CdnResponse>(deps: CdnClientDeps<R>, overrides: Partial<CdnRetryPolicy> = {}): CdnClient<R> {
    const policy: CdnRetryPolicy = { ...CDN_RETRY, ...overrides };
    /** Epoch ms until which no request through this client is sent. */
    let pausedUntil = 0;

    async function waitOutPause(): Promise<void> {
        // A loop: another request may lengthen the pause while this one sleeps.
        for (let wait = pausedUntil - deps.now(); wait > 0; wait = pausedUntil - deps.now()) {
            await deps.sleep(wait);
        }
    }

    function pauseFor(response: R, url: string): void {
        const pauseMs = rateLimitPauseMs(parseRetryAfter(response.headers?.get('retry-after'), deps.now()), policy);
        const until = deps.now() + pauseMs;
        if (until <= pausedUntil) return;
        // Log only a pause that starts, not every request that joins one.
        if (pausedUntil <= deps.now()) deps.log(`CDN rate limit (429 on ${url}): pausing ${Math.ceil(pauseMs / 1000)} s; a 429 is never read as missing`);
        pausedUntil = until;
    }

    async function request(url: string, method: 'GET' | 'HEAD' = 'HEAD'): Promise<CdnAnswer<R>> {
        let tries = 0;
        let rateLimited = 0;
        let lastStatus = 0;
        for (;;) {
            await waitOutPause();
            let response: R | null = null;
            try {
                const init: CdnRequestInit = { method };
                if (policy.timeoutMs > 0) init.signal = AbortSignal.timeout(policy.timeoutMs);
                response = await deps.fetch(url, init);
            } catch {
                response = null;
            }
            const status = response?.status ?? 0;
            if (response && response.ok) return { kind: 'ok', status, response };

            if (response && status === 429) {
                rateLimited++;
                if (rateLimited > policy.rateLimitRetries) return { kind: 'rate-limited', status: 429 };
                pauseFor(response, url);
                continue;
            }

            tries++;
            lastStatus = status;
            const transient = isTransientStatus(status);
            if (!transient && !policy.confirmMisses) return { kind: 'absent', status };
            if (tries >= policy.attempts) return transient ? { kind: 'no-answer', status: lastStatus } : { kind: 'absent', status };
            await deps.sleep(policy.backoffMs * tries);
        }
    }

    return { request };
}

/** The client over the real `fetch`, timers and clock, logging to stderr. */
export function defaultCdnClient(overrides: Partial<CdnRetryPolicy> = {}): CdnClient<Response> {
    return createCdnClient<Response>(
        {
            fetch: (url, init) => fetch(url, init),
            sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
            now: () => Date.now(),
            log: line => console.error(line),
        },
        overrides,
    );
}
