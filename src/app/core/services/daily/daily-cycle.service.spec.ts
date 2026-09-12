import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
    coinPrizeForDayKey,
    hubVisitorForDayKey,
    utcDayKey,
} from '@singularity/pmd-contracts';
import { DailyCycleService } from './daily-cycle.service';
import { PmdAuthService } from '../auth/pmd-auth.service';

/**
 * The daily cycle client (doc 20 §8 / doc 21 §4). Four properties, and the
 * offline one is not a nice-to-have — doc 21 §6 makes it a hard requirement:
 *
 * 1. **Server-preferred.** api-time's clock decides which UTC day it is, so
 *    two players either side of 00:00 UTC (or one device that is a day fast)
 *    still see the same visitor and the same pot.
 * 2. **Local fallback, and the SAME content.** Every failure — offline, a
 *    non-2xx, a timeout, a body that doesn't match the contract — falls back
 *    to the identical pure function on the device clock and reports
 *    `source: 'local'`. Nothing throws into the hub, and nothing is a
 *    spinner that never resolves.
 * 3. **The flip is the one exception.** Its outcome is the server's, so
 *    offline it REFUSES rather than rolling locally. Both refusals leave the
 *    flip unspent: a flip whose prize evaporates is worse than no flip.
 * 4. **A replay is a re-read, not a re-roll**, which is what makes a lost
 *    response and a reload both harmless.
 */

const DAY = '2026-09-11';

function jsonResponse(body: unknown, ok = true): Response {
    return {
        ok,
        status: ok ? 200 : 500,
        json: async () => body,
    } as unknown as Response;
}

function serverDay(dayKey = DAY) {
    return {
        dayKey,
        serverTime: `${dayKey}T12:00:00.000Z`,
        visitor: hubVisitorForDayKey(dayKey),
        coinPrize: coinPrizeForDayKey(dayKey),
    };
}

describe('DailyCycleService (doc 21 §4)', () => {
    let daily: DailyCycleService;
    let token: string | null;
    /**
     * Deliberately independent of `token`. A player can hold an account and
     * still get no token back — a refresh that could not reach api-time
     * returns null with the session intact — and conflating the two is what
     * told a signed-in owner to sign in (playtest 2026-09-12).
     */
    let signedIn: boolean;
    let fetchMock: ReturnType<typeof vi.fn>;

    function configure(): void {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                DailyCycleService,
                {
                    provide: PmdAuthService,
                    useValue: {
                        getValidAccessToken: async () => token,
                        isSignedIn: () => signedIn,
                    },
                },
            ],
        });
        daily = TestBed.inject(DailyCycleService);
    }

    beforeEach(() => {
        token = 'test-token';
        signedIn = true;
        fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        configure();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    describe('resolving the day', () => {
        it("prefers the server's day over this device's clock", async () => {
            // A server a day ahead of us: its answer is the one that ships.
            fetchMock.mockResolvedValue(jsonResponse(serverDay('2099-01-02')));
            const resolved = await daily.resolve();
            expect(resolved.source).toBe('server');
            expect(resolved.dayKey).toBe('2099-01-02');
            expect(resolved.visitor).toEqual(hubVisitorForDayKey('2099-01-02'));
            expect(resolved.coinPrize).toEqual(coinPrizeForDayKey('2099-01-02'));
        });

        it('falls back to the local clock when the request fails', async () => {
            fetchMock.mockRejectedValue(new Error('offline'));
            const resolved = await daily.resolve();
            expect(resolved.source).toBe('local');
            expect(resolved.dayKey).toBe(utcDayKey(new Date()));
        });

        it('falls back on a non-2xx rather than throwing', async () => {
            // The live shape of "signed out": the PMD controller 401s.
            fetchMock.mockResolvedValue(jsonResponse({ message: 'Unauthorized' }, false));
            const resolved = await daily.resolve();
            expect(resolved.source).toBe('local');
        });

        it('falls back on a body the contract rejects (deployment skew)', async () => {
            fetchMock.mockResolvedValue(jsonResponse({ dayKey: DAY, visitor: 'Pikachu' }));
            const resolved = await daily.resolve();
            expect(resolved.source).toBe('local');
        });

        it('gives the offline player the SAME content the server would have', async () => {
            // The whole promise of the feature: identical pure functions on
            // both sides, so airplane mode changes who you meet not at all.
            fetchMock.mockResolvedValue(jsonResponse(serverDay(utcDayKey(new Date()))));
            const online = await daily.resolve();

            configure();
            fetchMock.mockRejectedValue(new Error('offline'));
            const offline = await daily.resolve();

            expect(offline.dayKey).toBe(online.dayKey);
            expect(offline.visitor).toEqual(online.visitor);
            expect(offline.coinPrize).toEqual(online.coinPrize);
            expect(offline.source).not.toBe(online.source);
        });

        it('caches a server answer for the lifetime of its day key', async () => {
            fetchMock.mockResolvedValue(jsonResponse(serverDay(utcDayKey(new Date()))));
            await daily.resolve();
            await daily.resolve();
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        it('re-asks after a local fallback — being offline once is not forever', async () => {
            fetchMock.mockRejectedValueOnce(new Error('offline'));
            expect((await daily.resolve()).source).toBe('local');
            fetchMock.mockResolvedValue(jsonResponse(serverDay(utcDayKey(new Date()))));
            expect((await daily.resolve()).source).toBe('server');
        });

        it('coalesces concurrent resolutions into one request', async () => {
            fetchMock.mockResolvedValue(jsonResponse(serverDay(utcDayKey(new Date()))));
            await Promise.all([daily.resolve(), daily.resolve(), daily.resolve()]);
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        it('carries the bearer token when there is one', async () => {
            fetchMock.mockResolvedValue(jsonResponse(serverDay()));
            await daily.resolve();
            const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
            expect((init.headers as Record<string, string>)['Authorization']).toBe(
                'Bearer test-token',
            );
        });

        it('is well-formed for any day the local clock can name', () => {
            const local = daily.localDay(new Date('2031-02-28T23:59:59.000Z'));
            expect(local.dayKey).toBe('2031-02-28');
            expect(local.visitor.dexNo).toBeGreaterThan(0);
            expect(local.coinPrize.money).toBeGreaterThanOrEqual(0);
        });
    });

    describe('claiming the coin flip', () => {
        it('reports the win the server rolled', async () => {
            fetchMock.mockResolvedValue(
                jsonResponse({
                    dayKey: DAY,
                    kind: 'coin-flip',
                    won: true,
                    prize: { itemId: 'oran_berry', money: 300 },
                    alreadyClaimed: false,
                }),
            );
            const outcome = await daily.claimCoinFlip();
            expect(outcome).toEqual({
                kind: 'won',
                dayKey: DAY,
                prize: { itemId: 'oran_berry', money: 300 },
                alreadyClaimed: false,
            });
        });

        it('reports a loss as a loss, not as a failure', async () => {
            fetchMock.mockResolvedValue(
                jsonResponse({
                    dayKey: DAY,
                    kind: 'coin-flip',
                    won: false,
                    prize: null,
                    alreadyClaimed: false,
                }),
            );
            expect(await daily.claimCoinFlip()).toEqual({
                kind: 'lost',
                dayKey: DAY,
                alreadyClaimed: false,
            });
        });

        it('carries `alreadyClaimed` through, so a replay reads as a replay', async () => {
            fetchMock.mockResolvedValue(
                jsonResponse({
                    dayKey: DAY,
                    kind: 'coin-flip',
                    won: true,
                    prize: { itemId: 'oran_berry', money: 300 },
                    alreadyClaimed: true,
                }),
            );
            const outcome = await daily.claimCoinFlip();
            expect(outcome.kind === 'won' && outcome.alreadyClaimed).toBe(true);
        });

        it('sends no day of its own — the server stamps its own UTC day', async () => {
            fetchMock.mockResolvedValue(
                jsonResponse({
                    dayKey: DAY,
                    kind: 'coin-flip',
                    won: false,
                    prize: null,
                    alreadyClaimed: false,
                }),
            );
            await daily.claimCoinFlip();
            const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
            expect(JSON.parse(String(init.body))).toEqual({ kind: 'coin-flip' });
        });

        it('refuses offline instead of rolling locally', async () => {
            fetchMock.mockRejectedValue(new Error('offline'));
            expect(await daily.claimCoinFlip()).toEqual({ kind: 'offline' });
        });

        it('refuses on a non-2xx instead of inventing an outcome', async () => {
            fetchMock.mockResolvedValue(jsonResponse({ message: 'boom' }, false));
            expect(await daily.claimCoinFlip()).toEqual({ kind: 'offline' });
        });

        it('refuses a body the contract rejects', async () => {
            fetchMock.mockResolvedValue(jsonResponse({ won: 'yes' }));
            expect(await daily.claimCoinFlip()).toEqual({ kind: 'offline' });
        });

        it('never reaches the network signed out', async () => {
            token = null;
            signedIn = false;
            configure();
            expect(await daily.claimCoinFlip()).toEqual({ kind: 'signed-out' });
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('never says "sign in" to a player who is signed in', async () => {
            // The account is there; only the token could not be minted (a
            // refresh that never reached api-time, or a session still being
            // validated at boot). "Sign in" here is a dead end — there is no
            // action behind it — so this is the post being down, which is
            // true, actionable, and already has its own authored line.
            token = null;
            signedIn = true;
            configure();
            expect(await daily.claimCoinFlip()).toEqual({ kind: 'offline' });
            expect(fetchMock, 'and nothing is claimed without a token').not.toHaveBeenCalled();
        });

        it('prices a win the server reported without a prize', async () => {
            // Nothing is invented: the day's pot is the same pure function on
            // both sides, so it is READ rather than guessed.
            fetchMock.mockResolvedValue(
                jsonResponse({
                    dayKey: DAY,
                    kind: 'coin-flip',
                    won: true,
                    prize: null,
                    alreadyClaimed: false,
                }),
            );
            const outcome = await daily.claimCoinFlip();
            expect(outcome.kind === 'won' && outcome.prize).toEqual(coinPrizeForDayKey(DAY));
        });
    });
});
