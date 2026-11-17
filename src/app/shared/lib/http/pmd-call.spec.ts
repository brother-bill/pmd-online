import { HttpClient, HttpResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import type { HttpContext } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { PmdSaveService } from '@singularity/contracts/angular';
import { AUTH_CONFIG, authInterceptor, SessionStore, SKIP_SESSION_REFRESH } from '@singularity/ngx-auth';
import { EMPTY, firstValueFrom, map, of } from 'rxjs';
import { z } from 'zod';
import { answerPmdApi, answerPmdApiUnreadable, failPmdApiOffline } from '../../../../testing/pmd-api-testing';
import type { PmdApiSession } from './pmd-api';
import { pmdCall } from './pmd-call';

/**
 * `pmdCall` gives `pmdRequest`'s results through the generated client: each
 * case of `pmd-request.spec.ts` is here, answered by HttpTestingController,
 * with the same outcome. The HttpClient is the app's, `authInterceptor`
 * included, so "no refresh" is the interceptor's own refresh not sent.
 */
describe('pmdCall', () => {
    let http: HttpTestingController;
    let client: HttpClient;
    let saves: PmdSaveService;
    /** What the interceptor would send if a request let it answer a 401. */
    let interceptorRefreshes: number;

    beforeEach(() => {
        interceptorRefreshes = 0;
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(withInterceptors([authInterceptor])),
                provideHttpClientTesting(),
                { provide: AUTH_CONFIG, useValue: { apiBaseUrl: '/api', onLogout: () => undefined } },
                {
                    provide: SessionStore,
                    useFactory: () => {
                        const httpClient = TestBed.inject(HttpClient);
                        return {
                            refresh: () => {
                                interceptorRefreshes++;
                                return httpClient.post('/api/auth/refresh', {});
                            },
                            expireSession: () => undefined,
                        };
                    },
                },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        client = TestBed.inject(HttpClient);
        saves = TestBed.inject(PmdSaveService);
    });
    afterEach(() => {
        vi.useRealTimers();
        http.verify();
    });

    const Shape = z.object({ n: z.number() });
    /** A GET through the generated client, as a migrated service sends one. */
    const getSave = (ctx: HttpContext) => saves.pmdGetSave({ slot: '1' }, 'response', false, { context: ctx });
    const SAVE_URL = '/api/pmd/save?slot=1';
    /** Any route, through HttpClient as the generated client calls it. */
    const getX = (ctx: HttpContext) => client.get('/api/x', { observe: 'response', context: ctx, withCredentials: true });
    /** A session the way `PmdAuthService` renews one: `/auth/refresh`, false on any failure. */
    const refreshingSession = (): PmdApiSession & { renewSession: ReturnType<typeof vi.fn> } => ({
        renewSession: vi.fn(() => firstValueFrom(client.post('/api/auth/refresh', {}).pipe(map(() => true))).catch(() => false)),
    });
    const flushAsync = () => new Promise<void>(resolve => setTimeout(resolve, 0));

    it('GETs through the generated client with the session cookies, no body and no Content-Type, marked to skip the refresh', async () => {
        const result = pmdCall(getSave, { timeoutMs: 1000 });
        const request = answerPmdApi(http, 'GET', SAVE_URL, { body: { n: 1 } });
        expect(await result).toEqual({ ok: true, status: 200, data: { n: 1 } });
        expect(request.request.withCredentials).toBe(true);
        expect(request.request.body).toBeNull();
        expect(request.request.headers.has('Content-Type')).toBe(false);
        expect(request.request.headers.has('Authorization')).toBe(false);
        expect(request.request.context.get(SKIP_SESSION_REFRESH)).toBe(true);
    });

    it('sends a body as JSON, with any extra header the call sets', async () => {
        const result = pmdCall(ctx => client.post('/api/pmd/market', { a: 1 }, {
            observe: 'response', context: ctx, headers: { 'Idempotency-Key': 'k' },
        }), { timeoutMs: 1000 });
        const request = answerPmdApi(http, 'POST', '/api/pmd/market', { body: {} });
        await result;
        expect(request.request.body).toEqual({ a: 1 });
        expect(request.request.detectContentTypeHeader()).toBe('application/json');
        expect(request.request.headers.get('Idempotency-Key')).toBe('k');
        const unlocks = pmdCall(ctx => saves.pmdRecordUnlocks({ pmdRecordUnlocksRequest: { events: [] } }, 'response', false, { context: ctx }), {
            timeoutMs: 1000,
        });
        expect(answerPmdApi(http, 'POST', '/api/pmd/unlocks', { body: { n: 2 } }).request.body).toEqual({ events: [] });
        expect(await unlocks).toEqual({ ok: true, status: 200, data: { n: 2 } });
    });

    it('checks a 2xx body against the schema: a mismatch or a body that is not JSON is malformed', async () => {
        let result = pmdCall(getX, { schema: Shape, timeoutMs: 1000 });
        answerPmdApi(http, 'GET', '/api/x', { body: { n: 1 } });
        expect(await result).toEqual({ ok: true, status: 200, data: { n: 1 } });

        result = pmdCall(getX, { schema: Shape, timeoutMs: 1000 });
        answerPmdApi(http, 'GET', '/api/x', { body: { n: 'one' } });
        const mismatch = await result;
        expect(mismatch).toMatchObject({ ok: false, refusal: 'malformed', status: 200, body: { n: 'one' } });
        expect(!mismatch.ok && mismatch.parseError).toBeInstanceOf(z.ZodError);

        result = pmdCall(getX, { schema: Shape, timeoutMs: 1000 });
        answerPmdApiUnreadable(http, 'GET', '/api/x', '<html>');
        expect(await result).toMatchObject({ ok: false, refusal: 'malformed', status: 200, body: null, parseError: 'not JSON' });
    });

    it('without a schema, a 2xx with no body (a 204) is data null', async () => {
        const result = pmdCall(ctx => client.delete('/api/x', { observe: 'response', context: ctx }), { timeoutMs: 1000 });
        answerPmdApi(http, 'DELETE', '/api/x', { status: 204 });
        expect(await result).toEqual({ ok: true, status: 204, data: null });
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
        const result = pmdCall(getX, { schema: Shape, timeoutMs: 1000 });
        answerPmdApi(http, 'GET', '/api/x', { status, body: { code: 'why' }, headers: { 'Retry-After': '30' } });
        const answer = await result;
        expect(answer).toMatchObject({ ok: false, refusal, status, body: { code: 'why' }, retryAfter: '30' });
        expect(!answer.ok && answer.headers?.get('Retry-After')).toBe('30');
    });

    it('a refusal body that arrives as a string is read as JSON, and one that is not JSON (an edge page) is null', async () => {
        let result = pmdCall(getX, { timeoutMs: 1000 });
        answerPmdApi(http, 'GET', '/api/x', { status: 409, body: '{"code":"why"}' });
        expect(await result).toMatchObject({ ok: false, refusal: 'refused', status: 409, body: { code: 'why' } });

        result = pmdCall(getX, { timeoutMs: 1000 });
        answerPmdApi(http, 'GET', '/api/x', { status: 502, body: '<html>bad gateway</html>' });
        expect(await result).toMatchObject({ ok: false, refusal: 'unavailable', status: 502, body: null, retryAfter: null });
    });

    it('no answer is offline, and never a rejection', async () => {
        const result = pmdCall(getX, { timeoutMs: 1000 });
        failPmdApiOffline(http, 'GET', '/api/x');
        expect(await result).toEqual({
            ok: false, refusal: 'offline', status: null, body: null, headers: null, retryAfter: null,
        });
        expect(await pmdCall(() => {
            throw new TypeError('no client');
        }, { timeoutMs: 1000 })).toMatchObject({ ok: false, refusal: 'offline' });
    });

    it('settles on a send that answers synchronously', async () => {
        const response = new HttpResponse({ status: 200, body: { n: 3 } });
        expect(await pmdCall(() => of(response), { schema: Shape, timeoutMs: 1000 })).toEqual({ ok: true, status: 200, data: { n: 3 } });
        expect(await pmdCall(() => EMPTY, { timeoutMs: 1000 })).toMatchObject({ ok: false, refusal: 'offline' });
    });

    it('renews the session once on a 401 and resubscribes the call, when given one', async () => {
        const session = refreshingSession();
        const result = pmdCall(ctx => client.post('/api/x', {}, { observe: 'response', context: ctx }), {
            schema: Shape, timeoutMs: 1000, session,
        });
        answerPmdApi(http, 'POST', '/api/x', { status: 401 });
        answerPmdApi(http, 'POST', '/api/auth/refresh', { body: {} });
        await flushAsync();
        const retry = answerPmdApi(http, 'POST', '/api/x', { body: { n: 1 } });
        expect(await result).toEqual({ ok: true, status: 200, data: { n: 1 } });
        expect(session.renewSession).toHaveBeenCalledOnce();
        expect(retry.request.body).toEqual({});
        expect(retry.request.context.get(SKIP_SESSION_REFRESH)).toBe(true);
        expect(interceptorRefreshes).toBe(0);
    });

    it('a 401 after a renewal is signed-out, with no second renewal', async () => {
        const renewSession = vi.fn(async () => true);
        const result = pmdCall(getX, { timeoutMs: 1000, session: { renewSession } });
        answerPmdApi(http, 'GET', '/api/x', { status: 401 });
        await flushAsync();
        answerPmdApi(http, 'GET', '/api/x', { status: 401 });
        expect(await result).toMatchObject({ ok: false, refusal: 'signed-out', status: 401 });
        expect(renewSession).toHaveBeenCalledOnce();
    });

    it('a 401 with no session to renew is signed-out at once, and nothing refreshes', async () => {
        const result = pmdCall(getX, { timeoutMs: 1000 });
        answerPmdApi(http, 'GET', '/api/x', { status: 401 });
        expect(await result).toMatchObject({ ok: false, refusal: 'signed-out', status: 401 });
        http.expectNone('/api/auth/refresh');
        expect(interceptorRefreshes).toBe(0);
    });

    it('a renewal that is refused, cannot be reached or rejects leaves the 401 as signed-out', async () => {
        for (const answerRefresh of [
            () => answerPmdApi(http, 'POST', '/api/auth/refresh', { status: 401 }),
            () => failPmdApiOffline(http, 'POST', '/api/auth/refresh'),
        ]) {
            const session = refreshingSession();
            const result = pmdCall(getX, { timeoutMs: 1000, session });
            answerPmdApi(http, 'GET', '/api/x', { status: 401, body: { code: 'expired' } });
            answerRefresh();
            expect(await result).toMatchObject({ ok: false, refusal: 'signed-out', status: 401, body: { code: 'expired' } });
            http.expectNone('/api/x');
        }
        const rejecting = pmdCall(getX, { timeoutMs: 1000, session: { renewSession: () => Promise.reject(new Error('down')) } });
        answerPmdApi(http, 'GET', '/api/x', { status: 401 });
        expect(await rejecting).toMatchObject({ ok: false, refusal: 'signed-out', status: 401 });
    });

    it('reads a 429 with Retry-After off HttpClient\'s headers', async () => {
        const result = pmdCall(getX, { timeoutMs: 1000 });
        answerPmdApi(http, 'GET', '/api/x', {
            status: 429, body: { statusCode: 429, message: 'ThrottlerException' }, headers: { 'Retry-After': '90', 'cf-ray': 'r' },
        });
        const answer = await result;
        expect(answer).toMatchObject({ ok: false, refusal: 'rate-limited', status: 429, retryAfter: '90' });
        expect(!answer.ok && answer.headers?.get('cf-ray')).toBe('r');
    });

    describe('the timeout', () => {
        beforeEach(() => vi.useFakeTimers());

        it('cancels the send itself', async () => {
            const result = pmdCall(getX, { timeoutMs: 500 });
            const request = http.expectOne('/api/x');
            await vi.advanceTimersByTimeAsync(500);
            expect(await result).toMatchObject({ ok: false, refusal: 'timeout', status: null });
            expect(request.cancelled).toBe(true);
        });

        it('covers a session renewal that never answers, and a late one sends no retry', async () => {
            let renewed!: (value: boolean) => void;
            const renewSession = vi.fn(() => new Promise<boolean>(resolve => {
                renewed = resolve;
            }));
            const result = pmdCall(getX, { timeoutMs: 500, session: { renewSession } });
            answerPmdApi(http, 'GET', '/api/x', { status: 401 });
            await vi.advanceTimersByTimeAsync(500);
            expect(await result).toMatchObject({ ok: false, refusal: 'timeout' });
            renewed(true);
            await vi.advanceTimersByTimeAsync(0);
            http.expectNone('/api/x');
        });

        it('covers the retry after a renewal', async () => {
            const result = pmdCall(getX, { timeoutMs: 500, session: { renewSession: async () => true } });
            answerPmdApi(http, 'GET', '/api/x', { status: 401 });
            await vi.advanceTimersByTimeAsync(0);
            const retry = http.expectOne('/api/x');
            await vi.advanceTimersByTimeAsync(500);
            expect(await result).toMatchObject({ ok: false, refusal: 'timeout' });
            expect(retry.cancelled).toBe(true);
        });

        it('is cleared when the answer comes first', async () => {
            const result = pmdCall(getX, { timeoutMs: 500 });
            answerPmdApi(http, 'GET', '/api/x', { body: {} });
            await result;
            expect(vi.getTimerCount()).toBe(0);
        });
    });

    it("is cancelled by the caller's signal, already aborted or mid-flight, which cancels the XHR", async () => {
        const early = new AbortController();
        early.abort();
        expect(await pmdCall(getX, { timeoutMs: 1000, signal: early.signal })).toMatchObject({ ok: false, refusal: 'aborted' });
        http.expectNone('/api/x');

        const late = new AbortController();
        const result = pmdCall(getX, { timeoutMs: 1000, signal: late.signal });
        const request = http.expectOne('/api/x');
        late.abort();
        expect(await result).toMatchObject({ ok: false, refusal: 'aborted', status: null });
        expect(request.cancelled).toBe(true);
    });
});
