import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    describeAssetFailures,
    fetchInNode,
    forwardableRequestHeaders,
    fulfillFromNode,
    type AssetFetchFailure,
    type FulfillableRoute,
} from '../../e2e/helpers/node-asset-fetch';

/**
 * The community e2e spec's asset fetch (`e2e/helpers/node-asset-fetch.ts`),
 * without a browser: fleet jobs cannot run Playwright. It is Node's own
 * `fetch` in the test process, because `route.fetch` went out through a
 * context whose browser resolves only localhost and was reset on every CDN
 * file (PR 1786, `PMD_E2E_ASSETS=live`). A real HTTP server on 127.0.0.1
 * stands in for the CDN, so the fetch here is the real one.
 */

/** What `fulfillFromNode` did with the route. */
interface Recorded {
    fulfilled?: { status: number; headers: Record<string, string>; body?: Buffer };
    aborted?: string;
}

function recordingRoute(): { route: FulfillableRoute; recorded: Recorded } {
    const recorded: Recorded = {};
    return {
        recorded,
        route: {
            fulfill: async options => {
                recorded.fulfilled = options;
            },
            abort: async errorCode => {
                recorded.aborted = errorCode ?? 'aborted';
            },
        },
    };
}

describe('the community spec fetches its assets in Node', () => {
    let server: Server;
    let origin: string;
    let seen: { method?: string; headers: Record<string, string | string[] | undefined> }[];

    beforeEach(async () => {
        seen = [];
        server = createServer((req, res) => {
            seen.push({ method: req.method, headers: req.headers });
            if (req.url === '/sprites/manifest.json') {
                // Compressed on the wire, as the CDN sends it.
                const body = gzipSync(Buffer.from('{"ok":true}'));
                res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip', 'content-length': body.length, etag: '"v1"' });
                res.end(body);
                return;
            }
            res.writeHead(404, { 'content-type': 'text/plain' });
            res.end('missing');
        });
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterEach(async () => {
        await new Promise<void>(resolve => server.close(() => resolve()));
    });

    it('answers the route with the file\'s status, headers and decoded body', async () => {
        const { route, recorded } = recordingRoute();
        const failures: AssetFetchFailure[] = [];
        await fulfillFromNode(route, `${origin}/sprites/manifest.json`, {
            method: 'GET',
            headers: { accept: 'application/json', origin: 'http://localhost:4202', host: 'localhost:4202' },
            timeoutMs: 5_000,
        }, failures);
        expect(failures).toEqual([]);
        expect(recorded.aborted).toBeUndefined();
        expect(recorded.fulfilled?.status).toBe(200);
        expect(recorded.fulfilled?.body?.toString('utf8')).toBe('{"ok":true}');
        // Node decoded it, so the page must not be told to decode it again.
        expect(recorded.fulfilled?.headers['content-encoding']).toBeUndefined();
        expect(recorded.fulfilled?.headers['content-length']).toBeUndefined();
        expect(recorded.fulfilled?.headers['content-type']).toBe('application/json');
        expect(recorded.fulfilled?.headers['etag']).toBe('"v1"');
        expect(recorded.fulfilled?.headers['access-control-allow-origin']).toBe('*');
        // The page's own origin and host never go to the CDN.
        expect(seen[0].headers['origin']).toBeUndefined();
        expect(seen[0].headers['host']).toBe(new URL(origin).host);
        expect(seen[0].headers['accept']).toBe('application/json');
    });

    it('passes a 404 through as itself: a missing asset is the CDN\'s content, not a fetch failure', async () => {
        const { route, recorded } = recordingRoute();
        const failures: AssetFetchFailure[] = [];
        await fulfillFromNode(route, `${origin}/ui/type-icons.png`, { method: 'GET', headers: {}, timeoutMs: 5_000 }, failures);
        expect(failures).toEqual([]);
        expect(recorded.fulfilled?.status).toBe(404);
    });

    it('answers a HEAD without a body', async () => {
        const { route, recorded } = recordingRoute();
        await fulfillFromNode(route, `${origin}/sprites/manifest.json`, { method: 'HEAD', headers: {}, timeoutMs: 5_000 }, []);
        expect(seen[0].method).toBe('HEAD');
        expect(recorded.fulfilled?.status).toBe(200);
        expect(recorded.fulfilled?.body).toBeUndefined();
    });

    it('records a fetch that fails, aborts the request and never throws', async () => {
        const { route, recorded } = recordingRoute();
        const failures: AssetFetchFailure[] = [];
        const reset = () => Promise.reject(Object.assign(new Error('read ECONNRESET'), { name: 'TypeError' }));
        await expect(
            fulfillFromNode(route, 'https://assets.example.test/x.png', { method: 'GET', headers: {}, timeoutMs: 5_000 }, failures, reset),
        ).resolves.toBeUndefined();
        expect(recorded.aborted).toBe('failed');
        expect(recorded.fulfilled).toBeUndefined();
        expect(failures).toEqual([{ url: 'https://assets.example.test/x.png', error: 'TypeError: read ECONNRESET' }]);
    });

    it('gives up after its bound, as a failure', async () => {
        const failures: AssetFetchFailure[] = [];
        const never = (_url: string, init: { signal: AbortSignal }) => new Promise<never>((_resolve, reject) => {
            init.signal.addEventListener('abort', () => reject(init.signal.reason as Error));
        });
        await fulfillFromNode(recordingRoute().route, `${origin}/slow`, { method: 'GET', headers: {}, timeoutMs: 20 }, failures, never);
        expect(failures).toHaveLength(1);
        expect(failures[0].error).toMatch(/TimeoutError/);
    });

    it('reads as a MirrorResponse for the asset mirror', async () => {
        const answer = await fetchInNode(`${origin}/sprites/manifest.json`, { timeoutMs: 5_000 });
        expect(answer.status()).toBe(200);
        expect((await answer.body()).toString('utf8')).toBe('{"ok":true}');
        expect(answer.headers()['etag']).toBe('"v1"');
        await expect(answer.dispose()).resolves.toBeUndefined();
    });

    it('drops the request headers a hop must not carry', () => {
        expect(forwardableRequestHeaders({
            host: 'localhost:4202', origin: 'http://localhost:4202', referer: 'http://localhost:4202/', cookie: 'a=b',
            'accept-encoding': 'br', ':authority': 'x', accept: '*/*', range: 'bytes=0-',
        })).toEqual({ accept: '*/*', range: 'bytes=0-' });
    });

    it('names the files in one message, the first five', () => {
        const failures = Array.from({ length: 7 }, (_, i) => ({ url: `https://cdn.test/${i}.png`, error: 'TypeError: read ECONNRESET' }));
        const message = describeAssetFailures(failures);
        expect(message).toMatch(/could not fetch 7 asset\(s\)/);
        expect(message).toContain('https://cdn.test/4.png: TypeError: read ECONNRESET');
        expect(message).not.toContain('https://cdn.test/5.png');
        expect(message).toContain('and 2 more');
    });
});
