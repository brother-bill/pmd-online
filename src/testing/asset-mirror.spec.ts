import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    AssetDiskCache,
    AssetMirror,
    CDN_ORIGIN,
    LOCAL_ASSET_PATH,
    MISS_TIMEOUT_MS,
    OUTAGE_MS,
    REVALIDATE_TIMEOUT_MS,
    assetMirrorDir,
    cdnUrlFor,
    isLocalAssetUrl,
    parseRange,
    type MirrorResponse,
    type MirrorRoute,
} from '../../e2e/helpers/asset-mirror-core';

/**
 * The e2e suite's CDN mirror (`e2e/helpers/asset-mirror-core.ts`), without a
 * browser: automated agent jobs cannot run Playwright, so the policy is driven here
 * through a hand-built route over a real folder on disk.
 */

const URL_A = `${CDN_ORIGIN}/sprites/0004/AnimData.json`;
const URL_B = `${CDN_ORIGIN}/feature/title/film.mp4?v=2026-10-27.1`;

type Upstream = { status: number; body: string; headers?: Record<string, string> } | Error;

interface Fulfilled {
    status: number;
    headers: Record<string, string>;
    body?: Buffer;
}

/** A Playwright `Route` reduced to what the mirror calls, with the CDN behind it scripted. */
class FakeRoute implements MirrorRoute {
    readonly fetches: { url?: string; method: string; headers: Record<string, string>; timeout: number }[] = [];
    fulfilled?: Fulfilled;
    aborted?: string;
    fellBack = false;

    constructor(
        private readonly target: { url: string; method?: string; headers?: Record<string, string> },
        private readonly upstream: () => Upstream | Promise<Upstream>,
    ) {}

    request() {
        return {
            url: () => this.target.url,
            method: () => this.target.method ?? 'GET',
            headers: () => ({
                origin: 'http://localhost:4201',
                referer: 'http://localhost:4201/',
                cookie: 'pmd-session=1',
                accept: '*/*',
                ...this.target.headers,
            }),
        };
    }

    async fetch(options: { url?: string; method: string; headers: Record<string, string>; timeout: number }): Promise<MirrorResponse> {
        this.fetches.push(options);
        const answer = await this.upstream();
        if (answer instanceof Error) throw answer;
        return {
            status: () => answer.status,
            headers: () => ({ 'content-type': 'application/json', 'content-encoding': 'gzip', ...answer.headers }),
            body: async () => Buffer.from(answer.body),
            dispose: async () => {},
        };
    }

    async fulfill(options: Fulfilled): Promise<void> {
        this.fulfilled = options;
    }

    async abort(errorCode?: string): Promise<void> {
        this.aborted = errorCode ?? 'failed';
    }

    async fallback(): Promise<void> {
        this.fellBack = true;
    }
}

describe('the e2e asset mirror', () => {
    let dir: string;
    let cache: AssetDiskCache;
    let clock: number;
    let lines: string[];

    const mirror = () => new AssetMirror({ cache, now: () => clock, log: line => lines.push(line) });

    /** One request through `m`, answered upstream by `upstream`; `cdnUrl` is the URL it stands for, when not its own. */
    async function request(
        m: AssetMirror,
        upstream: () => Upstream | Promise<Upstream>,
        target: { url?: string; method?: string; headers?: Record<string, string>; cdnUrl?: string } = {},
    ): Promise<FakeRoute> {
        const route = new FakeRoute({ url: target.url ?? URL_A, ...target }, upstream);
        await m.handle(route, target.cdnUrl);
        return route;
    }

    beforeEach(() => {
        dir = mkdtempSync(path.join(tmpdir(), 'pmd-asset-mirror-'));
        cache = new AssetDiskCache(dir);
        clock = 1_800_000_000_000;
        lines = [];
    });

    afterEach(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    it('fetches a file it has never seen, stores it, and replays it from disk after', async () => {
        const m = mirror();
        const first = await request(m, () => ({ status: 200, body: '{"frames":1}' }));
        expect(first.fetches).toHaveLength(1);
        expect(first.fetches[0].timeout).toBe(MISS_TIMEOUT_MS);
        expect(first.fulfilled?.status).toBe(200);
        expect(first.fulfilled?.body?.toString()).toBe('{"frames":1}');
        expect(first.fulfilled?.headers['access-control-allow-origin']).toBe('*');
        expect(first.fulfilled?.headers['content-type']).toBe('application/json');
        // The wire encoding is not the body on disk, and must not be replayed.
        expect(first.fulfilled?.headers['content-encoding']).toBeUndefined();
        expect(first.fulfilled?.headers['x-pmd-asset-mirror']).toBe('live');

        const upstream = vi.fn((): Upstream => ({ status: 200, body: 'changed' }));
        const second = await request(m, upstream);
        expect(upstream).not.toHaveBeenCalled();
        expect(second.fulfilled?.body?.toString()).toBe('{"frames":1}');
        expect(second.fulfilled?.headers['x-pmd-asset-mirror']).toBe('replay');
        expect(m.stats).toMatchObject({ live: 1, replay: 1, fallback: 0 });
    });

    it('never sends the CDN the page\'s Origin, Referer or cookies (the origin guard, epic 77)', async () => {
        const route = await request(mirror(), () => ({ status: 200, body: 'x' }));
        expect(route.fetches).toHaveLength(1);
        const sent = route.fetches[0].headers;
        expect(sent).not.toHaveProperty('origin');
        expect(sent).not.toHaveProperty('referer');
        expect(sent).not.toHaveProperty('cookie');
        expect(sent).toMatchObject({ accept: '*/*' });
    });

    it('answers a page\'s /assets-local request as the CDN file of the same key, keyed on the CDN URL', async () => {
        const local = `http://localhost:4201${LOCAL_ASSET_PATH}/sprites/0004/AnimData.json`;
        const m = mirror();
        const first = await request(m, () => ({ status: 200, body: '{"frames":1}' }), { url: local, cdnUrl: cdnUrlFor(local) });
        expect(first.fetches[0].url).toBe(URL_A);
        expect(first.fetches[0].headers).not.toHaveProperty('origin');
        expect(first.fulfilled?.body?.toString()).toBe('{"frames":1}');
        expect((await cache.read(URL_A))?.body.toString()).toBe('{"frames":1}');
        // A request for the CDN URL itself shares the copy (the community spec reads the same disk).
        const upstream = vi.fn((): Upstream => ({ status: 200, body: 'changed' }));
        expect((await request(m, upstream)).fulfilled?.body?.toString()).toBe('{"frames":1}');
        expect(upstream).not.toHaveBeenCalled();
    });

    it('asks the CDN again in a new process, under the short deadline, and keeps what it says', async () => {
        await request(mirror(), () => ({ status: 200, body: 'old' }));
        const next = mirror();
        const route = await request(next, () => ({ status: 200, body: 'new' }));
        expect(route.fetches[0].timeout).toBe(REVALIDATE_TIMEOUT_MS);
        expect(route.fulfilled?.body?.toString()).toBe('new');
        expect((await cache.read(URL_A))?.body.toString()).toBe('new');
    });

    it('confirms an unchanged file by touching it, not by rewriting it', async () => {
        await request(mirror(), () => ({ status: 200, body: 'same' }));
        const write = vi.spyOn(cache, 'write');
        const old = new Date(clock - 10 * 24 * 60 * 60_000);
        utimesSync(cache.fileFor(URL_A), old, old);
        clock += 1000;
        await request(mirror(), () => ({ status: 200, body: 'same' }));
        expect(write).not.toHaveBeenCalled();
        expect(await cache.prune(24 * 60 * 60_000, clock)).toBe(0);
    });

    it('serves the disk copy when the CDN times out, then stops asking for the outage window', async () => {
        await request(mirror(), () => ({ status: 200, body: 'copy' }));
        await request(mirror(), () => ({ status: 200, body: 'copy' }), { url: URL_B });
        const m = mirror();

        const failed = await request(m, () => new Error('route.fetch: Timeout 4000ms exceeded.'));
        expect(failed.fulfilled?.status).toBe(200);
        expect(failed.fulfilled?.body?.toString()).toBe('copy');
        expect(failed.fulfilled?.headers['x-pmd-asset-mirror']).toBe('fallback');
        expect(lines).toHaveLength(1);
        expect(lines[0]).toContain('Timeout 4000ms exceeded');

        // Another file it has, inside the window: not asked at all.
        const quiet = vi.fn((): Upstream => ({ status: 200, body: 'fresh' }));
        const during = await request(m, quiet, { url: URL_B });
        expect(quiet).not.toHaveBeenCalled();
        expect(during.fulfilled?.body?.toString()).toBe('copy');

        // After it, the CDN is asked again, and a healthy answer is kept.
        clock += OUTAGE_MS;
        const after = await request(m, () => ({ status: 200, body: 'fresh' }));
        expect(after.fetches).toHaveLength(1);
        expect(after.fulfilled?.body?.toString()).toBe('fresh');
        expect(m.stats).toMatchObject({ fallback: 2, live: 1 });
        expect(lines).toHaveLength(1);
    });

    it('serves the disk copy for a 5xx or a 429', async () => {
        await request(mirror(), () => ({ status: 200, body: 'copy' }));
        for (const status of [503, 429]) {
            const route = await request(mirror(), () => ({ status, body: 'busy' }));
            expect(route.fulfilled?.status).toBe(200);
            expect(route.fulfilled?.body?.toString()).toBe('copy');
        }
    });

    it('passes a 404 through as itself even with a copy on disk, so a missing asset still fails', async () => {
        await request(mirror(), () => ({ status: 200, body: 'copy' }));
        const m = mirror();
        const route = await request(m, () => ({ status: 404, body: 'Not Found', headers: { 'content-type': 'text/plain' } }));
        expect(route.fulfilled?.status).toBe(404);
        expect(route.fulfilled?.body?.toString()).toBe('Not Found');
        expect(route.fulfilled?.headers['access-control-allow-origin']).toBe('*');
        expect(m.stats.passed).toBe(1);
        // The next request is the same 404, remembered for the process like a
        // 200 is, never the old copy, and the CDN is not asked again.
        const again = await request(m, () => ({ status: 200, body: 'copy' }));
        expect(again.fetches).toHaveLength(0);
        expect(again.fulfilled?.status).toBe(404);
        expect(again.fulfilled?.body?.toString()).toBe('Not Found');
        expect(m.stats.passed).toBe(2);
        // A new process (the next run) asks again.
        const nextRun = await request(mirror(), () => ({ status: 200, body: 'uploaded' }));
        expect(nextRun.fetches).toHaveLength(1);
        expect(nextRun.fulfilled?.status).toBe(200);
    });

    it('remembers no answer that means try again', async () => {
        const m = mirror();
        for (const status of [408, 429]) {
            const url = `${URL_A}?status=${status}`;
            await request(m, () => ({ status, body: 'later' }), { url });
            const again = await request(m, () => ({ status: 200, body: 'now' }), { url });
            expect(again.fetches).toHaveLength(1);
            expect(again.fulfilled?.status).toBe(200);
        }
    });

    it('gives a file it has no copy of the short deadline while the CDN is failing', async () => {
        // Nightly run 44364007468: a new file (the beach painting) on a
        // resetting edge waited the full miss deadline, once per retry.
        await request(mirror(), () => ({ status: 200, body: 'copy' }));
        const m = mirror();
        await request(m, () => new Error('route.fetch: read ECONNRESET'));
        const miss = await request(m, () => new Error('route.fetch: Timeout 4000ms exceeded.'), { url: URL_B });
        expect(miss.fetches.map(f => f.timeout)).toEqual([REVALIDATE_TIMEOUT_MS]);
        expect(miss.aborted).toBe('timedout');
        // The window over, a healthy CDN gets the long deadline again.
        clock += OUTAGE_MS;
        const healthy = await request(m, () => ({ status: 200, body: 'new' }), { url: `${URL_B}&n=2` });
        expect(healthy.fetches.map(f => f.timeout)).toEqual([MISS_TIMEOUT_MS]);
    });

    it('opens the outage window on a failure with no copy, and on a 5xx with no copy', async () => {
        await request(mirror(), () => ({ status: 200, body: 'copy' }));
        for (const failure of [(): Upstream => new Error('read ECONNRESET'), (): Upstream => ({ status: 502, body: 'bad' })]) {
            const m = mirror();
            await request(m, failure, { url: URL_B });
            // URL_A has a copy: inside the window it is served without asking.
            const quiet = vi.fn((): Upstream => ({ status: 200, body: 'fresh' }));
            const during = await request(m, quiet);
            expect(quiet).not.toHaveBeenCalled();
            expect(during.fulfilled?.headers['x-pmd-asset-mirror']).toBe('fallback');
        }
        expect(lines.filter(line => line.includes('failed on'))).toHaveLength(2);
    });

    it('does not store anything that was not a 200', async () => {
        await request(mirror(), () => ({ status: 404, body: 'Not Found' }));
        expect(await cache.read(URL_A)).toBeNull();
    });

    it('fails a file it has no copy of the way the network would', async () => {
        const timedOut = await request(mirror(), () => new Error('route.fetch: Timeout 30000ms exceeded.'));
        expect(timedOut.aborted).toBe('timedout');
        expect(timedOut.fulfilled).toBeUndefined();
        const reset = await request(mirror(), () => new Error('read ECONNRESET'));
        expect(reset.aborted).toBe('failed');
    });

    it('fetches the whole file for a range request and answers the range from it', async () => {
        const m = mirror();
        const first = await request(m, () => ({ status: 200, body: '0123456789' }), {
            url: URL_B,
            headers: { range: 'bytes=0-', 'if-none-match': '"x"' },
        });
        expect(first.fetches[0].method).toBe('GET');
        expect(first.fetches[0].headers['range']).toBeUndefined();
        expect(first.fetches[0].headers['if-none-match']).toBeUndefined();
        // The page's origin is never passed on: the CDN's origin guard would refuse it.
        expect(first.fetches[0].headers['origin']).toBeUndefined();
        expect(first.fetches[0].headers['accept']).toBe('*/*');
        expect(first.fulfilled?.status).toBe(206);
        expect(first.fulfilled?.headers['content-range']).toBe('bytes 0-9/10');
        expect(first.fulfilled?.body?.toString()).toBe('0123456789');

        const slice = await request(m, () => new Error('not asked'), { url: URL_B, headers: { range: 'bytes=2-4' } });
        expect(slice.fulfilled?.status).toBe(206);
        expect(slice.fulfilled?.headers['content-range']).toBe('bytes 2-4/10');
        expect(slice.fulfilled?.body?.toString()).toBe('234');

        const past = await request(m, () => new Error('not asked'), { url: URL_B, headers: { range: 'bytes=10-' } });
        expect(past.fulfilled?.status).toBe(416);
        expect(past.fulfilled?.headers['content-range']).toBe('bytes */10');
    });

    it('answers a HEAD (assetsReachable) with the headers and no body', async () => {
        const m = mirror();
        const head = await request(m, () => ({ status: 200, body: 'abcdef' }), { method: 'HEAD' });
        expect(head.fetches[0].method).toBe('GET');
        expect(head.fulfilled?.status).toBe(200);
        expect(head.fulfilled?.body).toBeUndefined();
        expect(head.fulfilled?.headers['content-length']).toBe('6');
        // The GET that follows is a replay of the file the HEAD stored.
        const get = await request(m, () => new Error('not asked'));
        expect(get.fulfilled?.body?.toString()).toBe('abcdef');
    });

    it('leaves anything but GET and HEAD to the network', async () => {
        const route = await request(mirror(), () => new Error('not asked'), { method: 'OPTIONS' });
        expect(route.fellBack).toBe(true);
        expect(route.fetches).toHaveLength(0);
    });

    it('asks the CDN once for concurrent requests of one file', async () => {
        const m = mirror();
        let release!: (answer: Upstream) => void;
        const gate = new Promise<Upstream>(resolve => { release = resolve; });
        const upstream = vi.fn(() => gate);
        const routes = [new FakeRoute({ url: URL_A }, upstream), new FakeRoute({ url: URL_A, method: 'HEAD' }, upstream)];
        const handled = Promise.all(routes.map(route => m.handle(route)));
        release({ status: 200, body: 'once' });
        await handled;
        expect(upstream).toHaveBeenCalledTimes(1);
        expect(routes[0].fulfilled?.body?.toString()).toBe('once');
        expect(routes[1].fulfilled?.status).toBe(200);
    });

    it('treats a damaged entry as absent', async () => {
        await request(mirror(), () => ({ status: 200, body: 'whole' }));
        const file = cache.fileFor(URL_A);
        writeFileSync(file, readFileSync(file).subarray(0, -2));
        expect(await cache.read(URL_A)).toBeNull();
        writeFileSync(file, 'not json\nbody');
        expect(await cache.read(URL_A)).toBeNull();
        // An entry whose header names another URL is not this URL's.
        writeFileSync(file, `${JSON.stringify({ url: URL_B, headers: {}, length: 4, storedAt: 0 })}\nbody`);
        expect(await cache.read(URL_A)).toBeNull();
    });

    it('serves without a disk copy when the folder cannot be written, and says so once', async () => {
        const blocked = path.join(dir, 'blocked');
        writeFileSync(blocked, 'a file where the folder should be');
        cache = new AssetDiskCache(blocked);
        const m = mirror();
        const first = await request(m, () => ({ status: 200, body: 'a' }));
        const second = await request(m, () => ({ status: 200, body: 'b' }), { url: URL_B });
        expect(first.fulfilled?.body?.toString()).toBe('a');
        expect(second.fulfilled?.body?.toString()).toBe('b');
        expect(lines.filter(line => line.includes('could not write'))).toHaveLength(1);
    });

    it('prunes entries and stray temp files nothing has refreshed for the given age', async () => {
        await request(mirror(), () => ({ status: 200, body: 'old' }));
        await request(mirror(), () => ({ status: 200, body: 'new' }), { url: URL_B });
        const stray = path.join(dir, 'ab', 'abc.asset.123.tmp');
        mkdirSync(path.dirname(stray), { recursive: true });
        writeFileSync(stray, 'half');
        const old = new Date(clock - 40 * 24 * 60 * 60_000);
        utimesSync(cache.fileFor(URL_A), old, old);
        utimesSync(stray, old, old);
        const now = new Date(clock);
        utimesSync(cache.fileFor(URL_B), now, now);

        expect(await cache.prune(30 * 24 * 60 * 60_000, clock)).toBe(2);
        expect(await cache.read(URL_A)).toBeNull();
        expect((await cache.read(URL_B))?.body.toString()).toBe('new');
        expect(await new AssetDiskCache(path.join(dir, 'missing')).prune(1, clock)).toBe(0);
    });

    it('summarises where a worker\'s files came from', async () => {
        const m = mirror();
        await request(m, () => ({ status: 200, body: 'x' }));
        await request(m, () => ({ status: 200, body: 'x' }));
        expect(m.summary()).toBe(
            `[asset-mirror] 1 live, 1 replayed, 0 from disk while the CDN failed, 0 non-200 passed through, 0 failed with no copy (${dir})`,
        );
    });
});

describe('the /assets-local path', () => {
    it('maps a page\'s own asset URL onto the CDN key, query kept', () => {
        expect(cdnUrlFor('http://localhost:4201/assets-local/sprites/0004/AnimData.json?v=2'))
            .toBe(`${CDN_ORIGIN}/sprites/0004/AnimData.json?v=2`);
    });

    it('is a localhost request under /assets-local/, and nothing else', () => {
        expect(isLocalAssetUrl(new URL('http://localhost:4201/assets-local/a.png'))).toBe(true);
        expect(isLocalAssetUrl(new URL('http://127.0.0.1:4201/assets-local/a.png'))).toBe(true);
        expect(isLocalAssetUrl(new URL('http://localhost:4201/assets-localx/a.png'))).toBe(false);
        expect(isLocalAssetUrl(new URL('http://localhost:4201/main.js'))).toBe(false);
        expect(isLocalAssetUrl(new URL(`${CDN_ORIGIN}/assets-local/a.png`))).toBe(false);
    });
});

describe('parseRange', () => {
    it.each([
        [undefined, 10, null],
        ['bytes=0-', 10, { start: 0, end: 9 }],
        ['bytes=2-4', 10, { start: 2, end: 4 }],
        ['bytes=5-99', 10, { start: 5, end: 9 }],
        ['bytes=-3', 10, { start: 7, end: 9 }],
        ['bytes=-30', 10, { start: 0, end: 9 }],
        ['bytes=10-', 10, 'unsatisfiable'],
        ['bytes=-0', 10, 'unsatisfiable'],
        ['bytes=4-2', 10, null],
        ['bytes=0-1,4-5', 10, null],
        ['items=0-1', 10, null],
        ['bytes=-', 10, null],
    ] as const)('%s of %d bytes → %j', (header, size, expected) => {
        expect(parseRange(header, size)).toEqual(expected);
    });
});

describe('assetMirrorDir', () => {
    it('is off when the run asks for the live CDN', () => {
        expect(assetMirrorDir({ PMD_E2E_ASSETS: 'live', PMD_E2E_ASSET_CACHE: '/x' })).toBeNull();
    });

    it('takes PMD_E2E_ASSET_CACHE first, then the XDG cache home', () => {
        expect(assetMirrorDir({ PMD_E2E_ASSET_CACHE: '/srv/mirror' })).toBe(path.resolve('/srv/mirror'));
        expect(assetMirrorDir({ XDG_CACHE_HOME: '/var/cache' })).toBe(path.join('/var/cache', 'pmd-online-e2e-assets'));
    });

    it('defaults outside the checkout, under the home cache', () => {
        expect(assetMirrorDir({})).toMatch(/[/\\]\.cache[/\\]pmd-online-e2e-assets$/);
    });
});
