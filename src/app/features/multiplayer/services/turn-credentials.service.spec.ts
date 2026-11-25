import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TURN_UNCONFIGURED_CODE, TurnCredentialsSchema, type TurnCredentials } from '@singularity/pmd-contracts';
import { TurnCredentialsService } from './turn-credentials.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { MpEventLogService } from './mp-event-log.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { SAMPLE_TURN } from '../../../../testing/turn-credentials.fixture';
import { answerEachPmdApi } from '../../../../testing/multiplayer-api-testing';
import { answerPmdApi, failPmdApiOffline, type PmdApiAnswer } from '../../../../testing/pmd-api-testing';

/**
 * The client half of doc 52 §2.4: `GET /pmd/turn-credentials` with the
 * cookie session, parsed with the contract, cached, and re-fetched at
 * `turnCredentialsRefreshFraction` of the TTL while somebody watches. Every
 * failure is `null`, never a rejection: TURN is an extra, not a gate.
 *
 * api-time is `HttpTestingController`: each fetch is ONE request a test
 * answers (`answerTurn`) or finds none of (`noFetch`), and `verify()` after
 * every test fails a request nobody expected.
 */

const URL = '/api/pmd/turn-credentials';
const UNCONFIGURED: PmdApiAnswer = { status: 503, body: { code: TURN_UNCONFIGURED_CODE } };

describe('TurnCredentialsService (doc 52 §2.4)', () => {
    let signedIn: boolean;
    let http: HttpTestingController;
    let service: TurnCredentialsService;
    /** Every `turn-creds` outcome the event log was handed. */
    let logged: string[];

    /** The one fetch that is out, answered: SAMPLE_TURN unless said otherwise. */
    function answerTurn(answer: PmdApiAnswer = { body: SAMPLE_TURN }): TestRequest {
        return answerPmdApi(http, 'GET', URL, answer);
    }
    /** The one fetch that is out, never reaching api-time. */
    function failTurn(): TestRequest {
        return failPmdApiOffline(http, 'GET', URL);
    }
    /** No fetch went out. */
    function noFetch(): void {
        http.expectNone(URL);
    }
    /** `current()`, its one fetch answered with `answer`. */
    async function currentAnswered(answer?: PmdApiAnswer): Promise<TurnCredentials | null> {
        const set = service.current();
        answerTurn(answer);
        return set;
    }

    beforeEach(() => {
        vi.useFakeTimers({ now: 5_000_000 });
        signedIn = true;
        logged = [];
        TestBed.configureTestingModule({
            providers: [
                { provide: PmdAuthService, useValue: { isSignedIn: () => signedIn, renewSession: async () => false } },
                { provide: MpEventLogService, useValue: { turnCredentials: (outcome: string) => logged.push(outcome) } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        service = TestBed.inject(TurnCredentialsService);
    });

    afterEach(() => {
        http.verify();
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('asks api-time with the cookie session and hands back the contract’s fields', async () => {
        const set = service.current();
        const { request } = answerTurn();
        expect(await set).toEqual(SAMPLE_TURN);
        expect(request.urlWithParams).toBe('/api/pmd/turn-credentials');
        expect(request.method).toBe('GET');
        expect(request.withCredentials).toBe(true);
        expect(request.headers.has('Authorization')).toBe(false);
    });

    it('is null, with no request at all, when signed out', async () => {
        signedIn = false;
        expect(await service.current()).toBeNull();
        noFetch();
    });

    it('is null on the 503 an unconfigured deployment answers', async () => {
        expect(await currentAnswered(UNCONFIGURED)).toBeNull();
    });

    it('is null on a network error, and on a body the contract refuses', async () => {
        const offline = service.current();
        failTurn();
        expect(await offline).toBeNull();
        expect(await currentAnswered({ body: { ...SAMPLE_TURN, urls: ['stun:stun.example.com'] } })).toBeNull();
    });

    it('is null when the auth service itself cannot be asked', async () => {
        http.verify();
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: PmdAuthService, useValue: {} }] });
        http = TestBed.inject(HttpTestingController);
        expect(await TestBed.inject(TurnCredentialsService).current()).toBeNull();
        noFetch();
    });

    it('answers null at the bound, and a set that lands late still reaches a watcher', async () => {
        let settled: TurnCredentials | null | 'pending' = 'pending';
        void service.current().then(value => (settled = value));
        await vi.advanceTimersByTimeAsync(BALANCE.turnCredentialsTimeoutMs - 1);
        expect(settled).toBe('pending');
        await vi.advanceTimersByTimeAsync(1);
        expect(settled).toBeNull();

        const seen: TurnCredentials[] = [];
        service.watch(set => seen.push(set));
        answerTurn();
        await vi.advanceTimersByTimeAsync(0);
        expect(seen).toEqual([SAMPLE_TURN]);
        // …and it is the cached set from then on.
        expect(await service.current()).toEqual(SAMPLE_TURN);
        noFetch();
    });

    it('gives up on the request itself at the fetch bound', async () => {
        void service.current();
        const request = http.expectOne(URL);
        await vi.advanceTimersByTimeAsync(BALANCE.turnCredentialsFetchTimeoutMs);
        expect(request.cancelled).toBe(true);
    });

    describe('each fetch is one `turn-creds` entry in the event log (doc 52 §4)', () => {
        it('ok, with the TTL', async () => {
            await currentAnswered();
            expect(logged).toEqual([`ok ttl=${SAMPLE_TURN.ttlSeconds}`]);
        });

        it('nothing for a set served from the cache', async () => {
            await currentAnswered();
            await service.current();
            noFetch();
            expect(logged).toHaveLength(1);
        });

        it('signed-out, unconfigured and error', async () => {
            signedIn = false;
            await service.current();
            signedIn = true;
            await currentAnswered(UNCONFIGURED);
            // A 503 that is not api-time's (a proxy in the way) is an error, not an unconfigured relay.
            await currentAnswered({ status: 503, body: {} });
            await currentAnswered({ body: { ...SAMPLE_TURN, urls: [] } });
            const offline = service.current();
            failTurn();
            await offline;
            expect(logged).toEqual(['signed-out', 'unconfigured', 'error', 'error', 'error']);
        });

        it('timeout, when the fetch bound aborts the request', async () => {
            void service.current();
            const request = http.expectOne(URL);
            await vi.advanceTimersByTimeAsync(BALANCE.turnCredentialsFetchTimeoutMs);
            expect(request.cancelled).toBe(true);
            expect(logged).toEqual(['timeout']);
        });

        it('never the credential, the username or a TURN URL', async () => {
            await currentAnswered();
            const text = JSON.stringify(logged);
            expect(text).not.toContain(SAMPLE_TURN.credential);
            expect(text).not.toContain(SAMPLE_TURN.username);
            for (const url of SAMPLE_TURN.urls) expect(text).not.toContain(url);
        });
    });

    /**
     * A join is coming: the fetch starts early, so the join's `current()`
     * finds a cached set and Trystero's pooled offers are built with a relay
     * (#1406 audit §3.4).
     */
    describe('prefetch', () => {
        it('then current() is ONE fetch, and current() answers from the cache without waiting', async () => {
            service.prefetch();
            await vi.advanceTimersByTimeAsync(0);
            answerTurn();
            await vi.advanceTimersByTimeAsync(0);
            let settled: TurnCredentials | null | 'pending' = 'pending';
            void service.current().then(value => (settled = value));
            // No timer moves: a cached answer is a microtask, not the bound.
            await Promise.resolve();
            expect(settled).toEqual(SAMPLE_TURN);
            noFetch();
            expect(logged).toEqual([`ok ttl=${SAMPLE_TURN.ttlSeconds}`]);
        });

        it('shares the request with a current() that overlaps it', async () => {
            service.prefetch();
            await vi.advanceTimersByTimeAsync(0);
            const joined = service.current();
            answerTurn();
            expect(await joined).toEqual(SAMPLE_TURN);
            noFetch();
        });

        it('asks for nothing while a cached set is short of its refresh point', async () => {
            await currentAnswered();
            service.prefetch();
            await vi.advanceTimersByTimeAsync(0);
            noFetch();
        });

        it('makes no request, and logs nothing, while signed out', async () => {
            signedIn = false;
            service.prefetch();
            await vi.advanceTimersByTimeAsync(0);
            noFetch();
            expect(logged).toEqual([]);
            // The join's own fetch still logs its one entry, as before.
            expect(await service.current()).toBeNull();
            expect(logged).toEqual(['signed-out']);
        });

        it('never rejects, even when the auth service cannot be asked', async () => {
            http.verify();
            TestBed.resetTestingModule();
            TestBed.configureTestingModule({
                providers: [
                    { provide: PmdAuthService, useValue: {} },
                    { provide: MpEventLogService, useValue: { turnCredentials: (outcome: string) => logged.push(outcome) } },
                ],
            });
            http = TestBed.inject(HttpTestingController);
            const bare = TestBed.inject(TurnCredentialsService);
            expect(() => bare.prefetch()).not.toThrow();
            await vi.advanceTimersByTimeAsync(0);
            noFetch();
            expect(logged).toEqual([]);
        });

        it('that fails leaves current() as it was: a fresh fetch, null on failure, a set on success', async () => {
            service.prefetch();
            await vi.advanceTimersByTimeAsync(0);
            answerTurn(UNCONFIGURED);
            await vi.advanceTimersByTimeAsync(0);
            expect(await currentAnswered(UNCONFIGURED)).toBeNull();

            service.prefetch();
            await vi.advanceTimersByTimeAsync(0);
            failTurn();
            await vi.advanceTimersByTimeAsync(0);
            expect(await currentAnswered()).toEqual(SAMPLE_TURN);
        });

        it('never arms the refresh timer: with nobody watching, nothing is fetched again', async () => {
            service.prefetch();
            await vi.advanceTimersByTimeAsync(0);
            answerTurn();
            await vi.advanceTimersByTimeAsync(SAMPLE_TURN.ttlSeconds * 1000 * 2);
            noFetch();
        });
    });

    it('serves the cached set until the refresh point, then asks again', async () => {
        await currentAnswered();
        await service.current();
        noFetch();
        await vi.advanceTimersByTimeAsync(SAMPLE_TURN.ttlSeconds * 1000 * BALANCE.turnCredentialsRefreshFraction);
        const fresh = { ...SAMPLE_TURN, username: '1790003600:user-42' };
        expect(await currentAnswered({ body: fresh })).toEqual(fresh);
    });

    it('falls back to the old set past its refresh point if it has not expired', async () => {
        await currentAnswered();
        await vi.advanceTimersByTimeAsync(SAMPLE_TURN.ttlSeconds * 1000 * 0.9);
        expect(await currentAnswered({ status: 503, body: {} })).toEqual(SAMPLE_TURN);
        await vi.advanceTimersByTimeAsync(SAMPLE_TURN.ttlSeconds * 1000 * 0.1);
        expect(await currentAnswered({ status: 503, body: {} })).toBeNull();
    });

    it('re-fetches at the refresh fraction of the TTL while watched, and hands the new set over', async () => {
        await currentAnswered();
        const seen: TurnCredentials[] = [];
        const stop = service.watch(set => seen.push(set));
        const fresh = { ...SAMPLE_TURN, credential: 'bmV3LWhtYWM=' };
        const refreshMs = SAMPLE_TURN.ttlSeconds * 1000 * BALANCE.turnCredentialsRefreshFraction;
        await vi.advanceTimersByTimeAsync(refreshMs - 1);
        noFetch();
        await vi.advanceTimersByTimeAsync(1);
        answerTurn({ body: fresh });
        await vi.advanceTimersByTimeAsync(0);
        expect(seen).toEqual([fresh]);
        // The new set re-arms the timer.
        await vi.advanceTimersByTimeAsync(refreshMs);
        answerTurn({ body: fresh });
        await vi.advanceTimersByTimeAsync(0);
        stop();
        await vi.advanceTimersByTimeAsync(refreshMs * 4);
        noFetch();
    });

    it('asks api-time for nothing while nobody watches', async () => {
        await currentAnswered();
        await vi.advanceTimersByTimeAsync(SAMPLE_TURN.ttlSeconds * 1000 * 2);
        noFetch();
    });

    it('retries a failed refresh while the old set is valid, then stops', async () => {
        await currentAnswered();
        service.watch(() => undefined);
        const refused: PmdApiAnswer = { status: 503, body: {} };
        const ttlMs = SAMPLE_TURN.ttlSeconds * 1000;
        await vi.advanceTimersByTimeAsync(ttlMs * BALANCE.turnCredentialsRefreshFraction);
        answerTurn(refused);
        await vi.advanceTimersByTimeAsync(0);
        await vi.advanceTimersByTimeAsync(BALANCE.turnCredentialsRetryMs);
        answerTurn(refused);
        await vi.advanceTimersByTimeAsync(0);
        // Every retry until the old set expires is refused the same…
        for (let passed = 0; passed < ttlMs; passed += BALANCE.turnCredentialsRetryMs) {
            await vi.advanceTimersByTimeAsync(BALANCE.turnCredentialsRetryMs);
            answerEachPmdApi(http, 'GET', URL, refused);
            await vi.advanceTimersByTimeAsync(0);
        }
        // …and then they stop.
        await vi.advanceTimersByTimeAsync(ttlMs);
        noFetch();
    });
});

/**
 * The contract (libs/pmd-shared/pmd-contracts `turn.ts`) as this client reads it. A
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
