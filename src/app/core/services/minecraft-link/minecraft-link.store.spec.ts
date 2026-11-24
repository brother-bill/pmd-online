import type { HttpRequest } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../testing/pmd-api-testing';
import { MINECRAFT_LINK } from '../../../shared/config/balance.config';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { MinecraftLinkStore } from './minecraft-link.store';

/**
 * The Options row's Minecraft link, against a fake api-time behind
 * HttpClient (`answerPmdApiAsSent`). What has to hold
 * (the brief, mirroring client-time's store):
 *
 *  - reads at 3s or slower, ONLY while the code waits for its proof, and
 *    never while the page is hidden;
 *  - a 429 parks every request until its Retry-After;
 *  - a 401/403 is "signed out";
 *  - the code is never in a URL or a log, and goes when the challenge moves on;
 *  - every request goes with the cookie session, never an Authorization header.
 */

const NOW = Date.parse('2026-10-19T12:00:00.000Z');
const IN_FIVE = '2026-10-19T12:05:00.000Z';
const CHALLENGE = '11111111-1111-4111-8111-111111111111';
const CONFIRMATION = '22222222-2222-4222-8222-222222222222';
const PLAYER = '123e4567-e89b-42d3-a456-426614174000';
const CODE = 'AAAQEAYEAUDAOCAJBIFQYDIOB4';

const unlinked = { availability: 'available', association: null, challenge: null };
const waiting = {
    ...unlinked,
    challenge: { challengeId: CHALLENGE, expiresAt: IN_FIVE, state: 'awaiting_proof', pendingConfirmation: null },
};
const confirming = {
    ...unlinked,
    challenge: {
        challengeId: CHALLENGE,
        expiresAt: IN_FIVE,
        state: 'awaiting_confirmation',
        pendingConfirmation: { confirmationId: CONFIRMATION, minecraftUuid: PLAYER, displayName: 'Steve', expiresAt: IN_FIVE },
    },
};
const linked = {
    ...unlinked,
    association: { minecraftUuid: PLAYER, displayName: 'Steve', linkedAt: '2026-10-19T12:01:00.000Z' },
};
const started = { challengeId: CHALLENGE, code: CODE, expiresAt: IN_FIVE };

interface Call {
    url: string;
    method: string;
    headers: Record<string, string>;
    body: unknown;
    withCredentials: boolean;
}

/** A request as it went over the wire: the URL with its query, every header, the JSON body. */
function sent(request: HttpRequest<unknown>): Call {
    return {
        url: request.urlWithParams,
        method: request.method,
        headers: Object.fromEntries(request.headers.keys().map(name => [name, request.headers.get(name) ?? ''])),
        body: request.body,
        withCredentials: request.withCredentials,
    };
}

/** api-time's answer; answered on a microtask, so no real clock. */
function answer(status: number, body: unknown, headers: Record<string, string> = {}): PmdApiReply {
    return { status, body, headers };
}

const offline: PmdApiReply = 'offline';

/** Let the request → answer chain run out. */
async function settle(): Promise<void> {
    for (let i = 0; i < 20; i++) await Promise.resolve();
}

describe('MinecraftLinkStore', () => {
    let calls: Call[];
    let answers: PmdApiReply[];
    let signedIn: ReturnType<typeof signal<boolean>>;
    let accountVersion: ReturnType<typeof signal<number>>;
    let hidden: boolean;

    beforeEach(() => {
        vi.useFakeTimers({ now: NOW });
        calls = [];
        answers = [];
        hidden = false;
        signedIn = signal(true);
        accountVersion = signal(1);
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
        TestBed.configureTestingModule({
            providers: [
                // Each request answered with the next queued answer; none left is no route (offline).
                answerPmdApiAsSent(request => {
                    calls.push(sent(request));
                    return answers.shift() ?? offline;
                }),
                MinecraftLinkStore,
                {
                    provide: PmdAuthService,
                    useValue: {
                        isSignedIn: signedIn,
                        get accountVersion() {
                            return accountVersion();
                        },
                        renewSession: async () => false,
                    },
                },
            ],
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        Reflect.deleteProperty(document, 'hidden');
    });

    async function open(first: PmdApiReply = answer(200, unlinked)): Promise<MinecraftLinkStore> {
        answers.push(first);
        const store = TestBed.inject(MinecraftLinkStore);
        TestBed.tick();
        await settle();
        return store;
    }

    /** Open, Start, and have the code on screen. */
    async function openWithCode(): Promise<MinecraftLinkStore> {
        const store = await open();
        answers.push(answer(201, started));
        await store.start();
        return store;
    }

    it('asks nothing while signed out, and says so', async () => {
        signedIn.set(false);
        const store = await open();
        expect(calls).toEqual([]);
        expect(store.phase()).toBe('signedOut');
    });

    it('reads the state with the cookie session on the same-origin api', async () => {
        const store = await open();
        // No header at all: no Authorization, and a GET has no Content-Type.
        expect(calls).toEqual([
            expect.objectContaining({
                url: '/api/minecraft/account-link',
                method: 'GET',
                headers: {},
                withCredentials: true,
            }),
        ]);
        expect(store.phase()).toBe('unlinked');
    });

    it('shows linking switched off as unavailable, and offers nothing', async () => {
        const store = await open(answer(200, { ...unlinked, availability: 'unavailable' }));
        expect(store.phase()).toBe('unavailable');
        expect(await store.start()).toBe(false);
        expect(calls).toHaveLength(1);
    });

    it('shows a failed first read as unknown and reads again on request', async () => {
        const store = await open(offline);
        expect(store.phase()).toBe('unknown');
        answers.push(answer(200, linked));
        store.reload();
        await settle();
        expect(store.phase()).toBe('linked');
    });

    it('starts with a fresh idempotency key over the cookie session, and holds the code', async () => {
        const store = await openWithCode();
        const start = calls[1];
        expect(start.url).toBe('/api/minecraft/account-link/challenge');
        expect(start.method).toBe('POST');
        expect(start.headers['Content-Type']).toBe('application/json');
        expect(start.body).toEqual({ idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/) });
        expect(start.withCredentials).toBe(true);
        expect(new Headers(start.headers).has('Authorization')).toBe(false);
        expect(store.phase()).toBe('awaitingProof');
        expect(store.code()).toBe(CODE);
    });

    it('polls at the interval while the proof is awaited, then stops and drops the code', async () => {
        const store = await openWithCode();
        answers.push(answer(200, waiting));
        await vi.advanceTimersByTimeAsync(MINECRAFT_LINK.pollIntervalMs - 1);
        expect(calls).toHaveLength(2);
        await vi.advanceTimersByTimeAsync(1);
        await settle();
        expect(calls).toHaveLength(3);
        expect(store.code()).toBe(CODE);

        answers.push(answer(200, confirming));
        await vi.advanceTimersByTimeAsync(MINECRAFT_LINK.pollIntervalMs);
        await settle();
        expect(store.phase()).toBe('awaitingConfirmation');
        expect(store.code()).toBeNull();

        await vi.advanceTimersByTimeAsync(MINECRAFT_LINK.pollIntervalMs * 5);
        expect(calls).toHaveLength(4);
    });

    it('never puts the code in a URL or a log', async () => {
        const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map(level => vi.spyOn(console, level));
        const store = await openWithCode();
        answers.push(answer(200, waiting), answer(200, waiting));
        await vi.advanceTimersByTimeAsync(MINECRAFT_LINK.pollIntervalMs * 2);
        await store.copy();
        expect(calls.every(call => !call.url.includes(CODE))).toBe(true);
        for (const spy of logged) {
            expect(JSON.stringify(spy.mock.calls)).not.toContain(CODE);
        }
    });

    it('pauses the poll while the page is hidden and catches up when it comes back', async () => {
        await openWithCode();
        hidden = true;
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(MINECRAFT_LINK.pollIntervalMs * 10);
        expect(calls).toHaveLength(2);

        hidden = false;
        answers.push(answer(200, waiting));
        document.dispatchEvent(new Event('visibilitychange'));
        await settle();
        expect(calls).toHaveLength(3);
    });

    it('keeps the code through a failed poll', async () => {
        const store = await openWithCode();
        answers.push(answer(502, null));
        await vi.advanceTimersByTimeAsync(MINECRAFT_LINK.pollIntervalMs);
        await settle();
        expect(store.code()).toBe(CODE);
        expect(store.phase()).toBe('awaitingProof');
    });

    it('honours a 429 Retry-After before asking again', async () => {
        const store = await openWithCode();
        answers.push(answer(429, { statusCode: 429, code: 'rate_limited', message: 'x' }, { 'Retry-After': '20' }));
        await vi.advanceTimersByTimeAsync(MINECRAFT_LINK.pollIntervalMs);
        await settle();
        expect(store.notice()).toBe('rate');
        expect(store.blocked()).toBe(true);
        await store.cancel();
        expect(calls).toHaveLength(3);

        await vi.advanceTimersByTimeAsync(20_000 - 1);
        expect(calls).toHaveLength(3);
        answers.push(answer(200, waiting));
        await vi.advanceTimersByTimeAsync(1);
        await settle();
        expect(calls).toHaveLength(4);
        expect(store.blocked()).toBe(false);
        expect(store.code()).toBe(CODE);
    });

    it.each([401, 403])('treats a %i as signed out, and stops asking', async status => {
        const store = await openWithCode();
        answers.push(answer(status, null));
        await vi.advanceTimersByTimeAsync(MINECRAFT_LINK.pollIntervalMs);
        await settle();
        expect(store.phase()).toBe('signedOut');
        expect(store.notice()).toBe('signedOut');
        expect(store.code()).toBeNull();
        await vi.advanceTimersByTimeAsync(MINECRAFT_LINK.pollIntervalMs * 5);
        expect(calls).toHaveLength(3);
    });

    it('confirms the proved player with both ids', async () => {
        const store = await open(answer(200, confirming));
        answers.push(answer(200, linked));
        await store.confirm();
        expect(calls[1]).toEqual(expect.objectContaining({
            url: '/api/minecraft/account-link/challenge/confirm',
            method: 'POST',
            body: { challengeId: CHALLENGE, confirmationId: CONFIRMATION },
        }));
        expect(store.phase()).toBe('linked');
        expect(store.notice()).toBe('linked');
    });

    it('cancels a waiting code with DELETE /challenge', async () => {
        const store = await openWithCode();
        answers.push(answer(200, unlinked));
        await store.cancel();
        expect(calls[2]).toEqual(expect.objectContaining({ url: '/api/minecraft/account-link/challenge', method: 'DELETE', body: null }));
        expect(store.code()).toBeNull();
        expect(store.phase()).toBe('unlinked');
        expect(store.notice()).toBe('cancelled');
    });

    it('unlinks with DELETE on the base route', async () => {
        const store = await open(answer(200, linked));
        answers.push(answer(200, unlinked));
        await store.unlink();
        expect(calls[1]).toEqual(expect.objectContaining({ url: '/api/minecraft/account-link', method: 'DELETE' }));
        expect(store.phase()).toBe('unlinked');
        expect(store.notice()).toBe('unlinked');
    });

    it('renews the session once after a 401 and sends the write again', async () => {
        const store = await open(answer(200, linked));
        const renew = vi.fn(async () => true);
        // The stand-in object the store holds: from here on a renewal succeeds.
        Object.assign(TestBed.inject(PmdAuthService), { renewSession: renew });
        answers.push(answer(401, null), answer(200, unlinked));
        await store.unlink();
        expect(renew).toHaveBeenCalledTimes(1);
        const unlink = expect.objectContaining({ url: '/api/minecraft/account-link', method: 'DELETE', withCredentials: true });
        expect(calls.slice(1)).toEqual([unlink, unlink]);
        expect(store.phase()).toBe('unlinked');
        expect(store.notice()).toBe('unlinked');
    });

    it('runs the code out at its expiry, and stops polling', async () => {
        const store = await openWithCode();
        for (let i = 0; i < 200; i++) answers.push(answer(200, waiting));
        await vi.advanceTimersByTimeAsync(5 * 60_000);
        await settle();
        expect(store.code()).toBeNull();
        expect(store.notice()).toBe('expired');
        expect(store.phase()).toBe('unlinked');
        const asked = calls.length;
        await vi.advanceTimersByTimeAsync(MINECRAFT_LINK.pollIntervalMs * 5);
        expect(calls).toHaveLength(asked);
    });

    it('says a code the server refused as expired when it was', async () => {
        const store = await open(answer(200, confirming));
        answers.push(answer(409, { statusCode: 409, code: 'expired', message: 'x' }), answer(200, unlinked));
        await store.confirm();
        await settle();
        expect(store.notice()).toBe('expired');
        expect(store.phase()).toBe('unlinked');
    });

    it('offers a new code when the dialog was reopened mid-challenge', async () => {
        const store = await open(answer(200, waiting));
        expect(store.phase()).toBe('awaitingProof');
        expect(store.code()).toBeNull();
        answers.push(answer(201, { ...started, challengeId: '33333333-3333-4333-8333-333333333333' }));
        expect(await store.start()).toBe(true);
        expect(store.code()).toBe(CODE);
    });

    it('forgets everything when the account changes', async () => {
        const store = await openWithCode();
        answers.push(answer(200, unlinked));
        accountVersion.set(2);
        TestBed.tick();
        expect(store.code()).toBeNull();
        expect(store.state()).toBeNull();
        await settle();
        expect(store.phase()).toBe('unlinked');
    });
});
