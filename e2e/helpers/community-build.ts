import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Browser, BrowserContext, Route } from '@playwright/test';
import { test as base } from '@playwright/test';
import { CDN_ORIGIN, processAssetMirror } from './asset-mirror-core';
import type { MirrorRoute } from './asset-mirror-core';
import { fetchInNode, fulfillFromNode } from './node-asset-fetch';
import type { AssetFetchFailure } from './node-asset-fetch';

/**
 * The community build (`environment.community.ts`) as `community-build.spec.ts`
 * plays it: built, served on a port of its own, in a browser that can reach
 * nothing but localhost.
 *
 * - **The build.** `pnpm run e2e:build:community` (`ng build --configuration
 *   community-e2e`: the community environment plus the test hooks) into
 *   `dist/apps/pmd-online-community-e2e`. The worker builds it when there is
 *   none, when it is older than the e2e build beside it (the step every
 *   workflow runs before Playwright, so a stale copy is caught there), or
 *   when `PMD_E2E_COMMUNITY_BUILD=always`. About a minute on the fleet box,
 *   on the worker's own clock (`BUILD_TIMEOUT_MS`), never a test's.
 * - **The server.** `node scripts/e2e-serve.mjs --community`, a child process
 *   (GET and HEAD only, the SPA fallback, as for the suite's own 4201) on
 *   `COMMUNITY_PORT`. A child, not an import: Playwright transpiles the e2e
 *   tree to CommonJS, and `e2e-build.mjs` (which the server imports) ends in
 *   a top-level `await`, which `require` cannot load. Paths here are
 *   `__dirname`'s for the same reason (`import.meta` is ESM-only).
 * - **The assets.** The build loads them from `/assets-local` on its own
 *   origin. The context answers that path from the suite's asset mirror
 *   (`asset-mirror-core.ts`), as the CDN path of the same name, so the
 *   bytes are the ones every other spec plays with. Under
 *   `PMD_E2E_ASSETS=live` it answers from the CDN directly instead. Either
 *   way the CDN fetch is Node's own `fetch` in this process
 *   (`node-asset-fetch.ts`), never `route.fetch`: that one goes out through
 *   the context, whose browser resolves nothing but localhost, and was reset
 *   on every file (`read ECONNRESET`, PR 1786). From the page's side the
 *   files are same-origin. A file the test process could not get is written
 *   to `OutboundLog.assetFailures`, which the spec reports by name.
 * - **The browser.** Its own Chromium, launched with every host name
 *   resolving to nothing but localhost (`--host-resolver-rules`), so a
 *   request that did try to leave could not. The context also records any
 *   request or WebSocket to anywhere else and refuses it, which is what the
 *   spec asserts is empty.
 */

/** The community server's port, beside 4201: `e2e-serve.mjs`'s `COMMUNITY_PORT`. */
export const COMMUNITY_PORT = 4202;

/** The origin the community build is served from, and the only one the page may reach. */
export const COMMUNITY_ORIGIN = `http://localhost:${COMMUNITY_PORT}`;

/** The build's asset base (`environment.community.ts`'s `assetBaseUrl`). */
export const LOCAL_ASSET_PATH = '/assets-local';

/**
 * A cold `ng build` of the community configuration took ~40-60s on the fleet
 * box (2026-11-23); a CI runner is about twice as slow, and the first build
 * of a fresh checkout compiles every library too. Ten minutes is that with
 * room, and it is the worker fixture's, not a test's.
 */
const BUILD_TIMEOUT_MS = 10 * 60_000;

/** `apps/pmd-online/`. */
const APP_ROOT = path.resolve(__dirname, '../..');

/** What `pnpm run e2e:build:community` writes: `e2e-build.mjs`'s `COMMUNITY_E2E_DIST`. */
const COMMUNITY_E2E_DIST = path.resolve(APP_ROOT, '../../dist/apps/pmd-online-community-e2e/browser');

/** The suite's own build: `e2e-build.mjs`'s `E2E_DIST`. */
const E2E_DIST = path.resolve(APP_ROOT, '../../dist/apps/pmd-online-e2e/browser');

/** How long the server child may take to say it is listening. */
const SERVER_START_MS = 30_000;

/** A build's index.html, or null when there is none (`e2e-build.mjs`'s `builtIndex`). */
function builtIndex(dist: string): string | null {
    const index = path.join(dist, 'index.html');
    return existsSync(index) ? index : null;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Whether `url` stays on this machine. Data, blob and the like never touch a network. */
export function staysLocal(url: string): boolean {
    let parsed: URL;
    try {
        parsed = new URL(url);
    } catch {
        return true;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
        return true;
    }
    return LOCAL_HOSTS.has(parsed.hostname);
}

/** Why the build on disk will not do, or null when it will. */
function staleReason(): string | null {
    if (process.env['PMD_E2E_COMMUNITY_BUILD'] === 'always') return 'PMD_E2E_COMMUNITY_BUILD=always';
    const index = builtIndex(COMMUNITY_E2E_DIST);
    if (!index) return 'no community build on disk';
    const e2eIndex = builtIndex(E2E_DIST);
    if (e2eIndex && statSync(e2eIndex).mtimeMs > statSync(index).mtimeMs) return 'older than the e2e build';
    return null;
}

async function buildCommunity(): Promise<void> {
    const reason = staleReason();
    if (!reason) {
        const built = statSync(path.join(COMMUNITY_E2E_DIST, 'index.html')).mtime;
        console.log(`[community-build] serving ${COMMUNITY_E2E_DIST}, built ${built.toISOString()}`);
        return;
    }
    console.log(`[community-build] building (${reason}): pnpm run e2e:build:community`);
    const code = await new Promise<number>((resolve, reject) => {
        const child = spawn('pnpm', ['run', 'e2e:build:community'], { cwd: APP_ROOT, stdio: 'inherit' });
        child.on('error', reject);
        child.on('exit', status => resolve(status ?? 1));
    });
    if (code !== 0 || !existsSync(path.join(COMMUNITY_E2E_DIST, 'index.html'))) {
        throw new Error(`pnpm run e2e:build:community failed (exit ${code}); run it from apps/pmd-online/ to see why`);
    }
}

/**
 * `node scripts/e2e-serve.mjs --community`, resolved once it prints that it
 * is listening; rejected with what it printed if it exits or stays quiet.
 */
function startServer(): Promise<ChildProcess> {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, ['scripts/e2e-serve.mjs', '--community'], {
            cwd: APP_ROOT,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let said = '';
        let settled = false;
        const fail = (why: string) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            child.kill('SIGTERM');
            reject(new Error(`the community server ${why}:\n${said}`));
        };
        const timer = setTimeout(() => fail(`did not start in ${SERVER_START_MS / 1000}s`), SERVER_START_MS);
        const hear = (chunk: Buffer) => {
            said += chunk.toString('utf8');
            if (!settled && said.includes('Listening on')) {
                settled = true;
                clearTimeout(timer);
                resolve(child);
            }
        };
        child.stdout?.on('data', hear);
        child.stderr?.on('data', hear);
        child.on('error', error => fail(`could not be started (${error.message})`));
        child.on('exit', code => fail(`exited (code ${code})`));
    });
}

/** `/assets-local/<path>` on the community origin, as the CDN URL the mirror keys its copy on. */
export function cdnUrlFor(localUrl: string): string {
    const url = new URL(localUrl);
    return `${CDN_ORIGIN}${url.pathname.slice(LOCAL_ASSET_PATH.length)}${url.search}`;
}

/**
 * The page's route, seen by the mirror as a request for the CDN file of the
 * same path, fetched by Node (`fetchInNode`). The mirror aborts a request
 * only when the CDN failed and its disk has no copy: that is written to
 * `failures`, with the CDN's error when there was one.
 */
function asCdnRoute(route: Route, failures: AssetFetchFailure[]): MirrorRoute {
    const request = route.request();
    const url = cdnUrlFor(request.url());
    let lastError = 'the CDN answered nothing the mirror could serve, and its disk has no copy';
    return {
        request: () => ({ url: () => url, method: () => request.method(), headers: () => request.headers() }),
        fetch: options => fetchInNode(url, { method: options.method, headers: options.headers, timeoutMs: options.timeout })
            .catch((error: unknown) => {
                lastError = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
                throw error;
            }),
        fulfill: options => route.fulfill(options),
        abort: errorCode => {
            failures.push({ url, error: lastError });
            return route.abort(errorCode);
        },
        fallback: () => route.fallback(),
    };
}

/** How long a live (unmirrored) CDN file may take, the mirror's own miss bound. */
const LIVE_FETCH_TIMEOUT_MS = 30_000;

/** Everything the page tried that would have left the machine, and the assets this process could not get for it. */
export interface OutboundLog {
    readonly attempts: string[];
    /** `/assets-local` files the test process failed to fetch (Node-side, from the CDN or the mirror). */
    readonly assetFailures: AssetFetchFailure[];
}

/**
 * A context on the community build: `/assets-local` from the mirror, any
 * other host refused and written down.
 */
export async function communityContext(browser: Browser): Promise<{ context: BrowserContext; outbound: OutboundLog }> {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const outbound: OutboundLog = { attempts: [], assetFailures: [] };
    // Registered first, so it runs last (Playwright tries the newest route
    // first): everything the asset route below does not answer.
    await context.route('**/*', route => {
        const url = route.request().url();
        if (staysLocal(url)) return route.fallback();
        outbound.attempts.push(`${route.request().method()} ${url}`);
        return route.abort('blockedbyclient');
    });
    await context.routeWebSocket(url => !staysLocal(url.href), socket => {
        outbound.attempts.push(`WebSocket ${socket.url()}`);
        return socket.close();
    });
    const mirror = processAssetMirror();
    await context.route(`${COMMUNITY_ORIGIN}${LOCAL_ASSET_PATH}/**`, async route => {
        const request = route.request();
        if (mirror) {
            // Never throws out of the handler: a throw here closes the context under the test.
            return mirror.handle(asCdnRoute(route, outbound.assetFailures)).catch((error: unknown) => {
                outbound.assetFailures.push({ url: cdnUrlFor(request.url()), error: String(error) });
            });
        }
        // PMD_E2E_ASSETS=live: the CDN itself, fetched by this process.
        return fulfillFromNode(route, cdnUrlFor(request.url()), {
            method: request.method(),
            headers: request.headers(),
            timeoutMs: LIVE_FETCH_TIMEOUT_MS,
        }, outbound.assetFailures);
    });
    // A request the routes never saw (a service worker's, say) still counts.
    context.on('request', request => {
        if (!staysLocal(request.url())) outbound.attempts.push(`${request.method()} ${request.url()} (unrouted)`);
    });
    return { context, outbound };
}

export const test = base.extend<object, { communityApp: { origin: string }; isolatedBrowser: Browser }>({
    communityApp: [
        // eslint-disable-next-line no-empty-pattern -- Playwright reads a fixture's dependencies from this pattern
        async ({}, use) => {
            await buildCommunity();
            const server = await startServer();
            try {
                await use({ origin: COMMUNITY_ORIGIN });
            } finally {
                server.kill('SIGTERM');
            }
        },
        { scope: 'worker', timeout: BUILD_TIMEOUT_MS },
    ],
    isolatedBrowser: [
        async ({ playwright }, use) => {
            // Every name but localhost resolves to nothing, so the page cannot
            // reach a host even through a path the routes would miss.
            const browser = await playwright.chromium.launch({
                args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost'],
            });
            try {
                await use(browser);
            } finally {
                await browser.close();
            }
        },
        { scope: 'worker' },
    ],
});

export { expect } from '@playwright/test';
