import type { BrowserContext } from '@playwright/test';
import { CDN_ORIGIN, processAssetMirror } from './asset-mirror-core';

export { processAssetMirror } from './asset-mirror-core';

/**
 * Route this context's CDN requests through the worker's mirror: the disk
 * copy of `assets.tahatime.com` that `asset-mirror-core.ts` keeps, and whose
 * header says what it does and why.
 *
 * `live` is asked per request, so a worker-scoped context can hand one test
 * the real CDN (`assetSource: 'live'`) and the next one the mirror. A page's
 * own `page.route` still runs first, as Playwright orders routes; one that
 * calls `route.continue()` goes to the network past the mirror, and one that
 * calls `route.fallback()` comes here.
 */
export async function mirrorAssets(context: BrowserContext, live: () => boolean = () => false): Promise<void> {
    const mirror = processAssetMirror();
    if (!mirror) return;
    await context.route(
        url => url.origin === CDN_ORIGIN,
        route => (live() ? route.fallback() : mirror.handle(route)),
    );
}
