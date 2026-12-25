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
// The enforced Content-Security-Policy (`PMD_E2E_CSP=enforce`). With the
// variable set, this server sends production's policy as `Content-Security-Policy` on every response, as Pages sends
// the `/*` rule's headers (scripts/e2e-csp.mjs makes it from the shipped
// `_headers`). Its `report-uri` is this server's `/__csp-report`: a POST there
// is the one POST let through, kept and printed, and a GET returns every
// report so far, which `e2e/helpers/csp-enforced-run.ts` fails the run on.
// `pnpm run test:e2e:smoke:csp` is the smoke tier that way (deploy/pages/
// README.md, "Before enforcing" step 3).
//
// The asset path (epic 77, the CDN's origin guard). The e2e build reads its
// assets from `/assets-local` on this origin (`environment.e2e.ts`), and this
// server answers that path from `assets.tahatime.com`, fetched by Node with
// no `Origin` header (`lib/asset-proxy.mjs`), so a page on localhost never
// makes a cross-origin request to the CDN. The suite's disk mirror
// (`e2e/helpers/asset-mirror.ts`) answers most of those requests before they
// get here; this is the path for the rest (`assetSource: 'live'`,
// `PMD_E2E_ASSETS=live`, a browser with no mirror on it, a capture script).
// `--community` does not mount it: that build must reach nobody, and its
// spec answers `/assets-local` in the browser context itself.
//
// Usage (from apps/pmd-online/): node scripts/e2e-serve.mjs [--community]
// Tests: node --test scripts/e2e-serve.test.mjs (also `test:e2e-config`)

import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import httpServer from 'http-server';
import { COMMUNITY_E2E_DIST, E2E_DIST, checkBuilt } from './e2e-build.mjs';
import { CSP_REPORT_PATH, E2E_CSP_ENFORCE, E2E_CSP_ENV, describeCspReport, loadEnforcedE2ePolicy } from './e2e-csp.mjs';
import { CDN_ORIGIN, LOCAL_ASSET_PATH, proxyAssetPath } from './lib/asset-proxy.mjs';

/** The `_headers` production ships, in the superproject beside this app. */
export const SITE_HEADERS = join(dirname(fileURLToPath(import.meta.url)), '../../../deploy/pages/pmd-online/_headers');

/** Playwright's baseURL and webServer url (`e2e/playwright.config.ts`). */
export const E2E_PORT = 4201;

/**
 * `PMD_E2E_PORT=4301`: another port for a local run of the suite, so it never
 * meets a dev server, or another checkout's game, on 4201. Playwright's config
 * reads it too.
 */
export const E2E_PORT_ENV = 'PMD_E2E_PORT';

/** The suite's port: `PMD_E2E_PORT`, or 4201 when it is not set. Throws on anything that is not a port. */
export function e2ePort(env = process.env) {
    const raw = env[E2E_PORT_ENV];
    if (!raw) return E2E_PORT;
    const port = Number(raw);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error(`${E2E_PORT_ENV}=${raw}: not a port from 1024 to 65535.`);
    return port;
}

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

/** A report body bigger than this is not a browser's report; it is dropped. */
const MAX_REPORT_BYTES = 64 * 1024;

/**
 * The enforced policy as an http-server `before` handler: the header on every
 * response, and `CSP_REPORT_PATH` answered here (POST keeps a report in
 * `reports`, GET returns them all). `log` hears one line per report.
 */
export function enforceCsp(policy, reports, log = () => {}) {
    return (req, res) => {
        const path = (req.url ?? '/').split('?')[0];
        if (path !== CSP_REPORT_PATH) {
            res.setHeader('Content-Security-Policy', policy);
            res.emit('next');
            return;
        }
        if (req.method === 'GET') {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Cache-Control', 'no-store');
            res.end(JSON.stringify(reports));
            return;
        }
        if (req.method !== 'POST') {
            res.statusCode = 405;
            res.setHeader('Allow', 'GET, POST');
            res.end();
            return;
        }
        const chunks = [];
        let size = 0;
        req.on('data', chunk => {
            size += chunk.length;
            if (size <= MAX_REPORT_BYTES) chunks.push(chunk);
        });
        req.on('end', () => {
            if (size <= MAX_REPORT_BYTES) {
                const text = Buffer.concat(chunks).toString('utf8');
                let report;
                try {
                    report = JSON.parse(text);
                } catch {
                    report = { unparsed: text };
                }
                reports.push(report);
                log(describeCspReport(report));
            }
            res.statusCode = 204;
            res.end();
        });
        // http-server's request is union's buffered stream: it holds the body
        // until something turns buffering off, which replays what it held.
        if ('buffer' in req) req.buffer = false;
    };
}

/**
 * The server, not yet listening. The options are the ones
 * `http-server <root> -p <port> --silent --proxy 'http://localhost:<port>?'`
 * passed (the CLI this replaced), plus the gate: the trailing `?` makes the
 * proxied path the query string, so every unresolved GET is index.html.
 * `csp` (a policy string) turns the enforced header on; the reports it takes
 * land in `cspReports`. `assetUpstream` (an origin, or null for none) answers
 * `/assets-local/*` from that host (`lib/asset-proxy.mjs`); `assetFetch`
 * replaces Node's `fetch` for it in the tests.
 */
export function createE2eServer({
    root = E2E_DIST,
    port = E2E_PORT,
    csp = null,
    cspReports = [],
    log,
    assetUpstream = null,
    assetFetch,
} = {}) {
    const before = [];
    if (csp) before.push(enforceCsp(csp, cspReports, log));
    before.push(refuseUnservedMethods);
    if (assetUpstream) before.push(proxyAssetPath({ upstream: assetUpstream, prefix: LOCAL_ASSET_PATH, fetchImpl: assetFetch }));
    return httpServer.createServer({
        root,
        proxy: `http://localhost:${port}?`,
        before,
    });
}

function main(argv) {
    // `--community`: the community-e2e build on its own port (the spec's server).
    const community = argv.includes('--community');
    const root = community ? COMMUNITY_E2E_DIST : E2E_DIST;
    const port = community ? COMMUNITY_PORT : e2ePort();
    const build = community ? 'pnpm run e2e:build:community' : 'pnpm run e2e:build';
    if (checkBuilt({ dist: root, build }) !== 0) return 1;
    let csp = null;
    const cspMode = process.env[E2E_CSP_ENV];
    if (cspMode) {
        if (cspMode !== E2E_CSP_ENFORCE) {
            process.stderr.write(`[e2e:serve] ${E2E_CSP_ENV}=${cspMode}: the one value is '${E2E_CSP_ENFORCE}'.\n`);
            return 1;
        }
        const loaded = loadEnforcedE2ePolicy(SITE_HEADERS);
        if (loaded.error) {
            process.stderr.write(`[e2e:serve] ${loaded.error}\n`);
            return 1;
        }
        csp = loaded.policy;
    }
    const log = line => process.stderr.write(`[e2e:serve] CSP violation: ${line}\n`);
    const assetUpstream = community ? null : CDN_ORIGIN;
    const server = createE2eServer({ root, port, csp, log, assetUpstream });
    server.listen(port, '0.0.0.0', () => {
        process.stdout.write(`[e2e:serve] Listening on http://localhost:${port} (GET and HEAD only).\n`);
        if (assetUpstream) {
            process.stdout.write(`[e2e:serve] ${LOCAL_ASSET_PATH}/* is fetched from ${assetUpstream} by this server, with no Origin header.\n`);
        }
        if (csp) process.stdout.write(`[e2e:serve] Enforcing Content-Security-Policy: ${csp}\n`);
    });
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit());
    return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    const code = main(process.argv.slice(2));
    if (code !== 0) process.exit(code);
}
