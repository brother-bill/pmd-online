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
import { SERVED_METHODS, createE2eServer } from './e2e-serve.mjs';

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
function send(method, path, body) {
    return new Promise((resolve, reject) => {
        const started = Date.now();
        const req = request({ host: '127.0.0.1', port, method, path, agent: false, headers: body ? { 'content-type': 'application/json' } : {} }, res => {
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
