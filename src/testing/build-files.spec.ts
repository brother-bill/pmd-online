import { describe, expect, it, vi } from 'vitest';
import { BuildFileSource, isBuildFileUrl, type BuildFileRoute } from '../../e2e/helpers/build-files';
import { AssetFetchQueue, type FetchLike } from '../../e2e/helpers/node-asset-fetch';

/**
 * The served build, fetched by Node for the page (`e2e/helpers/build-files.ts`):
 * without a browser, over a hand-built route and a scripted server.
 */

const CHUNK = 'http://localhost:4201/chunk-A1B2C3D4.js';

const fakeRoute = () => ({
    fulfill: vi.fn<BuildFileRoute['fulfill']>().mockResolvedValue(undefined),
    abort: vi.fn<BuildFileRoute['abort']>().mockResolvedValue(undefined),
    fallback: vi.fn<BuildFileRoute['fallback']>().mockResolvedValue(undefined),
});

const server = (status = 200, body = 'export {}', headers: Record<string, string> = {}) =>
    vi.fn<FetchLike>(async () => {
        const answer = new Response(body, { status, headers });
        return { status: answer.status, headers: answer.headers, arrayBuffer: () => answer.arrayBuffer() };
    });

const source = (fetchImpl: FetchLike, log: (line: string) => void = () => undefined) =>
    new BuildFileSource(new AssetFetchQueue({ fetchImpl, retries: 0 }), log);

const GET = { method: 'GET', headers: {} };

describe('isBuildFileUrl', () => {
    it.each([CHUNK, 'http://localhost:4201/?title=0', 'http://127.0.0.1:4201/i18n/en.json?v=1'])('takes %s', url => {
        expect(isBuildFileUrl(new URL(url))).toBe(true);
    });

    it.each([
        ['an asset, which is the mirror\'s', 'http://localhost:4201/assets-local/sprites/0004/AnimData.json'],
        ['an API call, which a spec routes', 'http://localhost:4201/api/pmd/save'],
        ['another host', 'https://assets.tahatime.com/chunk-A1B2C3D4.js'],
    ])('leaves %s', (_what, url) => {
        expect(isBuildFileUrl(new URL(url))).toBe(false);
    });
});

describe('BuildFileSource', () => {
    it('hands the page the server\'s status, headers and bytes', async () => {
        const route = fakeRoute();
        const csp = { 'content-type': 'text/javascript', 'content-security-policy': "default-src 'self'" };
        await source(server(200, 'export const a = 1;', csp)).answer(route, CHUNK, GET);
        const answered = route.fulfill.mock.calls[0][0];
        expect(answered.status).toBe(200);
        expect(answered.headers).toMatchObject(csp);
        expect(answered.body?.toString()).toBe('export const a = 1;');
        expect(route.fallback).not.toHaveBeenCalled();
    });

    it('asks the server for a file once a worker, reloads included', async () => {
        const fetchImpl = server();
        const files = source(fetchImpl);
        const routes = [fakeRoute(), fakeRoute(), fakeRoute()];
        await Promise.all(routes.slice(0, 2).map(route => files.answer(route, CHUNK, GET)));
        await files.answer(routes[2], CHUNK, GET);
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        for (const route of routes) expect(route.fulfill).toHaveBeenCalledTimes(1);
    });

    it('passes a refusal on as itself and asks again next time', async () => {
        const fetchImpl = server(404, 'gone');
        const files = source(fetchImpl);
        const route = fakeRoute();
        await files.answer(route, CHUNK, GET);
        await files.answer(fakeRoute(), CHUNK, GET);
        expect(route.fulfill.mock.calls[0][0].status).toBe(404);
        expect(fetchImpl).toHaveBeenCalledTimes(2);
    });

    it('leaves anything but a GET to the browser', async () => {
        const fetchImpl = server();
        const route = fakeRoute();
        await source(fetchImpl).answer(route, 'http://localhost:4201/__csp-report', { method: 'POST', headers: {} });
        expect(route.fallback).toHaveBeenCalledTimes(1);
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('says so and lets the browser ask when the server cannot be reached', async () => {
        const lines: string[] = [];
        const route = fakeRoute();
        const down = vi.fn<FetchLike>().mockRejectedValue(new Error('ECONNREFUSED'));
        await source(down, line => lines.push(line)).answer(route, CHUNK, GET);
        expect(route.fallback).toHaveBeenCalledTimes(1);
        expect(route.fulfill).not.toHaveBeenCalled();
        expect(lines.join()).toContain('ECONNREFUSED');
    });

    it('does not fail the test when the page left before its file came', async () => {
        const route = fakeRoute();
        route.fulfill.mockRejectedValue(new Error('Target page, context or browser has been closed'));
        await expect(source(server()).answer(route, CHUNK, GET)).resolves.toBeUndefined();
    });
});
