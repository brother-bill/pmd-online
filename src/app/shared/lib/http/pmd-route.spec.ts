import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { getCurrentUser } from '@singularity/auth-contract';
import { AUTH_CONFIG, authInterceptor, SessionStore, SKIP_SESSION_REFRESH } from '@singularity/ngx-auth';
import { ACQUISITION_CATALOG_VERSION, ACQUISITION_PROTOCOL_VERSION, pmdGifts, pmdRegister, pmdSave } from '@singularity/pmd-contracts';
import { z } from 'zod';
import { answerPmdApi } from '../../../../testing/pmd-api-testing';
import { pmdCall } from './pmd-call';
import { pmdRoute, pmdRouteSend } from './pmd-route';

/**
 * `pmdRoute` is `pmdCall` over ngx-utils' `callRoute`: these cases pin the
 * request a route definition becomes (path, query, body, a declared header,
 * the base) and that the result and the renewal are `pmdCall`'s, which
 * `pmd-call.spec.ts` covers case by case.
 */
describe('pmdRoute', () => {
    let http: HttpTestingController;
    let client: HttpClient;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(withInterceptors([authInterceptor])),
                provideHttpClientTesting(),
                { provide: AUTH_CONFIG, useValue: { apiBaseUrl: '/api', onLogout: () => undefined } },
                { provide: SessionStore, useValue: { refresh: () => { throw new Error('no interceptor refresh'); }, expireSession: () => undefined } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        client = TestBed.inject(HttpClient);
    });
    afterEach(() => http.verify());

    it('GETs the route under apiBase() with its query, credentials on, marked to skip the interceptor\'s refresh', async () => {
        const Shape = z.object({ n: z.number() });
        const result = pmdRoute(pmdSave.pmdGetSave, { query: { slot: '2' } }, { http: client, schema: Shape, timeoutMs: 1000 });
        const request = answerPmdApi(http, 'GET', '/api/pmd/save?slot=2', { body: { n: 1 } });
        expect(await result).toEqual({ ok: true, status: 200, data: { n: 1 } });
        expect(request.request.withCredentials).toBe(true);
        expect(request.request.body).toBeNull();
        expect(request.request.context.get(SKIP_SESSION_REFRESH)).toBe(true);
    });

    it('leaves out a query parameter given as undefined', async () => {
        const result = pmdRoute(pmdSave.pmdGetSave, { query: { slot: undefined } }, { http: client, timeoutMs: 1000 });
        answerPmdApi(http, 'GET', '/api/pmd/save', { body: {} });
        expect(await result).toMatchObject({ ok: true, status: 200 });
    });

    it('fills the path template and sends the body as JSON', async () => {
        const result = pmdRoute(pmdGifts.pmdReplyToGift, { params: { id: 'a b' }, body: { text: 'thanks' } }, { http: client, timeoutMs: 1000 });
        const request = answerPmdApi(http, 'POST', '/api/pmd/gifts/a%20b/reply', { body: {} });
        await result;
        expect(request.request.body).toEqual({ text: 'thanks' });
        expect(request.request.headers.get('Content-Type')).toBe('application/json');
    });

    it('sends the route\'s declared request headers', async () => {
        const key = '0f8fad5b-d9cb-469f-a165-70867728950e'; // gitleaks:allow (a test idempotency uuid)
        const send = pmdRouteSend(
            client,
            pmdRegister.pmdReserveAcquisitionSlot,
            {
                params: { runKey: 'run-1' },
                body: { protocolVersion: ACQUISITION_PROTOCOL_VERSION, catalogVersion: ACQUISITION_CATALOG_VERSION, floor: 2, species: 'eevee' },
            },
            { headers: { 'Idempotency-Key': key } },
        );
        const result = pmdCall(send, { timeoutMs: 1000 });
        const request = answerPmdApi(http, 'POST', '/api/pmd/registry/acquisition/runs/run-1/slots', { body: {} });
        await result;
        expect(request.request.headers.get('Idempotency-Key')).toBe(key);
        expect(request.request.headers.get('Content-Type')).toBe('application/json');
    });

    it('takes another base, and an auth-contract route as readily as a PMD one', async () => {
        const result = pmdRoute(getCurrentUser, {}, { http: client, timeoutMs: 1000, baseUrl: '/other/' });
        answerPmdApi(http, 'GET', '/other/auth/current-user', { status: 401, body: { message: 'Unauthorized' } });
        expect(await result).toMatchObject({ ok: false, refusal: 'signed-out', status: 401 });
    });

    it('renews the session once on a 401 and sends the route again', async () => {
        const renewSession = vi.fn(async () => true);
        const result = pmdRoute(pmdGifts.pmdListGifts, {}, { http: client, timeoutMs: 1000, session: { renewSession } });
        answerPmdApi(http, 'GET', '/api/pmd/gifts', { status: 401, body: {} });
        const retry = await vi.waitFor(() => http.expectOne({ method: 'GET', url: '/api/pmd/gifts' }));
        retry.flush({ gifts: [] });
        expect(await result).toEqual({ ok: true, status: 200, data: { gifts: [] } });
        expect(renewSession).toHaveBeenCalledTimes(1);
    });
});
