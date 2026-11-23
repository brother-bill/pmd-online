import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AssetDiskCache } from '../../e2e/helpers/asset-mirror-core';
import {
    ASSET_FETCH_DEFAULTS,
    AssetFetchError,
    AssetFetchQueue,
    CommunityAssetSource,
    communityAssetCacheDir,
    describeAssetFailures,
    fetchOnce,
    forwardableRequestHeaders,
    isRetryableStatus,
    type AssetFetchFailure,
    type FetchLike,
    type FulfillableRoute,
} from '../../e2e/helpers/node-asset-fetch';

/**
 * The community e2e spec's asset fetch (`e2e/helpers/node-asset-fetch.ts`),
 * without a browser: automated agent jobs cannot run Playwright. Node's own `fetch` in
 * the test process (`route.fetch` went out through a browser that resolves
 * only localhost, PR 1786), through a queue: 8 at a time, 3 retries with
 * backoff on a network error, a timeout or a 5xx, never on a 404, and the
 * regular mirror's disk copy first. One run in three passed before the queue
 * (`fetch failed`, `terminated`, timeouts on ordinary files), so the rules
 * are driven here with a fake fetch and a recorded sleep; one test fetches
 * from a real HTTP server on 127.0.0.1.
 */

/** A fake answer as Node's `fetch` gives one. */
function answer(status: number, body = '', headers: Record<string, string> = {}) {
    return {
        status,
        headers: { forEach: (callback: (value: string, name: string) => void) => Object.entries(headers).forEach(([k, v]) => callback(v, k)) },
        arrayBuffer: async () => new TextEncoder().encode(body).buffer as ArrayBuffer,
    };
}

/** A fetch that answers from a script, one step per call to a URL. */
function scriptedFetch(script: Record<string, (() => ReturnType<FetchLike>)[]>): { fetchImpl: FetchLike; calls: string[] } {
    const calls: string[] = [];
    const fetchImpl: FetchLike = url => {
        calls.push(url);
        const steps = script[url];
        const step = steps?.shift() ?? (() => Promise.resolve(answer(200, `body of ${url}`)));
        return step();
    };
    return { fetchImpl, calls };
}

const networkError = () => Promise.reject(Object.assign(new Error('fetch failed'), { name: 'TypeError' }));

function recordingRoute() {
    const recorded: { fulfilled?: { status: number; headers: Record<string, string>; body?: Buffer }; aborted?: string } = {};
    const route: FulfillableRoute = {
        fulfill: async options => {
            recorded.fulfilled = options;
        },
        abort: async errorCode => {
            recorded.aborted = errorCode ?? 'aborted';
        },
    };
    return { route, recorded };
}

describe('AssetFetchQueue', () => {
    it('holds the defaults the spec runs on: 8 at a time, 3 retries, 30s an attempt', () => {
        expect(ASSET_FETCH_DEFAULTS.concurrency).toBe(8);
        expect(ASSET_FETCH_DEFAULTS.retries).toBe(3);
        expect(ASSET_FETCH_DEFAULTS.backoffMs).toEqual([500, 1_500, 4_000]);
        expect(ASSET_FETCH_DEFAULTS.timeoutMs).toBe(30_000);
    });

    it('never has more than its concurrency in flight, and finishes every one', async () => {
        const releases: (() => void)[] = [];
        let inFlight = 0;
        let peak = 0;
        const fetchImpl: FetchLike = () => new Promise(resolve => {
            inFlight++;
            peak = Math.max(peak, inFlight);
            releases.push(() => {
                inFlight--;
                resolve(answer(200, 'ok'));
            });
        });
        const queue = new AssetFetchQueue({ fetchImpl, concurrency: 8 });
        const all = Promise.all(Array.from({ length: 20 }, (_, i) => queue.fetch(`https://cdn.test/${i}.png`)));
        // Let the first wave start, then release one at a time.
        for (let released = 0; released < 20; released++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            expect(inFlight).toBeLessThanOrEqual(8);
            releases.shift()?.();
        }
        const answers = await all;
        expect(answers).toHaveLength(20);
        expect(answers.every(a => a.status === 200)).toBe(true);
        expect(peak).toBe(8);
        expect(queue.stats.maxInFlight).toBe(8);
    });

    it('retries a network error with backoff, then hands back the answer', async () => {
        const url = 'https://cdn.test/ui/menu-border/MenuBorder-0.png';
        const { fetchImpl, calls } = scriptedFetch({ [url]: [networkError, networkError] });
        const slept: number[] = [];
        const queue = new AssetFetchQueue({ fetchImpl, sleep: async ms => void slept.push(ms) });
        const got = await queue.fetch(url);
        expect(got.status).toBe(200);
        expect(calls).toHaveLength(3);
        expect(slept).toEqual([500, 1_500]);
        expect(queue.stats).toMatchObject({ attempts: 3, retries: 2 });
    });

    it('retries a 5xx, a 429 and a timeout, and never a 404', async () => {
        expect([500, 502, 503, 429, 408].every(isRetryableStatus)).toBe(true);
        expect([200, 206, 304, 400, 403, 404, 410].some(isRetryableStatus)).toBe(false);

        const flaky = 'https://cdn.test/feature/main-menu/1.png';
        const missing = 'https://cdn.test/ui/type-icons.png';
        const slow = 'https://cdn.test/item/Gummi_Brown.None.png';
        const timeout = () => Promise.reject(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }));
        const { fetchImpl, calls } = scriptedFetch({
            [flaky]: [() => Promise.resolve(answer(503)), () => Promise.resolve(answer(429))],
            [missing]: [() => Promise.resolve(answer(404, 'missing'))],
            [slow]: [timeout],
        });
        const queue = new AssetFetchQueue({ fetchImpl, sleep: async () => undefined });
        expect((await queue.fetch(flaky)).status).toBe(200);
        expect((await queue.fetch(missing)).status).toBe(404);
        expect((await queue.fetch(slow)).status).toBe(200);
        expect(calls.filter(url => url === flaky)).toHaveLength(3);
        expect(calls.filter(url => url === missing)).toHaveLength(1);
        expect(calls.filter(url => url === slow)).toHaveLength(2);
    });

    it('gives up after 3 retries, naming every attempt', async () => {
        const url = 'https://cdn.test/a.png';
        const terminated = () => Promise.reject(Object.assign(new Error('terminated'), { name: 'TypeError' }));
        const { fetchImpl, calls } = scriptedFetch({ [url]: [networkError, terminated, () => Promise.resolve(answer(502)), networkError] });
        const slept: number[] = [];
        const queue = new AssetFetchQueue({ fetchImpl, sleep: async ms => void slept.push(ms) });
        const error = await queue.fetch(url).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(AssetFetchError);
        expect((error as AssetFetchError).attempts).toEqual([
            'TypeError: fetch failed', 'TypeError: terminated', 'HTTP 502', 'TypeError: fetch failed',
        ]);
        expect(calls).toHaveLength(4);
        expect(slept).toEqual([500, 1_500, 4_000]);
    });

    it('gives back its slot during a backoff, so a retrying file holds nobody up', async () => {
        const failing = 'https://cdn.test/failing.png';
        const { fetchImpl, calls } = scriptedFetch({ [failing]: [networkError] });
        let wake!: () => void;
        const queue = new AssetFetchQueue({ fetchImpl, concurrency: 1, sleep: () => new Promise(resolve => { wake = resolve; }) });
        const first = queue.fetch(failing);
        await new Promise(resolve => setTimeout(resolve, 0));
        // The failing file is asleep in its backoff; another file gets the one slot.
        expect((await queue.fetch('https://cdn.test/other.png')).status).toBe(200);
        wake();
        expect((await first).status).toBe(200);
        expect(calls).toEqual([failing, 'https://cdn.test/other.png', failing]);
    });

    it('shares one fetch between two requests for the same file', async () => {
        const { fetchImpl, calls } = scriptedFetch({});
        const queue = new AssetFetchQueue({ fetchImpl });
        const [a, b] = await Promise.all([queue.fetch('https://cdn.test/x.png'), queue.fetch('https://cdn.test/x.png')]);
        expect(a).toBe(b);
        expect(calls).toHaveLength(1);
    });
});

describe('CommunityAssetSource', () => {
    let dir: string;

    beforeEach(() => {
        dir = mkdtempSync(path.join(tmpdir(), 'community-assets-'));
    });

    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('fetches a miss, writes it to the mirror\'s disk, and the next run fetches nothing', async () => {
        const url = 'https://cdn.test/sprites/manifest.json';
        const first = scriptedFetch({ [url]: [() => Promise.resolve(answer(200, '{"ok":true}', { 'content-type': 'application/json', etag: '"v1"' }))] });
        const run1 = new CommunityAssetSource(new AssetFetchQueue({ fetchImpl: first.fetchImpl }), new AssetDiskCache(dir));
        const one = recordingRoute();
        await run1.answer(one.route, url, { method: 'GET', headers: {} });
        expect(one.recorded.fulfilled?.status).toBe(200);
        expect(one.recorded.fulfilled?.body?.toString()).toBe('{"ok":true}');
        expect(run1.stats).toMatchObject({ fromDisk: 0, fetched: 1 });

        // A second run (a new source, a new queue) over the same disk.
        const second = scriptedFetch({});
        const run2 = new CommunityAssetSource(new AssetFetchQueue({ fetchImpl: second.fetchImpl }), new AssetDiskCache(dir));
        const two = recordingRoute();
        await run2.answer(two.route, url, { method: 'GET', headers: {} });
        expect(second.calls).toEqual([]);
        expect(run2.stats).toMatchObject({ fromDisk: 1, fetched: 0 });
        expect(two.recorded.fulfilled?.body?.toString()).toBe('{"ok":true}');
        expect(two.recorded.fulfilled?.headers['content-type']).toBe('application/json');
        expect(two.recorded.fulfilled?.headers['etag']).toBe('"v1"');
    });

    it('passes a 404 through as itself, asks once, and stores nothing', async () => {
        const url = 'https://cdn.test/ui/type-icons.png';
        const { fetchImpl, calls } = scriptedFetch({ [url]: [() => Promise.resolve(answer(404, 'missing'))] });
        const source = new CommunityAssetSource(new AssetFetchQueue({ fetchImpl }), new AssetDiskCache(dir));
        for (let i = 0; i < 2; i++) {
            const { route, recorded } = recordingRoute();
            await source.answer(route, url, { method: 'GET', headers: {} });
            expect(recorded.fulfilled?.status).toBe(404);
        }
        expect(calls).toHaveLength(1);
        expect(source.failures).toEqual([]);
        expect(await new AssetDiskCache(dir).read(url)).toBeNull();
    });

    it('answers a Range as a 206 and a HEAD without a body', async () => {
        const url = 'https://cdn.test/video/a.webm';
        const { fetchImpl } = scriptedFetch({ [url]: [() => Promise.resolve(answer(200, '0123456789'))] });
        const source = new CommunityAssetSource(new AssetFetchQueue({ fetchImpl }), new AssetDiskCache(dir));
        const ranged = recordingRoute();
        await source.answer(ranged.route, url, { method: 'GET', headers: { range: 'bytes=2-5' } });
        expect(ranged.recorded.fulfilled?.status).toBe(206);
        expect(ranged.recorded.fulfilled?.body?.toString()).toBe('2345');
        expect(ranged.recorded.fulfilled?.headers['content-range']).toBe('bytes 2-5/10');
        const head = recordingRoute();
        await source.answer(head.route, url, { method: 'HEAD', headers: {} });
        expect(head.recorded.fulfilled?.status).toBe(200);
        expect(head.recorded.fulfilled?.body).toBeUndefined();
    });

    it('a file still failing after its retries is recorded, aborted, and never throws', async () => {
        const url = 'https://cdn.test/item/Gummi_Brown.None.png';
        const { fetchImpl } = scriptedFetch({ [url]: [networkError, networkError, networkError, networkError] });
        const failures: AssetFetchFailure[] = [];
        const source = new CommunityAssetSource(new AssetFetchQueue({ fetchImpl, sleep: async () => undefined }), null, failures);
        const { route, recorded } = recordingRoute();
        await expect(source.answer(route, url, { method: 'GET', headers: {} })).resolves.toBeUndefined();
        expect(recorded.aborted).toBe('failed');
        expect(failures).toHaveLength(1);
        expect(failures[0].url).toBe(url);
        expect(failures[0].error).toMatch(/AssetFetchError: 4 attempt\(s\): TypeError: fetch failed/);
        expect(describeAssetFailures(failures)).toContain(url);
    });

    it('works with no disk at all', async () => {
        const { fetchImpl, calls } = scriptedFetch({});
        const source = new CommunityAssetSource(new AssetFetchQueue({ fetchImpl }), null);
        const { route, recorded } = recordingRoute();
        await source.answer(route, 'https://cdn.test/x.png', { method: 'GET', headers: {} });
        expect(recorded.fulfilled?.status).toBe(200);
        expect(calls).toHaveLength(1);
    });
});

describe('fetchOnce, over a real HTTP server', () => {
    let server: Server;
    let origin: string;
    let seen: Record<string, string | string[] | undefined>[];

    beforeEach(async () => {
        seen = [];
        server = createServer((req, res) => {
            seen.push(req.headers);
            const body = gzipSync(Buffer.from('{"ok":true}'));
            res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip', 'content-length': body.length });
            res.end(body);
        });
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterEach(async () => {
        await new Promise<void>(resolve => server.close(() => resolve()));
    });

    it('decodes the body and drops the wire headers and the page\'s own', async () => {
        const got = await fetchOnce(`${origin}/sprites/manifest.json`, {
            headers: { accept: 'application/json', origin: 'http://localhost:4202', range: 'bytes=0-1' },
            timeoutMs: 5_000,
        });
        expect(got.status).toBe(200);
        expect(got.body.toString()).toBe('{"ok":true}');
        expect(got.headers['content-encoding']).toBeUndefined();
        expect(got.headers['content-length']).toBeUndefined();
        expect(seen[0]['origin']).toBeUndefined();
        // Always the whole file: a Range is answered from the bytes.
        expect(seen[0]['range']).toBeUndefined();
        expect(seen[0]['accept']).toBe('application/json');
    });
});

describe('the small parts', () => {
    it('drops the request headers a hop must not carry', () => {
        expect(forwardableRequestHeaders({
            host: 'localhost:4202', origin: 'http://localhost:4202', referer: 'http://localhost:4202/', cookie: 'a=b',
            'accept-encoding': 'br', ':authority': 'x', accept: '*/*', range: 'bytes=0-', 'if-none-match': '"v1"',
        })).toEqual({ accept: '*/*' });
    });

    it('reuses the regular mirror\'s folder, PMD_E2E_ASSETS=live or not', () => {
        expect(communityAssetCacheDir({ PMD_E2E_ASSETS: 'live' }, '/home/runner')).toBe('/home/runner/.cache/pmd-online-e2e-assets');
        expect(communityAssetCacheDir({ XDG_CACHE_HOME: '/xdg' }, '/home/runner')).toBe('/xdg/pmd-online-e2e-assets');
        expect(communityAssetCacheDir({ PMD_E2E_ASSET_CACHE: '/mnt/assets', PMD_E2E_ASSETS: 'live' }, '/home/runner')).toBe('/mnt/assets');
    });

    it('names the files in one message, the first five', () => {
        const failures = Array.from({ length: 7 }, (_, i) => ({ url: `https://cdn.test/${i}.png`, error: 'AssetFetchError: 4 attempt(s)' }));
        const message = describeAssetFailures(failures);
        expect(message).toMatch(/could not fetch 7 asset\(s\)/);
        expect(message).toContain('https://cdn.test/4.png: AssetFetchError: 4 attempt(s)');
        expect(message).not.toContain('https://cdn.test/5.png');
        expect(message).toContain('and 2 more');
    });
});
