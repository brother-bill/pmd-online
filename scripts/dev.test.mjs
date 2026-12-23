// `scripts/dev.mjs`: where `pnpm dev` finds the asset folder, what it says
// about it, and that the server it starts answers the dev build's asset path.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
    ASSET_DIR_ENV,
    API_DEFAULT, API_PATH, API_URL_ENV, ASSET_PATH,
    ASSET_PROBE,
    createAssetServer,
    describeAssetDir,
    proxyConfig,
    resolveAssetDir,
} from './dev.mjs';

const made = [];
function folder() {
    const dir = mkdtempSync(join(tmpdir(), 'pmd-dev-test-'));
    made.push(dir);
    return dir;
}

afterEach(() => {
    while (made.length) rmSync(made.pop(), { recursive: true, force: true });
});

describe('the asset folder', () => {
    it('is assets-local/ in the app unless PMD_ASSETS_DIR names another', () => {
        assert.equal(resolveAssetDir({}, '/app'), resolve('/app/assets-local'));
        assert.equal(resolveAssetDir({ [ASSET_DIR_ENV]: '  ' }, '/app'), resolve('/app/assets-local'));
        assert.equal(resolveAssetDir({ [ASSET_DIR_ENV]: '/data/pmd-assets' }, '/app'), resolve('/data/pmd-assets'));
    });

    it('missing or empty: says how to get one, and how to borrow the CDN meanwhile', () => {
        for (const dir of [join(folder(), 'nope'), folder()]) {
            const { level, lines } = describeAssetDir(dir);
            assert.equal(level, 'missing');
            const text = lines.join('\n');
            assert.match(text, /README\.md, "Assets"/);
            assert.match(text, new RegExp(ASSET_DIR_ENV));
            assert.match(text, /\?assets=https:\/\/assets\.tahatime\.com/);
        }
    });

    it('partial: a tree without the particle manifest gets one line, not the instructions', () => {
        const dir = folder();
        mkdirSync(join(dir, 'item'));
        const { level, lines } = describeAssetDir(dir);
        assert.equal(level, 'partial');
        assert.equal(lines.length, 1);
    });

    it('complete: the particle manifest is there', () => {
        const dir = folder();
        mkdirSync(join(dir, 'particle'));
        writeFileSync(join(dir, ASSET_PROBE), '{}');
        assert.equal(describeAssetDir(dir).level, 'ok');
    });
});

describe('the server', () => {
    it('proxies the asset path to itself on loopback and the API to api-time, and nothing else', () => {
        const proxy = proxyConfig(5123, {});
        assert.deepEqual(Object.keys(proxy), [ASSET_PATH, API_PATH]);
        assert.equal(proxy[ASSET_PATH].target, 'http://127.0.0.1:5123');
        assert.equal(proxy[API_PATH].target, API_DEFAULT);
        assert.equal(proxyConfig(5123, { [API_URL_ENV]: 'http://127.0.0.1:3999' })[API_PATH].target, 'http://127.0.0.1:3999');
    });

    it('answers /assets-local/<key> from the folder, uncached, and 404s the rest', async () => {
        const dir = folder();
        mkdirSync(join(dir, 'particle'));
        writeFileSync(join(dir, ASSET_PROBE), '{"ok":true}');
        const { server, work } = createAssetServer(dir);
        made.push(work);
        writeFileSync(join(work, 'proxy.conf.json'), '{}');
        const port = await new Promise(done => server.listen(0, '127.0.0.1', () => done(server.server.address().port)));
        const get = path => new Promise((done, fail) => {
            request({ host: '127.0.0.1', port, path }, res => {
                let body = '';
                res.on('data', chunk => (body += chunk));
                res.on('end', () => done({ status: res.statusCode, headers: res.headers, body }));
            }).on('error', fail).end();
        });
        try {
            const hit = await get(`${ASSET_PATH}/${ASSET_PROBE}`);
            assert.equal(hit.status, 200);
            assert.equal(hit.body, '{"ok":true}');
            assert.match(String(hit.headers['cache-control']), /no-cache|no-store/);
            assert.equal((await get(`${ASSET_PATH}/particle/missing.json`)).status, 404);
            assert.equal((await get('/proxy.conf.json')).status, 404);
        } finally {
            server.close();
        }
    });
});
