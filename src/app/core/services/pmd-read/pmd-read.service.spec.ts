import { HttpClient } from '@angular/common/http';
import type { HttpContext } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { answerPmdApi } from '../../../../testing/pmd-api-testing';
import { MARKET } from '../../../shared/config/balance.config';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { PmdReadService } from './pmd-read.service';

describe('PmdReadService', () => {
    let reads: PmdReadService;
    let account: number | null;
    let now: number;
    let fetchMock: ReturnType<typeof vi.fn>;
    const parse = (body: unknown) => typeof body === 'number' ? body : null;
    const get = (path = '/pmd/vault') => reads.read(path, parse);

    beforeEach(() => {
        TestBed.resetTestingModule();
        account = 1;
        now = Date.parse('2026-09-17T12:00:00Z');
        vi.spyOn(Date, 'now').mockImplementation(() => now);
        fetchMock = vi.fn().mockImplementation(async () => Response.json(42));
        vi.stubGlobal('fetch', fetchMock);
        TestBed.configureTestingModule({ providers: [{
            provide: PmdAuthService,
            useValue: {
                isSignedIn: () => account !== null,
                user: () => (account === null ? null : { id: account }),
                accountVersion: 0,
                renewSession: async () => false,
            },
        }] });
        reads = TestBed.inject(PmdReadService);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('shares four concurrent vault reads and subsequent visits until the TTL expires', async () => {
        const results = await Promise.all([get(), get(), get(), get()]);
        expect(results).toEqual(Array.from({ length: 4 }, () => ({ data: 42, source: 'server' })));
        await get();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        now += MARKET.readCacheMs;
        await get();
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('keys pages and filters separately while sharing revisits', async () => {
        for (const query of ['?cursor=one', '?cursor=two', '?kind=item', '?cursor=one']) {
            await get(`/pmd/market${query}`);
        }
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('retains last good data and briefly caches failures, including malformed responses', async () => {
        await get();
        now += MARKET.readCacheMs;
        fetchMock.mockResolvedValue(Response.json({ wrong: 'shape' }));
        expect(await get()).toEqual({ data: 42, source: 'local' });
        expect(await get()).toEqual({ data: 42, source: 'local' });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it.each([
        ['90', 90_000],
        ['Thu, 17 Sep 2026 12:01:30 GMT', 90_000],
        ['invalid', MARKET.readBackoffMs],
        ['0', MARKET.readBackoffMs],
    ])('honors Retry-After %s across all read endpoints', async (retryAfter, delay) => {
        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
            statusCode: 429, message: 'ThrottlerException: Too Many Requests',
        }), { status: 429, headers: { 'Retry-After': retryAfter, 'cf-ray': 'proxied' } }));
        // `status` carries the refusal: a 429 is the server answering, not a
        // cache hit, and a caller that reports failures has to be able to tell
        // those apart. See PmdReadResult.
        expect(await get()).toEqual({ data: null, source: 'local', status: 429 });
        expect(reads.lastRateLimit()?.origin).toBe('nestjs');
        expect(reads.rateLimited()).toBe(true);
        for (const path of ['/pmd/vault', '/pmd/market', '/pmd/market/mine', '/pmd/import', '/pmd/parcels', '/pmd/registry/attestation']) {
            await get(path);
        }
        expect(fetchMock).toHaveBeenCalledTimes(1);
        now += delay - 1;
        await get();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        now++;
        expect(await get()).toEqual({ data: 42, source: 'server' });
        expect(reads.rateLimited()).toBe(false);
    });

    it('backs off exponentially on edge 429s without Retry-After and never retries on its own', async () => {
        fetchMock.mockImplementation(async () => new Response('<html>cloudflare</html>', {
            status: 429, headers: { 'cf-ray': 'edge' },
        }));
        await get();
        expect(reads.lastRateLimit()?.origin).toBe('cloudflare');
        now += MARKET.readBackoffMs;
        await get();
        now += MARKET.readBackoffMs;
        await get();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        now += MARKET.readBackoffMs;
        await get();
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('invalidates a read already in flight so a write cannot resurrect old balances', async () => {
        let resolve!: (response: Response) => void;
        fetchMock.mockImplementationOnce(() => new Promise<Response>(done => { resolve = done; }));
        const old = get();
        await Promise.resolve();
        reads.invalidate();
        expect(await get()).toEqual({ data: 42, source: 'server' });
        resolve(Response.json(1));
        expect(await old).toEqual({ data: null, source: 'local' });
        expect(await get()).toEqual({ data: 42, source: 'server' });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('drops only the paths a write names when it names any', async () => {
        await get('/pmd/vault');
        await get('/pmd/registry/attestation');
        expect(fetchMock).toHaveBeenCalledTimes(2);

        // A register write changes what the register says and nothing else.
        // Clearing the Post's listings too meant re-fetching them out of the
        // same rate-limited budget the write had just spent.
        reads.invalidate(['/pmd/registry']);
        await get('/pmd/vault');
        expect(fetchMock).toHaveBeenCalledTimes(2);
        await get('/pmd/registry/attestation');
        expect(fetchMock).toHaveBeenCalledTimes(3);

        // A caller that cannot name what it changed still clears everything.
        reads.invalidate();
        await get('/pmd/vault');
        expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it('does not serve private data across sign-out or account changes', async () => {
        await get();
        account = null;
        expect(await get()).toEqual({ data: null, source: 'local' });
        account = 2;
        fetchMock.mockResolvedValueOnce(Response.json(7));
        expect(await get()).toEqual({ data: 7, source: 'server' });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('sends nothing while signed out', async () => {
        account = null;
        expect(await get()).toEqual({ data: null, source: 'local' });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('reads with the cookie session and no Authorization header', async () => {
        await get();
        const init = fetchMock.mock.calls[0][1] as RequestInit;
        expect(init.credentials).toBe('include');
        expect(new Headers(init.headers).has('Authorization')).toBe(false);
    });

    it('times out a stalled request and settles all its callers', async () => {
        vi.useFakeTimers();
        fetchMock.mockImplementation((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
            init.signal!.addEventListener('abort', () => reject(new Error('aborted')));
        }));
        const requests = Promise.all([get(), get()]);
        await vi.advanceTimersByTimeAsync(MARKET.requestTimeoutMs);
        expect(await requests).toEqual([{ data: null, source: 'local' }, { data: null, source: 'local' }]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    /**
     * The call form, through the generated client: the same entry, dedupe,
     * backoff and prefix invalidation, keyed on the path it requests. Its
     * HttpClient is the default test providers' (`test-providers.ts`).
     */
    describe('the call form', () => {
        let http: HttpTestingController;
        let client: HttpClient;
        const send = (path: string) => (ctx: HttpContext) => client.get(`/api${path}`, { observe: 'response', context: ctx });
        const call = (path = '/pmd/vault') => reads.read(path, send(path), parse);

        beforeEach(() => {
            http = TestBed.inject(HttpTestingController);
            client = TestBed.inject(HttpClient);
        });
        afterEach(() => http.verify());

        it('shares one entry with the path form of the same read', async () => {
            const first = call();
            const second = get();
            answerPmdApi(http, 'GET', '/api/pmd/vault', { body: 5 });
            expect(await Promise.all([first, second])).toEqual([{ data: 5, source: 'server' }, { data: 5, source: 'server' }]);
            expect(await call()).toEqual({ data: 5, source: 'server' });
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('drops its entry on a prefix invalidate', async () => {
            const first = call('/pmd/registry/attestation');
            answerPmdApi(http, 'GET', '/api/pmd/registry/attestation', { body: 1 });
            await first;
            reads.invalidate(['/pmd/registry']);
            const again = call('/pmd/registry/attestation');
            answerPmdApi(http, 'GET', '/api/pmd/registry/attestation', { body: 2 });
            expect(await again).toEqual({ data: 2, source: 'server' });
        });

        it('a 429 backs off every read, reading Retry-After and cf-ray off HttpClient\'s headers', async () => {
            const limited = call();
            answerPmdApi(http, 'GET', '/api/pmd/vault', {
                status: 429,
                body: { statusCode: 429, message: 'ThrottlerException: Too Many Requests' },
                headers: { 'Retry-After': '90', 'cf-ray': 'proxied' },
            });
            expect(await limited).toEqual({ data: null, source: 'local', status: 429 });
            expect(reads.lastRateLimit()).toEqual({ origin: 'nestjs', cfRay: 'proxied', retryAfter: '90' });
            expect(await call('/pmd/market')).toEqual({ data: null, source: 'local' });
            expect(await get('/pmd/parcels')).toEqual({ data: null, source: 'local' });
            http.expectNone('/api/pmd/market');
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('reads a public route signed out, and empties it when an account signs in', async () => {
            account = null;
            const publicCall = () => reads.read('/pmd/wares', send('/pmd/wares'), parse, { public: true });
            const guest = publicCall();
            answerPmdApi(http, 'GET', '/api/pmd/wares', { body: 8 });
            expect(await guest).toEqual({ data: 8, source: 'server' });
            // A private read stays closed to the guest, beside it.
            expect(await call()).toEqual({ data: null, source: 'local' });
            http.expectNone('/api/pmd/vault');
            account = 1;
            const member = publicCall();
            answerPmdApi(http, 'GET', '/api/pmd/wares', { body: 9 });
            expect(await member).toEqual({ data: 9, source: 'server' });
        });

        it('carries a refusal\'s status, and keeps the last good answer', async () => {
            const first = call();
            answerPmdApi(http, 'GET', '/api/pmd/vault', { body: 3 });
            await first;
            now += MARKET.readCacheMs;
            const refused = call();
            answerPmdApi(http, 'GET', '/api/pmd/vault', { status: 404, body: { code: 'gone' } });
            expect(await refused).toEqual({ data: 3, source: 'local', status: 404 });
        });
    });
});
