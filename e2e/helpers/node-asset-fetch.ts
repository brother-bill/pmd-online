import { parseRange } from './asset-mirror-core';
import type { AssetDiskCache, CachedAsset } from './asset-mirror-core';

/**
 * The community spec's assets, fetched by THIS Node process with Node's own
 * `fetch`, never through the browser context.
 *
 * Why not Playwright's `route.fetch`: the community spec's browser is
 * launched so that no host name but localhost resolves, and `route.fetch`
 * goes out through that context, so every CDN fetch was reset (`read
 * ECONNRESET`, 3 runs of 3 under `PMD_E2E_ASSETS=live`, PR 1786). The page
 * must not reach the CDN; the test process fetching on its behalf may.
 *
 * Why a queue (PR 1786, third review): one fetch per request, all at once,
 * with no retry, failed 2 runs of 3 on ordinary files (`fetch failed`,
 * `terminated`, a timeout) while the CDN was healthy. A boot asks for a few
 * hundred files inside a second. So now:
 *
 * - **At most `concurrency` (8) fetches are in flight**; the rest wait their
 *   turn, and two requests for one file share one fetch.
 * - **A fetch that fails is tried again**, up to `retries` (3) more times,
 *   after `backoffMs` (0.5s, 1.5s, 4s): a network error, a timeout, a 5xx,
 *   a 429 or a 408. A 404 (any other 4xx) is the CDN's answer and is never
 *   retried: a missing asset is the content, not a wobble.
 * - **Each attempt has `timeoutMs` (30s)**, the regular mirror's own bound
 *   for a file it has no copy of.
 * - **The regular e2e mirror's disk copy is read first**
 *   (`AssetDiskCache`, `~/.cache/pmd-online-e2e-assets` or
 *   `PMD_E2E_ASSET_CACHE`), under `PMD_E2E_ASSETS=live` too, and every 200
 *   is written back, so a second run fetches nothing it already has. Unlike
 *   the mirror, a copy is not revalidated against the CDN: the spec's
 *   subject is the community build, not the CDN's freshness.
 * - A file that still fails after its retries is written to the spec's
 *   failure list (`AssetFetchFailure`) with every attempt's error, and the
 *   request is aborted, so the spec names it (`describeAssetFailures`).
 *
 * Nothing here imports Playwright, so `src/testing/node-asset-fetch.spec.ts`
 * drives it in the unit suite with a fake fetch (automated agent jobs cannot run
 * Playwright), as `asset-mirror-core.ts` is driven by `asset-mirror.spec.ts`.
 */

/** Node's `fetch`, or a spec's stand-in for it. */
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; signal: AbortSignal }) => Promise<{
    status: number;
    headers: { forEach(callback: (value: string, name: string) => void): void };
    arrayBuffer(): Promise<ArrayBuffer>;
}>;

/** One answer, read whole: what the queue hands back and the cache stores. */
export interface FetchedAsset {
    status: number;
    headers: Record<string, string>;
    body: Buffer;
}

/** The queue's knobs; the defaults are the spec's. */
export interface AssetFetchQueueOptions {
    /** Fetches in flight at once. */
    concurrency?: number;
    /** Tries after the first, for a retryable failure. */
    retries?: number;
    /** The wait before each retry, in order; the last repeats. */
    backoffMs?: readonly number[];
    /** One attempt's bound. */
    timeoutMs?: number;
    fetchImpl?: FetchLike;
    sleep?: (ms: number) => Promise<void>;
}

export const ASSET_FETCH_DEFAULTS = Object.freeze({
    concurrency: 8,
    retries: 3,
    backoffMs: Object.freeze([500, 1_500, 4_000]) as readonly number[],
    timeoutMs: 30_000,
});

/**
 * Response headers that describe the wire copy, not the bytes handed back:
 * Node's `fetch` has already decoded the body, so passing them on would tell
 * the page to decode it again (or expect a different length).
 */
const WIRE_HEADERS = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive']);

/** The response headers a cached copy keeps (the mirror's own set). */
const KEPT_HEADERS = ['content-type', 'etag', 'last-modified'] as const;

/**
 * Request headers that are the browser's to set, name the page's own origin,
 * or would ask for less than the whole file (the queue always fetches it
 * whole, and a Range is answered from the bytes).
 */
const UNFORWARDED_REQUEST_HEADERS = new Set([
    'host', 'connection', 'content-length', 'accept-encoding', 'origin', 'referer', 'cookie',
    'range', 'if-range', 'if-none-match', 'if-modified-since',
]);

/** `headers` without the ones a hop must not carry. */
export function forwardableRequestHeaders(headers: Record<string, string>): Record<string, string> {
    const kept: Record<string, string> = {};
    for (const [name, value] of Object.entries(headers)) {
        if (!UNFORWARDED_REQUEST_HEADERS.has(name.toLowerCase()) && !name.startsWith(':')) kept[name] = value;
    }
    return kept;
}

/** A status worth asking again: the server's trouble, not its answer. */
export function isRetryableStatus(status: number): boolean {
    return status >= 500 || status === 429 || status === 408;
}

/** One attempt: Node's `fetch`, the body read whole, the wire headers dropped. */
export async function fetchOnce(
    url: string,
    options: { headers?: Record<string, string>; timeoutMs: number },
    fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<FetchedAsset> {
    const response = await fetchImpl(url, {
        method: 'GET',
        headers: forwardableRequestHeaders(options.headers ?? {}),
        signal: AbortSignal.timeout(options.timeoutMs),
    });
    const body = Buffer.from(await response.arrayBuffer());
    const headers: Record<string, string> = {};
    response.headers.forEach((value, name) => {
        if (!WIRE_HEADERS.has(name.toLowerCase())) headers[name.toLowerCase()] = value;
    });
    return { status: response.status, headers, body };
}

/** What a file's last failed attempts said, after the queue gave up on it. */
export class AssetFetchError extends Error {
    constructor(readonly url: string, readonly attempts: readonly string[]) {
        super(`${attempts.length} attempt(s): ${attempts.join('; ')}`);
        this.name = 'AssetFetchError';
    }
}

function describeError(error: unknown): string {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

/**
 * The bounded, retrying fetch. `fetch(url)` resolves with the CDN's answer
 * (a 404 included) or rejects with an `AssetFetchError` once the retries are
 * spent. Never more than `concurrency` attempts in flight; a slot is given
 * back during a backoff, so a file waiting to retry holds nobody up.
 */
export class AssetFetchQueue {
    readonly stats = { attempts: 0, retries: 0, maxInFlight: 0 };
    private readonly concurrency: number;
    private readonly retries: number;
    private readonly backoffMs: readonly number[];
    private readonly timeoutMs: number;
    private readonly fetchImpl: FetchLike;
    private readonly sleep: (ms: number) => Promise<void>;
    private inFlight = 0;
    private readonly waiting: (() => void)[] = [];
    private readonly pending = new Map<string, Promise<FetchedAsset>>();

    constructor(options: AssetFetchQueueOptions = {}) {
        this.concurrency = Math.max(1, options.concurrency ?? ASSET_FETCH_DEFAULTS.concurrency);
        this.retries = Math.max(0, options.retries ?? ASSET_FETCH_DEFAULTS.retries);
        this.backoffMs = options.backoffMs ?? ASSET_FETCH_DEFAULTS.backoffMs;
        this.timeoutMs = options.timeoutMs ?? ASSET_FETCH_DEFAULTS.timeoutMs;
        this.fetchImpl = options.fetchImpl ?? (fetch as unknown as FetchLike);
        this.sleep = options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
    }

    /** The CDN's answer for `url`; a second caller for the same URL shares the first's fetch. */
    fetch(url: string, headers: Record<string, string> = {}): Promise<FetchedAsset> {
        let answer = this.pending.get(url);
        if (!answer) {
            answer = this.withRetries(url, headers).finally(() => this.pending.delete(url));
            this.pending.set(url, answer);
        }
        return answer;
    }

    private async withRetries(url: string, headers: Record<string, string>): Promise<FetchedAsset> {
        const attempts: string[] = [];
        for (let attempt = 0; attempt <= this.retries; attempt++) {
            if (attempt > 0) {
                this.stats.retries++;
                await this.sleep(this.backoffMs[Math.min(attempt - 1, this.backoffMs.length - 1)] ?? 0);
            }
            await this.acquire();
            try {
                this.stats.attempts++;
                const answer = await fetchOnce(url, { headers, timeoutMs: this.timeoutMs }, this.fetchImpl);
                if (!isRetryableStatus(answer.status)) return answer;
                attempts.push(`HTTP ${answer.status}`);
            } catch (error) {
                attempts.push(describeError(error));
            } finally {
                this.release();
            }
        }
        throw new AssetFetchError(url, attempts);
    }

    private async acquire(): Promise<void> {
        if (this.inFlight >= this.concurrency) await new Promise<void>(resolve => this.waiting.push(resolve));
        this.inFlight++;
        this.stats.maxInFlight = Math.max(this.stats.maxInFlight, this.inFlight);
    }

    private release(): void {
        this.inFlight--;
        this.waiting.shift()?.();
    }
}

/** What answering needs of Playwright's `Route`. */
export interface FulfillableRoute {
    fulfill(options: { status: number; headers: Record<string, string>; body?: Buffer }): Promise<void>;
    abort(errorCode?: string): Promise<void>;
}

/** What answering needs of the page's request. */
export interface AssetRequest {
    method: string;
    headers: Record<string, string>;
}

/** An asset this process could not fetch for the page. */
export interface AssetFetchFailure {
    url: string;
    error: string;
}

/**
 * The community spec's `/assets-local`: the disk copy when there is one,
 * else the queue's fetch (written to disk on a 200), answered with its
 * status, headers and body (a Range as a 206, a HEAD without a body). A 404
 * is passed through as itself and remembered for the run.
 */
export class CommunityAssetSource {
    readonly stats = { fromDisk: 0, fetched: 0, failed: 0 };
    private readonly refusals = new Map<string, FetchedAsset>();
    private writeFailed = false;

    constructor(
        private readonly queue: AssetFetchQueue,
        private readonly cache: AssetDiskCache | null,
        readonly failures: AssetFetchFailure[] = [],
        private readonly log: (line: string) => void = line => console.warn(line),
    ) {}

    /**
     * Answer `route` with the CDN file `url`. Never throws: an error inside a
     * route handler would surface as the page's, or close the context under
     * the test.
     */
    async answer(route: FulfillableRoute, url: string, request: AssetRequest): Promise<void> {
        let asset: FetchedAsset;
        try {
            asset = await this.resolve(url, request.headers);
        } catch (error) {
            this.stats.failed++;
            this.failures.push({ url, error: describeError(error) });
            await route.abort('failed').catch(() => undefined);
            return;
        }
        await route.fulfill(this.response(asset, request))
            // The page navigated or closed while the file was on its way.
            .catch(() => undefined);
    }

    private async resolve(url: string, headers: Record<string, string>): Promise<FetchedAsset> {
        const refusal = this.refusals.get(url);
        if (refusal) return refusal;
        const cached = await this.cache?.read(url);
        if (cached) {
            this.stats.fromDisk++;
            return { status: 200, headers: cached.headers, body: cached.body };
        }
        const answer = await this.queue.fetch(url, headers);
        this.stats.fetched++;
        if (answer.status === 200) await this.store(url, answer);
        else if (answer.status >= 400) this.refusals.set(url, answer);
        return answer;
    }

    private async store(url: string, answer: FetchedAsset): Promise<void> {
        if (!this.cache) return;
        const headers: Record<string, string> = {};
        for (const name of KEPT_HEADERS) if (answer.headers[name] !== undefined) headers[name] = answer.headers[name];
        const asset: CachedAsset = { url, headers, body: answer.body, storedAt: Date.now() };
        try {
            await this.cache.write(asset);
        } catch (error) {
            // A full or read-only disk costs the cache, never the test.
            if (!this.writeFailed) {
                this.writeFailed = true;
                this.log(`[community-assets] could not write ${this.cache.dir} (${describeError(error)}); serving without a disk copy`);
            }
        }
    }

    private response(asset: FetchedAsset, request: AssetRequest): { status: number; headers: Record<string, string>; body?: Buffer } {
        const head = request.method === 'HEAD';
        const headers = { ...asset.headers, 'access-control-allow-origin': '*' };
        if (asset.status !== 200) return { status: asset.status, headers, body: head ? undefined : asset.body };
        const ranged = { ...headers, 'accept-ranges': 'bytes' };
        const range = parseRange(request.headers['range'], asset.body.length);
        if (range === 'unsatisfiable') {
            return { status: 416, headers: { ...ranged, 'content-range': `bytes */${asset.body.length}` } };
        }
        if (range) {
            return {
                status: 206,
                headers: { ...ranged, 'content-range': `bytes ${range.start}-${range.end}/${asset.body.length}` },
                body: head ? undefined : asset.body.subarray(range.start, range.end + 1),
            };
        }
        return { status: 200, headers: ranged, body: head ? undefined : asset.body };
    }
}

/**
 * The regular e2e mirror's folder (`assetMirrorDir`'s rule), read under
 * `PMD_E2E_ASSETS=live` too: the community spec reuses the copies whether or
 * not this run reads the live CDN for the rest of the suite.
 */
export function communityAssetCacheDir(env: NodeJS.ProcessEnv, home: string): string {
    const explicit = env['PMD_E2E_ASSET_CACHE'];
    if (explicit) return explicit;
    const cacheHome = env['XDG_CACHE_HOME'] || `${home}/.cache`;
    return `${cacheHome}/pmd-online-e2e-assets`;
}

/** The spec's one line when the test process could not fetch the assets it serves. */
export function describeAssetFailures(failures: readonly AssetFetchFailure[]): string {
    const shown = failures.slice(0, 5).map(failure => `  ${failure.url}: ${failure.error}`);
    const more = failures.length > shown.length ? [`  …and ${failures.length - shown.length} more`] : [];
    return [
        `the test process could not fetch ${failures.length} asset(s) to serve as /assets-local ` +
            '(a Node-side fetch from the CDN, retried; the page itself never reaches it):',
        ...shown,
        ...more,
    ].join('\n');
}

