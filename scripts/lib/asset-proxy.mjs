// The asset CDN behind a same-origin path, fetched by THIS Node process.
//
// Why (epic 77, the CDN's origin guard): `assets.tahatime.com` is to refuse
// any request whose `Origin` is not pmd-online.com. A browser sends `Origin`
// on every cross-origin fetch and XHR (Phaser loads everything by XHR), so a
// page on http://localhost:4201 that reads the CDN directly stops working
// the day the guard lands. A same-origin path needs no CORS at all, and the
// hop to the CDN is made here, by Node, with no `Origin` and no `Referer`:
// Node's `fetch` adds neither, and the browser's are dropped below.
//
// Two servers mount it on `/assets-local` (the path the dev and community
// builds already read):
//
// - `scripts/e2e-serve.mjs`, the e2e build's server, for every request the
//   suite's disk mirror (`e2e/helpers/asset-mirror.ts`) does not answer
//   first: a test with `assetSource: 'live'`, a run under
//   `PMD_E2E_ASSETS=live`, a browser no mirror was put on (the network
//   matrix, `ui-scale-probe`'s DPR browsers), and the capture scripts that
//   drive `pnpm run e2e:serve`.
// - `scripts/dev.mjs`, when `PMD_ASSETS_URL` names an asset host instead of a
//   folder (the opt-in that replaces `?assets=https://assets.tahatime.com`).
//
// GET and HEAD only, the whole request answered from one upstream request
// (a Range and the cache validators are passed on, so a 206 or a 304 comes
// back as the CDN sent it). An upstream that does not answer in
// `ASSET_PROXY_TIMEOUT_MS` is a 504, and one that fails is a 502, so the
// page sees a failed file, never a hung one.
//
// Tests: node --test scripts/lib/asset-proxy.test.mjs (part of
// `test:e2e-config`).

import { Readable } from 'node:stream';

/** The asset CDN the production build loads from (`environment.prod.ts`'s `assetBaseUrl`). */
export const CDN_ORIGIN = 'https://assets.tahatime.com';

/** The same-origin path the dev, e2e and community builds read assets from. */
export const LOCAL_ASSET_PATH = '/assets-local';

/**
 * The game's own bound on a sprite file is 20s (`BALANCE.spriteRequestTimeoutMs`)
 * and on a boot file 30s, so the game gives up first and reports its own error.
 */
export const ASSET_PROXY_TIMEOUT_MS = 30_000;

/**
 * Request headers never passed upstream: the two that name the page's origin
 * (what the guard reads), the page's cookies, and the hop's own.
 */
const UNFORWARDED_REQUEST_HEADERS = new Set([
    'origin', 'referer', 'cookie', 'host', 'connection', 'keep-alive', 'transfer-encoding',
    'content-length', 'accept-encoding', 'upgrade', 'proxy-connection', 'te',
]);

/**
 * Response headers that describe the upstream wire, not the bytes passed on:
 * Node's `fetch` has already decoded the body.
 */
const UNFORWARDED_RESPONSE_HEADERS = new Set([
    'content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive', 'set-cookie',
]);

/** The request's headers minus the ones that must not reach the asset host. */
export function upstreamHeaders(headers) {
    const kept = {};
    for (const [name, value] of Object.entries(headers ?? {})) {
        const lower = name.toLowerCase();
        if (value === undefined || UNFORWARDED_REQUEST_HEADERS.has(lower) || lower.startsWith(':')) continue;
        if (lower.startsWith('sec-fetch-')) continue;
        kept[lower] = Array.isArray(value) ? value.join(', ') : String(value);
    }
    return kept;
}

/**
 * The upstream URL for a request path under `prefix`, or null when the path
 * is not under it (or tries to climb out of it).
 */
export function upstreamUrl(requestUrl, { upstream = CDN_ORIGIN, prefix = LOCAL_ASSET_PATH } = {}) {
    const parsed = new URL(requestUrl ?? '/', 'http://local.invalid');
    if (!parsed.pathname.startsWith(`${prefix}/`)) return null;
    const rest = parsed.pathname.slice(prefix.length);
    if (rest.split('/').some(part => part === '..' || part === '.')) return null;
    return `${upstream.replace(/\/+$/, '')}${rest}${parsed.search}`;
}

/**
 * Answer one request for `url` from the asset host into `res`. Resolves once
 * the answer is written. Never throws.
 */
export async function proxyAsset(req, res, url, { fetchImpl = fetch, timeoutMs = ASSET_PROXY_TIMEOUT_MS } = {}) {
    const method = req.method === 'HEAD' ? 'HEAD' : 'GET';
    let response;
    try {
        response = await fetchImpl(url, {
            method,
            headers: upstreamHeaders(req.headers),
            redirect: 'follow',
            signal: AbortSignal.timeout(timeoutMs),
        });
    } catch (error) {
        const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
        if (!res.headersSent) {
            res.statusCode = timedOut ? 504 : 502;
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        }
        res.end(`${method} ${url}: ${timedOut ? `no answer in ${timeoutMs / 1000}s` : String(error?.message ?? error)}\n`);
        return;
    }
    res.statusCode = response.status;
    response.headers.forEach((value, name) => {
        if (!UNFORWARDED_RESPONSE_HEADERS.has(name.toLowerCase())) res.setHeader(name, value);
    });
    res.setHeader('X-Pmd-Asset-Proxy', new URL(url).origin);
    if (method === 'HEAD' || !response.body) {
        res.end();
        return;
    }
    await new Promise(done => {
        const body = Readable.fromWeb(response.body);
        body.on('error', () => {
            res.destroy();
            done();
        });
        res.on('close', () => {
            body.destroy();
            done();
        });
        body.pipe(res);
    });
}

/**
 * The proxy as an http-server `before` handler (union middleware:
 * `res.emit('next')` passes any other path on). Put it after the method
 * gate, which already refuses everything but GET and HEAD.
 */
export function proxyAssetPath({ upstream = CDN_ORIGIN, prefix = LOCAL_ASSET_PATH, fetchImpl, timeoutMs } = {}) {
    return (req, res) => {
        const url = upstreamUrl(req.url, { upstream, prefix });
        if (!url) {
            res.emit('next');
            return;
        }
        void proxyAsset(req, res, url, { fetchImpl, timeoutMs });
    };
}

/**
 * The same proxy as a plain `node:http` request listener, for a server whose
 * only job it is (`scripts/dev.mjs`'s asset port). Anything but GET and HEAD
 * is a 405, and a path outside `prefix` a 404.
 */
export function assetProxyListener({ upstream = CDN_ORIGIN, prefix = LOCAL_ASSET_PATH, fetchImpl, timeoutMs } = {}) {
    return (req, res) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.statusCode = 405;
            res.setHeader('Allow', 'GET, HEAD');
            res.end();
            return;
        }
        const url = upstreamUrl(req.url, { upstream, prefix });
        if (!url) {
            res.statusCode = 404;
            res.end();
            return;
        }
        void proxyAsset(req, res, url, { fetchImpl, timeoutMs });
    };
}
