/**
 * The e2e build's server (scripts/e2e-serve.mjs) over a scratch build: a
 * POST is refused at once instead of being proxied to the server itself,
 * and GETs serve exactly what they did, files and the SPA fallback alike.
 * Run with node --test scripts/e2e-serve.test.mjs (also `test:e2e-config`).
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { CSP_REPORT_PATH } from './e2e-csp.mjs';
import { E2E_PORT, SERVED_METHODS, createE2eServer, e2ePort } from './e2e-serve.mjs';

const INDEX = '<!doctype html><title>pmd e2e</title>';
const SCRIPT = 'console.log("main");';

let root;
let port;
let server;
/** Every TCP connection the server accepted: a self-proxied hop is one more. */
let accepted = 0;

/** A port nothing holds right now. The proxy target is fixed at creation, so 0 will not do. */
function freePort() {
    return new Promise((resolve, reject) => {
        const probe = createNetServer();
        probe.once('error', reject);
        probe.listen(0, '127.0.0.1', () => {
            const { port: found } = probe.address();
            probe.close(() => resolve(found));
        });
    });
}

/** One request on its own connection: `{ status, headers, body, ms }`. */
function send(method, path, body, to = port) {
    return new Promise((resolve, reject) => {
        const started = Date.now();
        const req = request({ host: '127.0.0.1', port: to, method, path, agent: false, headers: body ? { 'content-type': 'application/json' } : {} }, res => {
            let text = '';
            res.setEncoding('utf8');
            res.on('data', chunk => (text += chunk));
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text, ms: Date.now() - started }));
        });
        req.setTimeout(5_000, () => req.destroy(new Error(`${method} ${path} did not answer in 5s`)));
        req.once('error', reject);
        req.end(body);
    });
}

before(async () => {
    root = mkdtempSync(join(tmpdir(), 'e2e-serve-'));
    writeFileSync(join(root, 'index.html'), INDEX);
    writeFileSync(join(root, 'main.js'), SCRIPT);
    port = await freePort();
    server = createE2eServer({ root, port });
    server.server.on('connection', () => accepted++);
    await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
});

after(() => {
    server?.close();
    if (root) rmSync(root, { recursive: true, force: true });
});

test('a POST to the API is refused at once, on the one connection it came in on', async () => {
    const before = accepted;
    const res = await send('POST', '/api/pmd/presence/heartbeat', JSON.stringify({ sid: 'x' }));
    assert.equal(res.status, 405);
    assert.equal(res.headers['allow'], SERVED_METHODS.join(', '));
    // Before the gate: the proxy hopped to this server until a 431, ~8,000
    // connections and seconds later.
    assert.equal(accepted - before, 1);
    assert.ok(res.ms < 1_000, `answered in ${res.ms}ms`);
});

test('every other unserved method is refused the same way', async () => {
    for (const method of ['PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
        const before = accepted;
        const res = await send(method, '/api/pmd/installs');
        assert.equal(res.status, 405, method);
        assert.equal(accepted - before, 1, method);
    }
});

test('a file is served as itself', async () => {
    const res = await send('GET', '/main.js');
    assert.equal(res.status, 200);
    assert.equal(res.body, SCRIPT);
});

test('an unresolved GET is still index.html, through the self-proxy', async () => {
    for (const path of ['/', '/wiki/tiny-woods', '/api/pmd/population']) {
        const res = await send('GET', path);
        assert.equal(res.status, 200, path);
        assert.equal(res.body, INDEX, path);
    }
    const head = await send('HEAD', '/wiki/tiny-woods');
    assert.equal(head.status, 200);
});

test('by default the server sends no Content-Security-Policy', async () => {
    const res = await send('GET', '/');
    assert.equal(res.headers['content-security-policy'], undefined);
    assert.equal((await send('POST', CSP_REPORT_PATH, '{}')).status, 405);
});

test('with a policy, every response carries it enforced and reports come back from the server', async () => {
    const policy = "default-src 'self'; report-uri /__csp-report";
    const cspPort = await freePort();
    const logged = [];
    const cspServer = createE2eServer({ root, port: cspPort, csp: policy, log: line => logged.push(line) });
    await new Promise(resolve => cspServer.listen(cspPort, '127.0.0.1', resolve));
    try {
        for (const path of ['/', '/main.js', '/wiki/tiny-woods']) {
            const res = await send('GET', path, undefined, cspPort);
            assert.equal(res.status, 200, path);
            assert.equal(res.headers['content-security-policy'], policy, path);
            assert.equal(res.headers['content-security-policy-report-only'], undefined, path);
        }
        assert.deepEqual(JSON.parse((await send('GET', CSP_REPORT_PATH, undefined, cspPort)).body), []);

        const report = {
            'csp-report': {
                'document-uri': 'http://localhost:4201/',
                'effective-directive': 'connect-src',
                'blocked-uri': 'https://example.com/x',
            },
        };
        const posted = await send('POST', CSP_REPORT_PATH, JSON.stringify(report), cspPort);
        assert.equal(posted.status, 204);
        assert.deepEqual(JSON.parse((await send('GET', CSP_REPORT_PATH, undefined, cspPort)).body), [report]);
        assert.deepEqual(logged, ['connect-src blocked https://example.com/x on http://localhost:4201/']);

        // The report path is the one POST let through: the API is still refused.
        assert.equal((await send('POST', '/api/pmd/installs', '{}', cspPort)).status, 405);
    } finally {
        cspServer.close();
    }
});

test('by default /assets-local is not proxied anywhere (the community server reaches nobody)', async () => {
    const res = await send('GET', '/assets-local/particle/manifest.json');
    // The SPA fallback, as for any other unresolved GET.
    assert.equal(res.status, 200);
    assert.equal(res.body, INDEX);
});

test('with an asset upstream, /assets-local is fetched from it with no Origin, and the rest is untouched', async () => {
    const heard = [];
    const assetFetch = async (url, init) => {
        heard.push({ url, headers: init.headers });
        return new Response('{"particles":665}', { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const assetPort = await freePort();
    const assetServer = createE2eServer({ root, port: assetPort, assetUpstream: 'https://assets.example', assetFetch });
    await new Promise(resolve => assetServer.listen(assetPort, '127.0.0.1', resolve));
    try {
        const res = await new Promise((resolve, reject) => {
            const req = request({
                host: '127.0.0.1', port: assetPort, path: '/assets-local/particle/manifest.json?v=3', agent: false,
                headers: { origin: 'http://localhost:4201', referer: 'http://localhost:4201/' },
            }, answer => {
                let text = '';
                answer.setEncoding('utf8');
                answer.on('data', chunk => (text += chunk));
                answer.on('end', () => resolve({ status: answer.statusCode, body: text }));
            });
            req.once('error', reject);
            req.end();
        });
        assert.equal(res.status, 200);
        assert.equal(res.body, '{"particles":665}');
        assert.equal(heard.length, 1);
        assert.equal(heard[0].url, 'https://assets.example/particle/manifest.json?v=3');
        assert.equal(heard[0].headers.origin, undefined);
        assert.equal(heard[0].headers.referer, undefined);
        // The method gate still runs first, and the rest of the site is the build.
        assert.equal((await send('POST', '/assets-local/x.json', '{}', assetPort)).status, 405);
        assert.equal((await send('GET', '/main.js', undefined, assetPort)).body, SCRIPT);
        assert.equal(heard.length, 1);
    } finally {
        assetServer.close();
    }
});

test('PMD_E2E_PORT moves the suite off 4201, and refuses what is not a port', () => {
    assert.equal(e2ePort({}), E2E_PORT);
    assert.equal(e2ePort({ PMD_E2E_PORT: '' }), E2E_PORT);
    assert.equal(e2ePort({ PMD_E2E_PORT: '4301' }), 4301);
    for (const bad of ['80', '70000', '4301.5', 'abc']) assert.throws(() => e2ePort({ PMD_E2E_PORT: bad }), /not a port/);
});
