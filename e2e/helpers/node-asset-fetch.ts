import type { MirrorResponse } from './asset-mirror-core';

/**
 * The community spec's asset fetch, made by THIS Node process with Node's own
 * `fetch`, never through the browser context.
 *
 * Why not Playwright's `route.fetch`: the community spec's browser is
 * launched so that no host name but localhost resolves, and `route.fetch`
 * goes out through that context, so every CDN fetch was reset (`read
 * ECONNRESET`, 3 runs of 3 under `PMD_E2E_ASSETS=live`, PR 1786). The page
 * must not reach the CDN; the test process fetching on its behalf may.
 *
 * Nothing here imports Playwright, so `src/testing/node-asset-fetch.spec.ts`
 * drives it in the unit suite (fleet jobs cannot run Playwright), as
 * `asset-mirror-core.ts` is driven by `asset-mirror.spec.ts`.
 */

/** Node's `fetch`, or a spec's stand-in for it. */
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; signal: AbortSignal }) => Promise<{
    status: number;
    headers: { forEach(callback: (value: string, name: string) => void): void };
    arrayBuffer(): Promise<ArrayBuffer>;
}>;

/**
 * Response headers that describe the wire copy, not the bytes handed back:
 * Node's `fetch` has already decoded the body, so passing them on would tell
 * the page to decode it again (or expect a different length).
 */
const WIRE_HEADERS = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive']);

/** Request headers that are the browser's to set, or name the page's own origin. */
const UNFORWARDED_REQUEST_HEADERS = new Set(['host', 'connection', 'content-length', 'accept-encoding', 'origin', 'referer', 'cookie']);

/** `headers` without the ones a hop must not carry. */
export function forwardableRequestHeaders(headers: Record<string, string>): Record<string, string> {
    const kept: Record<string, string> = {};
    for (const [name, value] of Object.entries(headers)) {
        if (!UNFORWARDED_REQUEST_HEADERS.has(name.toLowerCase()) && !name.startsWith(':')) kept[name] = value;
    }
    return kept;
}

/**
 * One file from `url` through Node's `fetch`, as the asset mirror reads an
 * answer (`MirrorResponse`). Rejects on a network error or after `timeoutMs`,
 * which the mirror turns into its disk copy or a failure.
 */
export async function fetchInNode(
    url: string,
    options: { method?: string; headers?: Record<string, string>; timeoutMs: number },
    fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<MirrorResponse> {
    const response = await fetchImpl(url, {
        method: options.method ?? 'GET',
        headers: forwardableRequestHeaders(options.headers ?? {}),
        signal: AbortSignal.timeout(options.timeoutMs),
    });
    const body = Buffer.from(await response.arrayBuffer());
    const headers: Record<string, string> = {};
    response.headers.forEach((value, name) => {
        if (!WIRE_HEADERS.has(name.toLowerCase())) headers[name.toLowerCase()] = value;
    });
    return {
        status: () => response.status,
        headers: () => headers,
        body: async () => body,
        dispose: async () => undefined,
    };
}

/** What `fulfillFromNode` needs of Playwright's `Route`. */
export interface FulfillableRoute {
    fulfill(options: { status: number; headers: Record<string, string>; body?: Buffer }): Promise<void>;
    abort(errorCode?: string): Promise<void>;
}

/** An asset this process could not fetch for the page. */
export interface AssetFetchFailure {
    url: string;
    error: string;
}

/**
 * Fetch `url` in Node and answer `route` with it: its status, headers and
 * body (`PMD_E2E_ASSETS=live`, no mirror). A fetch that fails is written to
 * `failures` and the request aborted, so the spec can say WHICH asset the
 * test process could not get instead of timing out on a page that never
 * loaded. Never throws: an error inside a route handler would surface as
 * the page's, or close the context under the test.
 */
export async function fulfillFromNode(
    route: FulfillableRoute,
    url: string,
    options: { method: string; headers: Record<string, string>; timeoutMs: number },
    failures: AssetFetchFailure[],
    fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<void> {
    let answer: MirrorResponse;
    try {
        answer = await fetchInNode(url, options, fetchImpl);
    } catch (error) {
        failures.push({ url, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) });
        await route.abort('failed').catch(() => undefined);
        return;
    }
    const head = options.method === 'HEAD';
    await route
        .fulfill({
            status: answer.status(),
            headers: { ...answer.headers(), 'access-control-allow-origin': '*' },
            body: head ? undefined : await answer.body(),
        })
        // The page navigated or closed while the file was on its way.
        .catch(() => undefined);
}

/** The spec's one line when the test process could not fetch the assets it serves. */
export function describeAssetFailures(failures: readonly AssetFetchFailure[]): string {
    const shown = failures.slice(0, 5).map(failure => `  ${failure.url}: ${failure.error}`);
    const more = failures.length > shown.length ? [`  …and ${failures.length - shown.length} more`] : [];
    return [
        `the test process could not fetch ${failures.length} asset(s) to serve as /assets-local ` +
            '(a Node-side fetch from the CDN; the page itself never reaches it):',
        ...shown,
        ...more,
    ].join('\n');
}
