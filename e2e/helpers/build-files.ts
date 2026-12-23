import { AssetFetchQueue } from './node-asset-fetch';
import type { AssetRequest, FetchedAsset, FulfillableRoute } from './node-asset-fetch';
import { LOCAL_ASSET_PATH } from './asset-mirror-core';

/**
 * The game's own files (`index.html`, about 400 chunks, styles, i18n packs),
 * fetched from the e2e server by THIS Node process and handed to the page.
 *
 * Why the page does not fetch them itself: Chromium aborts every request in
 * flight with `net::ERR_NETWORK_CHANGED` when any network interface of the
 * host changes, and the CI runner shares its host with containers that come
 * and go. A boot has hundreds of chunks in flight inside its first second.
 * Caught there, 35 to 41 of them fail at once, and Chromium keeps a failed
 * `import()` for the life of the page. So the game stood on "Downloading the
 * game…" until the test's timeout, and a lazy chunk hit later (the test API,
 * a scene) never came. The nightlies of 2026-12-17 to 12-23 lost eight or
 * more tests to it, in whichever spec was loading a page at that moment:
 * `quiz`, `save-file-transfer`, `save-reopen`, `native-home-visitor`,
 * `story-act1`, `guild-grounds-round-trip`, `ui-scale-probe`, `scene-ledger`.
 * Node's sockets to localhost do not care which interfaces exist.
 *
 * The bytes, the status and the headers (the enforced CSP included) are the
 * server's. The game's own recovery from a lost chunk is
 * `core/boot/boot-code-reload.ts`, which its unit spec holds.
 *
 * Nothing here imports Playwright, so `src/testing/build-files.spec.ts`
 * drives it in the unit suite; `asset-mirror.ts` puts it on a context.
 */

/** What answering needs of Playwright's `Route` here: `fallback` leaves the request to the browser. */
export interface BuildFileRoute extends FulfillableRoute {
    fallback(): Promise<void>;
}

/**
 * Is `url` a file of the build, on this machine's e2e server? Not the
 * assets (`/assets-local`, the mirror's) and not the API, which the server
 * does not have: a spec routes what it needs of it.
 */
export function isBuildFileUrl(url: URL): boolean {
    return (url.hostname === 'localhost' || url.hostname === '127.0.0.1') &&
        !url.pathname.startsWith(`${LOCAL_ASSET_PATH}/`) &&
        !url.pathname.startsWith('/api/');
}

/** One per worker process: the build does not change under a run, so each file is fetched once. */
export class BuildFileSource {
    private readonly files = new Map<string, FetchedAsset>();

    constructor(
        private readonly queue: Pick<AssetFetchQueue, 'fetch'> = new AssetFetchQueue(),
        private readonly log: (line: string) => void = line => console.warn(line),
    ) {}

    /** Answer `route`. Never throws: the page may navigate or close while its file is on the way. */
    async answer(route: BuildFileRoute, url: string, request: AssetRequest): Promise<void> {
        if (request.method !== 'GET') return route.fallback();
        let file: FetchedAsset;
        try {
            file = await this.read(url, request.headers);
        } catch (error) {
            // The browser asks the server itself, and fails as it would have.
            this.log(`[build-files] ${url}: ${error instanceof Error ? error.message : String(error)}`);
            await route.fallback().catch(() => undefined);
            return;
        }
        await route.fulfill(file).catch(() => undefined);
    }

    private async read(url: string, headers: Record<string, string>): Promise<FetchedAsset> {
        const known = this.files.get(url);
        if (known) return known;
        const file = await this.queue.fetch(url, headers);
        if (file.status === 200) this.files.set(url, file);
        return file;
    }
}
