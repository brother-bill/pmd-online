import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TURN_UNCONFIGURED_CODE, TurnCredentialsSchema, type TurnCredentials } from '@singularity/pmd-contracts';
import { TurnCredentialsService } from './turn-credentials.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { MpEventLogService } from './mp-event-log.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { SAMPLE_TURN } from '../../../../testing/turn-credentials.fixture';

/**
 * The client half of doc 52 §2.4: `GET /pmd/turn-credentials` with the
 * bearer, parsed with the contract, cached, and re-fetched at
 * `turnCredentialsRefreshFraction` of the TTL while somebody watches. Every
 * failure is `null`, never a rejection: TURN is an extra, not a gate.
 */

function json(body: unknown, status = 200): Response {
    return { ok: status < 400, status, json: async () => body } as unknown as Response;
}

describe('TurnCredentialsService (doc 52 §2.4)', () => {
    let token: string | null;
    let fetchMock: ReturnType<typeof vi.fn>;
    let service: TurnCredentialsService;
    /** Every `turn-creds` outcome the event log was handed. */
    let logged: string[];

    beforeEach(() => {
        vi.useFakeTimers({ now: 5_000_000 });
        token = 'bearer-1';
        fetchMock = vi.fn(async () => json(SAMPLE_TURN));
        vi.stubGlobal('fetch', fetchMock);
        logged = [];
        TestBed.configureTestingModule({
            providers: [
                { provide: PmdAuthService, useValue: { getValidAccessToken: async () => token } },
                { provide: MpEventLogService, useValue: { turnCredentials: (outcome: string) => logged.push(outcome) } },
            ],
        });
        service = TestBed.inject(TurnCredentialsService);
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('asks api-time with the bearer and hands back the contract’s fields', async () => {
        expect(await service.current()).toEqual(SAMPLE_TURN);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toBe('/api/pmd/turn-credentials');
        expect(init.method ?? 'GET').toBe('GET');
        expect(init.headers).toEqual({ Authorization: 'Bearer bearer-1' });
    });

    it('is null, with no request at all, when signed out', async () => {
        token = null;
        expect(await service.current()).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('is null on the 503 an unconfigured deployment answers', async () => {
        fetchMock.mockImplementation(async () => json({ code: TURN_UNCONFIGURED_CODE }, 503));
        expect(await service.current()).toBeNull();
    });

    it('is null on a network error, and on a body the contract refuses', async () => {
        fetchMock.mockImplementation(async () => {
            throw new TypeError('Failed to fetch');
        });
        expect(await service.current()).toBeNull();
        fetchMock.mockImplementation(async () => json({ ...SAMPLE_TURN, urls: ['stun:stun.example.com'] }));
        expect(await service.current()).toBeNull();
    });

    it('is null when the auth service itself cannot be asked', async () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: PmdAuthService, useValue: {} }] });
        expect(await TestBed.inject(TurnCredentialsService).current()).toBeNull();
    });

    it('answers null at the bound, and a set that lands late still reaches a watcher', async () => {
        let answer!: (response: Response) => void;
        fetchMock.mockImplementation(() => new Promise<Response>(resolve => (answer = resolve)));
        let settled: TurnCredentials | null | 'pending' = 'pending';
        void service.current().then(value => (settled = value));
        await vi.advanceTimersByTimeAsync(BALANCE.turnCredentialsTimeoutMs - 1);
        expect(settled).toBe('pending');
        await vi.advanceTimersByTimeAsync(1);
        expect(settled).toBeNull();

        const seen: TurnCredentials[] = [];
        service.watch(set => seen.push(set));
        answer(json(SAMPLE_TURN));
        await vi.advanceTimersByTimeAsync(0);
        expect(seen).toEqual([SAMPLE_TURN]);
        // …and it is the cached set from then on.
        expect(await service.current()).toEqual(SAMPLE_TURN);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('gives up on the request itself at the fetch bound', async () => {
        let aborted = false;
        fetchMock.mockImplementation(
            (_url: string, init: RequestInit) =>
                new Promise<Response>((_resolve, reject) => {
                    init.signal?.addEventListener('abort', () => {
                        aborted = true;
                        reject(new DOMException('aborted', 'AbortError'));
                    });
                }),
        );
        void service.current();
        await vi.advanceTimersByTimeAsync(BALANCE.turnCredentialsFetchTimeoutMs);
        expect(aborted).toBe(true);
    });

    describe('each fetch is one `turn-creds` entry in the event log (doc 52 §4)', () => {
        it('ok, with the TTL', async () => {
            await service.current();
            expect(logged).toEqual([`ok ttl=${SAMPLE_TURN.ttlSeconds}`]);
        });

        it('nothing for a set served from the cache', async () => {
            await service.current();
            await service.current();
            expect(logged).toHaveLength(1);
        });

        it('signed-out, unconfigured and error', async () => {
            token = null;
            await service.current();
            token = 'bearer-1';
            fetchMock.mockImplementation(async () => json({ code: TURN_UNCONFIGURED_CODE }, 503));
            await service.current();
            // A 503 that is not api-time's (a proxy in the way) is an error, not an unconfigured relay.
            fetchMock.mockImplementation(async () => json({}, 503));
            await service.current();
            fetchMock.mockImplementation(async () => json({ ...SAMPLE_TURN, urls: [] }));
            await service.current();
            fetchMock.mockImplementation(async () => {
                throw new TypeError('Failed to fetch');
            });
            await service.current();
            expect(logged).toEqual(['signed-out', 'unconfigured', 'error', 'error', 'error']);
        });

        it('timeout, when the fetch bound aborts the request', async () => {
            fetchMock.mockImplementation(
                (_url: string, init: RequestInit) =>
                    new Promise<Response>((_resolve, reject) => {
                        init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
                    }),
            );
            void service.current();
            await vi.advanceTimersByTimeAsync(BALANCE.turnCredentialsFetchTimeoutMs);
            expect(logged).toEqual(['timeout']);
        });

        it('never the credential, the username or a TURN URL', async () => {
            await service.current();
            const text = JSON.stringify(logged);
            expect(text).not.toContain(SAMPLE_TURN.credential);
            expect(text).not.toContain(SAMPLE_TURN.username);
            for (const url of SAMPLE_TURN.urls) expect(text).not.toContain(url);
        });
    });

    it('serves the cached set until the refresh point, then asks again', async () => {
        await service.current();
        await service.current();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(SAMPLE_TURN.ttlSeconds * 1000 * BALANCE.turnCredentialsRefreshFraction);
        const fresh = { ...SAMPLE_TURN, username: '1790003600:user-42' };
        fetchMock.mockImplementation(async () => json(fresh));
        expect(await service.current()).toEqual(fresh);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('falls back to the old set past its refresh point if it has not expired', async () => {
        await service.current();
        await vi.advanceTimersByTimeAsync(SAMPLE_TURN.ttlSeconds * 1000 * 0.9);
        fetchMock.mockImplementation(async () => json({}, 503));
        expect(await service.current()).toEqual(SAMPLE_TURN);
        await vi.advanceTimersByTimeAsync(SAMPLE_TURN.ttlSeconds * 1000 * 0.1);
        expect(await service.current()).toBeNull();
    });

    it('re-fetches at the refresh fraction of the TTL while watched, and hands the new set over', async () => {
        await service.current();
        const seen: TurnCredentials[] = [];
        const stop = service.watch(set => seen.push(set));
        const fresh = { ...SAMPLE_TURN, credential: 'bmV3LWhtYWM=' };
        fetchMock.mockImplementation(async () => json(fresh));
        const refreshMs = SAMPLE_TURN.ttlSeconds * 1000 * BALANCE.turnCredentialsRefreshFraction;
        await vi.advanceTimersByTimeAsync(refreshMs - 1);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(seen).toEqual([fresh]);
        // The new set re-arms the timer.
        await vi.advanceTimersByTimeAsync(refreshMs);
        expect(fetchMock).toHaveBeenCalledTimes(3);
        stop();
        await vi.advanceTimersByTimeAsync(refreshMs * 4);
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('asks api-time for nothing while nobody watches', async () => {
        await service.current();
        await vi.advanceTimersByTimeAsync(SAMPLE_TURN.ttlSeconds * 1000 * 2);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('retries a failed refresh while the old set is valid, then stops', async () => {
        await service.current();
        service.watch(() => undefined);
        fetchMock.mockImplementation(async () => json({}, 503));
        const ttlMs = SAMPLE_TURN.ttlSeconds * 1000;
        await vi.advanceTimersByTimeAsync(ttlMs * BALANCE.turnCredentialsRefreshFraction);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(BALANCE.turnCredentialsRetryMs);
        expect(fetchMock).toHaveBeenCalledTimes(3);
        await vi.advanceTimersByTimeAsync(ttlMs);
        const calls = fetchMock.mock.calls.length;
        await vi.advanceTimersByTimeAsync(ttlMs);
        expect(fetchMock.mock.calls.length).toBe(calls);
    });
});

/**
 * The contract (libs/pmd-contracts `turn.ts`) as this client reads it. A
 * change here is a change to what api-time must send.
 */
describe('TurnCredentials contract (doc 52 §2.4)', () => {
    it('accepts the documented body', () => {
        expect(TurnCredentialsSchema.parse(SAMPLE_TURN)).toEqual(SAMPLE_TURN);
        expect(
            TurnCredentialsSchema.safeParse({ ...SAMPLE_TURN, urls: ['turns:turn.pmd-online.com:5349?transport=tcp'] })
                .success,
        ).toBe(true);
    });

    it('drops fields a newer server adds', () => {
        expect(TurnCredentialsSchema.parse({ ...SAMPLE_TURN, region: 'eu' })).toEqual(SAMPLE_TURN);
    });

    it('refuses a STUN URL, an empty list, a missing credential and a TTL out of range', () => {
        for (const body of [
            { ...SAMPLE_TURN, urls: ['stun:stun.l.google.com:19302'] },
            { ...SAMPLE_TURN, urls: [] },
            { ...SAMPLE_TURN, credential: undefined },
            { ...SAMPLE_TURN, ttlSeconds: 30 },
            { ...SAMPLE_TURN, ttlSeconds: 86_401 },
        ]) {
            expect(TurnCredentialsSchema.safeParse(body).success).toBe(false);
        }
    });

    it('names the unconfigured 503', () => {
        expect(TURN_UNCONFIGURED_CODE).toBe('turn_unconfigured');
    });
});
