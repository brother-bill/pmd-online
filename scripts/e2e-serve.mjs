// The e2e build's server (`pnpm run e2e:serve`, Playwright's webServer):
// http-server over dist/apps/pmd-online-e2e on 4201, the SPA fallback a
// proxy to itself, and nothing but GET and HEAD let through to either.
//
// Why the method gate (2026-11-03). The e2e build's `apiBaseUrl` is '/api',
// so the game's API calls land here. http-server's core answers any method
// but GET and HEAD with `status[405](res, next)`, and with a fallback proxy
// configured `next` IS the proxy: the POST is proxied to this server, which
// 405s it into the proxy again. http-proxy opens a fresh connection per hop
// (`agent: false`) and every hop stays open until the one below answers, so
// the chain only ends when the URL, one `/?` longer per hop, passes Node's
// 16 KiB header limit and the last hop gets a 431. One POST measured on a
// development box: 8,113 loopback connections open at once and 6.7s to the 431.
//
// Since #1249 every page past the title POSTs a presence heartbeat at once
// (and each minute), and its install id once a boot, so each boot opened
// ~16,000 connections. The host has ~28,000 ephemeral ports
// (32768-60999), and the CI runners on one host share them, so at four workers a
// connect failed with EADDRNOTAVAIL: Chromium's net::ERR_ADDRESS_INVALID on
// a page.goto to localhost:4201 (build-sites run 41575993168), api-time's
// port-0 binds on the deploy runner beside it (Deploy Backend run
// 41563864618), and one Node process serving every worker kept busy walking
// the chains while chunks, maps and packs waited.
//
// A spec that wants an API answer routes it (`page.route('**/api/**')`);
// unrouted, a POST now gets an honest 405 at once, which the game treats
// like any refused call. GETs are untouched: a file is served, anything else
// is index.html through the proxy, as before.
//
// Usage (from apps/pmd-online/): node scripts/e2e-serve.mjs [--community]
// Tests: node --test scripts/e2e-serve.test.mjs (also `test:e2e-config`)

import process from 'node:process';
import { fileURLToPath } from 'node:url';
import httpServer from 'http-server';
import { COMMUNITY_E2E_DIST, E2E_DIST, checkBuilt } from './e2e-build.mjs';

/** Playwright's baseURL and webServer url (`e2e/playwright.config.ts`). */
export const E2E_PORT = 4201;

/**
 * `--community`'s port: the community build (`e2e/tests/community-build.spec.ts`,
 * which starts this script as a child process) beside the suite's 4201.
 */
export const COMMUNITY_PORT = 4202;

/** What a static build answers. Everything else is refused before the core sees it. */
export const SERVED_METHODS = Object.freeze(['GET', 'HEAD']);

/**
 * The method gate, as an http-server `before` handler (union middleware:
 * `res.emit('next')` passes the request on).
 */
export function refuseUnservedMethods(req, res) {
    if (SERVED_METHODS.includes(req.method ?? 'GET')) {
        res.emit('next');
        return;
    }
    res.statusCode = 405;
    res.setHeader('Allow', SERVED_METHODS.join(', '));
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end(`${req.method} ${req.url}: the e2e server serves static files only; a spec routes the API it needs.\n`);
}

/**
 * The server, not yet listening. The options are the ones
 * `http-server <root> -p <port> --silent --proxy 'http://localhost:<port>?'`
 * passed (the CLI this replaced), plus the gate: the trailing `?` makes the
 * proxied path the query string, so every unresolved GET is index.html.
 */
export function createE2eServer({ root = E2E_DIST, port = E2E_PORT } = {}) {
    return httpServer.createServer({
        root,
        proxy: `http://localhost:${port}?`,
        before: [refuseUnservedMethods],
    });
}

function main(argv) {
    // `--community`: the community-e2e build on its own port (the spec's server).
    const community = argv.includes('--community');
    const root = community ? COMMUNITY_E2E_DIST : E2E_DIST;
    const port = community ? COMMUNITY_PORT : E2E_PORT;
    const build = community ? 'pnpm run e2e:build:community' : 'pnpm run e2e:build';
    if (checkBuilt({ dist: root, build }) !== 0) return 1;
    const server = createE2eServer({ root, port });
    server.listen(port, '0.0.0.0', () => {
        process.stdout.write(`[e2e:serve] Listening on http://localhost:${port} (GET and HEAD only).\n`);
    });
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit());
    return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    const code = main(process.argv.slice(2));
    if (code !== 0) process.exit(code);
}
