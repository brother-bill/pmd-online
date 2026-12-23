import type { BrowserContext } from '@playwright/test';
import { CDN_ORIGIN, cdnUrlFor, isLocalAssetUrl, processAssetMirror } from './asset-mirror-core';
import { BuildFileSource, isBuildFileUrl } from './build-files';

export { processAssetMirror } from './asset-mirror-core';

/** A page's request to the CDN host itself: what the e2e build must never make. */
export interface DirectCdnRequest {
    method: string;
    url: string;
    /** The `Origin` it carried, which the CDN's origin guard refuses; null for an `<img>`-style request. */
    origin: string | null;
}

/**
 * Every direct CDN request this worker's pages made, in order. Process-wide
 * because tests in a worker run one at a time, so the auto fixture in
 * `fixtures.ts` can take the ones a test made by count.
 */
const directCdnRequests: DirectCdnRequest[] = [];

/** This worker's copy of the served build (`build-files.ts`). */
const buildFiles = new BuildFileSource();

/** How many direct CDN requests this worker has seen so far. */
export function directCdnRequestCount(): number {
    return directCdnRequests.length;
}

/** The direct CDN requests after the first `count`. */
export function directCdnRequestsSince(count: number): DirectCdnRequest[] {
    return directCdnRequests.slice(count);
}

/** The failure a test gets for them. */
export function describeDirectCdnRequests(requests: readonly DirectCdnRequest[]): string {
    const shown = requests.slice(0, 5).map(request =>
        `  ${request.method} ${request.url} (${request.origin ? `Origin: ${request.origin}` : 'no Origin'})`);
    const more = requests.length > shown.length ? [`  …and ${requests.length - shown.length} more`] : [];
    return [
        `the page asked ${CDN_ORIGIN} directly ${requests.length} time(s). The e2e build reads assets from ` +
            '/assets-local on its own origin (environment.e2e.ts), and the CDN refuses an Origin that is not ' +
            'pmd-online.com, so a direct request works here only by luck. Build the URL with AssetService.',
        ...shown,
        ...more,
    ].join('\n');
}

/** The build's own files, fetched for the page by this process (`build-files.ts` says why). */
export async function routeBuildFiles(context: BrowserContext): Promise<void> {
    await context.route(
        url => isBuildFileUrl(url),
        route => {
            const request = route.request();
            return buildFiles.answer(route, request.url(), { method: request.method(), headers: request.headers() });
        },
    );
}

/**
 * Put the suite's asset routes on a context.
 *
 * - **`/assets-local/<key>` on localhost** is answered by the worker's
 *   mirror: the disk copy of `assets.tahatime.com` that `asset-mirror-core.ts`
 *   keeps (its header says what it does and why), fetched from the CDN by
 *   Node with the page's `Origin` dropped. `live` is asked per request, so a
 *   worker-scoped context can hand one test the real CDN
 *   (`assetSource: 'live'`) and the next one the mirror. A live request goes
 *   on to the e2e server, which fetches it from the CDN itself
 *   (`scripts/lib/asset-proxy.mjs`), also with no `Origin`. Under
 *   `PMD_E2E_ASSETS=live` there is no mirror and every request goes there.
 * - **The build's own files** (everything else a page GETs from localhost but
 *   `/api`) are fetched from the e2e server by Node too (`build-files.ts`
 *   says why): a page's own request for a chunk dies when the host's network
 *   interfaces change, and the game cannot load that chunk again.
 * - **The CDN host itself** is refused (`blockedbyclient`) and written down,
 *   which fails the test (`fixtures.ts`'s `directCdnGuard`). Nothing in the
 *   e2e build should ask for it, and once the CDN's origin guard lands
 *   (epic 77) such a request from localhost is refused there anyway.
 *
 * A page's own `page.route` still runs first, as Playwright orders routes;
 * one that calls `route.continue()` goes to the network past the mirror (the
 * e2e server's proxy, for an asset), and one that calls `route.fallback()`
 * comes here.
 */
export async function mirrorAssets(context: BrowserContext, live: () => boolean = () => false): Promise<void> {
    await context.route(
        url => url.origin === CDN_ORIGIN,
        route => {
            const request = route.request();
            const direct = { method: request.method(), url: request.url(), origin: request.headers()['origin'] ?? null };
            directCdnRequests.push(direct);
            console.warn(`[asset-mirror] refused a direct CDN request: ${direct.method} ${direct.url}` +
                ` (${direct.origin ? `Origin: ${direct.origin}` : 'no Origin'})`);
            return route.abort('blockedbyclient');
        },
    );
    await routeBuildFiles(context);
    const mirror = processAssetMirror();
    if (!mirror) return;
    await context.route(
        url => isLocalAssetUrl(url),
        route => (live() ? route.fallback() : mirror.handle(route, cdnUrlFor(route.request().url()))),
    );
}
