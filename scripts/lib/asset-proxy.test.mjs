/**
 * The same-origin asset path (scripts/lib/asset-proxy.mjs) over a real
 * upstream on loopback: what reaches the asset host carries no Origin, no
 * Referer and no cookie, and what comes back is the host's answer.
 * Run with node --test scripts/lib/asset-proxy.test.mjs (also `test:e2e-config`).
 */
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { after, before, beforeEach, describe, test } from 'node:test';
import { CDN_ORIGIN, LOCAL_ASSET_PATH, assetProxyListener, upstreamHeaders, upstreamUrl } from './asset-proxy.mjs';

/** Every request the fake asset host received. */
const received = [];
let upstream;
let upstreamOrigin;
let proxy;
let proxyPort;

function listen(server) {
    return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

/** One request to the proxy: `{ status, headers, body }`. */
function send(method, path, headers = {}) {
    return new Promise((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port: proxyPort, method, path, headers, agent: false }, res => {
            const chunks = [];
            res.on('data', chunk => chunks.push(chunk));
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
        });
        req.setTimeout(5_000, () => req.destroy(new Error(`${method} ${path} did not answer in 5s`)));
        req.once('error', reject);
        req.end();
    });
}

const FILE = '{"frames":4}';

before(async () => {
    upstream = createServer((req, res) => {
        received.push({ method: req.method, url: req.url, headers: req.headers });
        if (req.url.startsWith('/slow')) return; // never answers
        if (req.url.startsWith('/missing')) {
            res.statusCode = 404;
            res.end('no such key');
            return;
        }
        if (req.headers.range === 'bytes=0-3') {
            res.writeHead(206, { 'content-type': 'application/json', 'content-range': `bytes 0-3/${FILE.length}` });
            res.end(FILE.slice(0, 4));
            return;
        }
        res.writeHead(200, { 'content-type': 'application/json', etag: '"v1"', 'set-cookie': 'edge=1' });
        res.end(req.method === 'HEAD' ? undefined : FILE);
    });
    upstreamOrigin = `http://127.0.0.1:${await listen(upstream)}`;
    proxy = createServer(assetProxyListener({ upstream: upstreamOrigin, timeoutMs: 300 }));
    proxyPort = await listen(proxy);
});

after(() => {
    upstream.closeAllConnections();
    upstream.close();
    proxy.closeAllConnections();
    proxy.close();
});

beforeEach(() => {
    received.length = 0;
});

describe('the asset path', () => {
    test('maps /assets-local/<key> onto the asset host, query kept, and nothing else', () => {
        assert.equal(upstreamUrl('/assets-local/sprites/0004/AnimData.xml?v=2'), `${CDN_ORIGIN}/sprites/0004/AnimData.xml?v=2`);
        assert.equal(upstreamUrl('/assets-local/x', { upstream: 'http://h:1/' }), 'http://h:1/x');
        assert.equal(upstreamUrl('/assets-local'), null);
        assert.equal(upstreamUrl('/assets-localx/y'), null);
        assert.equal(upstreamUrl('/main.js'), null);
        // A climb out of the prefix is resolved before the check, so it lands outside it.
        assert.equal(upstreamUrl('/assets-local/../api/x'), null);
        assert.equal(upstreamUrl('/assets-local/%2e%2e/api/x'), null);
        assert.equal(LOCAL_ASSET_PATH, '/assets-local');
    });

    test('drops the headers that name the page: Origin, Referer, cookies, Sec-Fetch-*', () => {
        assert.deepEqual(upstreamHeaders({
            Origin: 'http://localhost:4201',
            referer: 'http://localhost:4201/',
            cookie: 'a=b',
            host: 'localhost:4201',
            'accept-encoding': 'gzip',
            'sec-fetch-site': 'same-origin',
            'sec-fetch-mode': 'cors',
            accept: '*/*',
            range: 'bytes=0-',
            'user-agent': 'Chrome',
        }), { accept: '*/*', range: 'bytes=0-', 'user-agent': 'Chrome' });
    });
});

describe('the proxy', () => {
    test('passes the file through, and the asset host never hears the page\'s origin', async () => {
        const answer = await send('GET', '/assets-local/sprites/0004/AnimData.json?v=1', {
            origin: 'http://localhost:4201',
            referer: 'http://localhost:4201/',
            cookie: 'session=secret',
        });
        assert.equal(answer.status, 200);
        assert.equal(answer.body, FILE);
        assert.equal(answer.headers['content-type'], 'application/json');
        assert.equal(answer.headers.etag, '"v1"');
        assert.equal(answer.headers['set-cookie'], undefined);
        assert.equal(answer.headers['x-pmd-asset-proxy'], upstreamOrigin);
        assert.equal(received.length, 1);
        assert.equal(received[0].url, '/sprites/0004/AnimData.json?v=1');
        assert.equal(received[0].headers.origin, undefined);
        assert.equal(received[0].headers.referer, undefined);
        assert.equal(received[0].headers.cookie, undefined);
    });

    test('a 404 is passed through as itself', async () => {
        const answer = await send('GET', '/assets-local/missing.png', { origin: 'http://localhost:4201' });
        assert.equal(answer.status, 404);
        assert.equal(answer.body, 'no such key');
        assert.equal(received[0].headers.origin, undefined);
    });

    test('a Range comes back as the host\'s 206', async () => {
        const answer = await send('GET', '/assets-local/a.json', { range: 'bytes=0-3' });
        assert.equal(answer.status, 206);
        assert.equal(answer.body, FILE.slice(0, 4));
        assert.equal(answer.headers['content-range'], `bytes 0-3/${FILE.length}`);
    });

    test('a HEAD is a HEAD upstream, with no body', async () => {
        const answer = await send('HEAD', '/assets-local/a.json');
        assert.equal(answer.status, 200);
        assert.equal(answer.body, '');
        assert.equal(received[0].method, 'HEAD');
    });

    test('an asset host that does not answer is a 504, not a hung file', async () => {
        const answer = await send('GET', '/assets-local/slow/a.json');
        assert.equal(answer.status, 504);
    });

    test('only GET and HEAD, only the asset path', async () => {
        assert.equal((await send('POST', '/assets-local/a.json')).status, 405);
        assert.equal((await send('GET', '/api/pmd/save')).status, 404);
        assert.equal(received.length, 0);
    });
});
