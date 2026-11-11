import type { Mock } from 'vitest';
import { z } from 'zod';
import { pmdRequest, refusalForStatus } from './pmd-request';

/**
 * `pmdRequest` is the one request path for api-time (audit PMD-07): these
 * pin what every service that moved onto it now gets the same way.
 */
describe('pmdRequest', () => {
    let fetchMock: Mock<(url: string, init: RequestInit) => Promise<Response>>;
    beforeEach(() => {
        fetchMock = vi.fn(async () => Response.json({ n: 1 }));
        vi.stubGlobal('fetch', fetchMock);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    const initOf = (call = 0) => fetchMock.mock.calls[call][1];
    const Shape = z.object({ n: z.number() });

    it('GETs the path on the API base with the session cookies, no body and no Content-Type', async () => {
        expect(await pmdRequest({ path: '/pmd/raid', timeoutMs: 1000 })).toEqual({ ok: true, status: 200, data: { n: 1 } });
        expect(fetchMock).toHaveBeenCalledWith('/api/pmd/raid', expect.objectContaining({ method: 'GET', credentials: 'include' }));
        expect(initOf().body).toBeUndefined();
        expect(new Headers(initOf().headers).has('Content-Type')).toBe(false);
        expect(new Headers(initOf().headers).has('Authorization')).toBe(false);
    });

    it('sends a body as JSON, with its Content-Type and any extra header', async () => {
        await pmdRequest({
            path: '/pmd/market', method: 'POST', body: { a: 1 }, headers: { 'Idempotency-Key': 'k' }, timeoutMs: 1000, cache: 'no-store',
        });
        expect(initOf()).toEqual(expect.objectContaining({ method: 'POST', body: '{"a":1}', cache: 'no-store' }));
        const headers = new Headers(initOf().headers);
        expect(headers.get('Content-Type')).toBe('application/json');
        expect(headers.get('Idempotency-Key')).toBe('k');
    });

    it('checks a 2xx body against the schema: a mismatch or a body that is not JSON is malformed', async () => {
        expect(await pmdRequest({ path: '/x', schema: Shape, timeoutMs: 1000 })).toEqual({ ok: true, status: 200, data: { n: 1 } });
        fetchMock.mockResolvedValueOnce(Response.json({ n: 'one' }));
        expect(await pmdRequest({ path: '/x', schema: Shape, timeoutMs: 1000 })).toMatchObject({ ok: false, refusal: 'malformed', status: 200 });
        fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 200 }));
        expect(await pmdRequest({ path: '/x', schema: Shape, timeoutMs: 1000 })).toMatchObject({ ok: false, refusal: 'malformed', status: 200, body: null });
    });

    it('without a schema, a 2xx with no JSON body (a 204) is data null', async () => {
        fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
        expect(await pmdRequest({ path: '/x', method: 'DELETE', timeoutMs: 1000 })).toEqual({ ok: true, status: 204, data: null });
    });

    it.each([
        [400, 'refused'],
        [403, 'refused'],
        [404, 'refused'],
        [409, 'refused'],
        [401, 'signed-out'],
        [429, 'rate-limited'],
        [500, 'unavailable'],
        [503, 'unavailable'],
    ] as const)('a %i is %s, with the refusal body and headers', async (status, refusal) => {
        fetchMock.mockResolvedValueOnce(Response.json({ code: 'why' }, { status, headers: { 'Retry-After': '30' } }));
        const result = await pmdRequest({ path: '/x', schema: Shape, timeoutMs: 1000 });
        expect(result).toMatchObject({ ok: false, refusal, status, body: { code: 'why' }, retryAfter: '30' });
        expect(!result.ok && result.headers?.get('Retry-After')).toBe('30');
    });

    it('a refusal whose body is not JSON (an edge page) has body null', async () => {
        fetchMock.mockResolvedValueOnce(new Response('<html>bad gateway</html>', { status: 502 }));
        expect(await pmdRequest({ path: '/x', timeoutMs: 1000 })).toMatchObject({ ok: false, refusal: 'unavailable', status: 502, body: null, retryAfter: null });
    });

    it('no answer is offline, and never a rejection', async () => {
        fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
        expect(await pmdRequest({ path: '/x', timeoutMs: 1000 })).toEqual({
            ok: false, refusal: 'offline', status: null, body: null, headers: null, retryAfter: null,
        });
    });

    it('renews the session once on a 401 and retries, when given one', async () => {
        fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
        const renewSession = vi.fn(async () => true);
        expect(await pmdRequest({ path: '/x', method: 'POST', body: {}, schema: Shape, timeoutMs: 1000, session: { renewSession } }))
            .toEqual({ ok: true, status: 200, data: { n: 1 } });
        expect(renewSession).toHaveBeenCalledOnce();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(initOf(1).body).toBe('{}');
    });

    it('a 401 with no session to renew is signed-out at once', async () => {
        fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
        expect(await pmdRequest({ path: '/x', timeoutMs: 1000 })).toMatchObject({ ok: false, refusal: 'signed-out', status: 401 });
        expect(fetchMock).toHaveBeenCalledOnce();
    });

    describe('the timeout', () => {
        beforeEach(() => vi.useFakeTimers());

        it('aborts the send itself', async () => {
            fetchMock.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
                init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
            }));
            const result = pmdRequest({ path: '/x', timeoutMs: 500 });
            await vi.advanceTimersByTimeAsync(500);
            expect(await result).toMatchObject({ ok: false, refusal: 'timeout', status: null });
            expect(initOf().signal?.aborted).toBe(true);
        });

        it('covers a session renewal that never answers', async () => {
            fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
            const renewSession = vi.fn(() => new Promise<boolean>(() => undefined));
            const result = pmdRequest({ path: '/x', timeoutMs: 500, session: { renewSession } });
            await vi.advanceTimersByTimeAsync(500);
            expect(await result).toMatchObject({ ok: false, refusal: 'timeout' });
        });

        it('covers a body that stalls after the headers', async () => {
            fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: () => new Promise(() => undefined) } as unknown as Response);
            const result = pmdRequest({ path: '/x', timeoutMs: 500 });
            await vi.advanceTimersByTimeAsync(500);
            expect(await result).toMatchObject({ ok: false, refusal: 'timeout' });
        });

        it('is cleared when the answer comes first', async () => {
            await pmdRequest({ path: '/x', timeoutMs: 500 });
            expect(vi.getTimerCount()).toBe(0);
        });
    });

    it("is cancelled by the caller's signal, already aborted or mid-flight", async () => {
        const early = new AbortController();
        early.abort();
        fetchMock.mockImplementationOnce(async (_url, init) => {
            if (init.signal?.aborted) throw new DOMException('aborted', 'AbortError');
            return Response.json({});
        });
        expect(await pmdRequest({ path: '/x', timeoutMs: 1000, signal: early.signal })).toMatchObject({ ok: false, refusal: 'aborted' });

        const late = new AbortController();
        fetchMock.mockImplementationOnce(() => new Promise(() => undefined));
        const result = pmdRequest({ path: '/x', timeoutMs: 1000, signal: late.signal });
        late.abort();
        expect(await result).toMatchObject({ ok: false, refusal: 'aborted' });
    });
});

describe('refusalForStatus', () => {
    it('reads a hand-made answer with no status as a definite refusal', () => {
        expect(refusalForStatus(undefined)).toBe('refused');
        expect(refusalForStatus(null)).toBe('refused');
    });
});
