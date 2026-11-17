import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
    coinPrizeForDayKey,
    gameDayKey,
    hubVisitorForDayKey,
} from '@singularity/pmd-contracts';
import { DailyCycleService } from './daily-cycle.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';

/**
 * The daily cycle client (doc 20 §8 / doc 21 §4), on the game day (#1453).
 * Three properties, and the offline one is not a nice-to-have — doc 21 §6
 * makes it a hard requirement:
 *
 * 1. **The server's clock.** `ServerClock` decides which game day it is
 *    (02:00 America/New_York), so two players either side of the boundary
 *    (or one device that is a day fast) still see the same visitor and pot.
 * 2. **The server's dayKey is advisory.** Its body is used when it names
 *    that game day; an api-time still keying the UTC day cannot split it.
 * 3. **Local fallback, and the SAME content.** Every failure — offline, a
 *    non-2xx, a timeout, a body that doesn't match the contract — leaves the
 *    clock untrusted, runs the identical pure function on the device clock
 *    and reports `source: 'local'`. Nothing throws into the hub, and nothing
 *    is a spinner that never resolves.
 *
 * There used to be a fourth and a fifth, about the coin flip's claim: its
 * outcome was the server's, so the client refused offline rather than
 * rolling, and a replay re-read the stored roll rather than re-rolling. The
 * daily is now the Daily Dig, a skill round no server can score, so
 * `claimCoinFlip` is gone and those properties moved into the save
 * (`daily-dig-record.spec.ts`). The route itself is untouched and still
 * deployed; nothing on this side calls it.
 */

const DAY = '2026-09-11';

function jsonResponse(body: unknown, ok = true): Response {
    return {
        ok,
        status: ok ? 200 : 500,
        json: async () => body,
    } as unknown as Response;
}

/** A game-day server's answer for `dayKey`, stamped at noon UTC (08:00 New York). */
function serverDay(dayKey = DAY, serverTime = `${dayKey}T12:00:00.000Z`) {
    return {
        dayKey,
        serverTime,
        visitor: hubVisitorForDayKey(dayKey),
        coinPrize: coinPrizeForDayKey(dayKey),
        dayRule: 1,
    };
}

/** Today's game day on this device's clock. */
const today = () => gameDayKey(new Date());

describe('DailyCycleService (doc 21 §4, game day #1453)', () => {
    let daily: DailyCycleService;
    let signedIn: boolean;
    let fetchMock: ReturnType<typeof vi.fn>;

    function configure(): void {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                DailyCycleService,
                {
                    provide: PmdAuthService,
                    useValue: { isSignedIn: () => signedIn, renewSession: async () => false },
                },
            ],
        });
        // The clock as the app runs it: started, so the day rolls on its timer.
        TestBed.inject(ServerClock).start();
        daily = TestBed.inject(DailyCycleService);
    }

    beforeEach(() => {
        signedIn = true;
        fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        configure();
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    describe('resolving the day', () => {
        it("takes the day from the server's clock over this device's", async () => {
            // A server a day ahead of us: its clock is the one that ships.
            fetchMock.mockResolvedValue(jsonResponse(serverDay('2099-01-02')));
            const resolved = await daily.resolve();
            expect(resolved.source).toBe('server');
            expect(resolved.dayKey).toBe('2099-01-02');
            expect(resolved.serverTime.slice(0, 10)).toBe('2099-01-02');
            expect(resolved.visitor).toEqual(hubVisitorForDayKey('2099-01-02'));
            expect(resolved.prize).toEqual(coinPrizeForDayKey('2099-01-02'));
        });

        it("uses the server body's content when it names the game day", async () => {
            // A visitor the generator would not pick for DAY proves the body
            // was read rather than recomputed.
            const body = { ...serverDay(DAY), visitor: hubVisitorForDayKey('2000-01-01') };
            fetchMock.mockResolvedValue(jsonResponse(body));
            const resolved = await daily.resolve();
            expect(resolved.dayKey).toBe(DAY);
            expect(resolved.visitor).toEqual(hubVisitorForDayKey('2000-01-01'));
        });

        it("treats an old UTC api-time's dayKey as advisory", async () => {
            // 03:00Z on the 5th is 23:00 EDT on the 4th: the UTC server says
            // the 5th, the game day is still the 4th.
            const utcServer = serverDay('2026-10-05', '2026-10-05T03:00:00.000Z') as Record<string, unknown>;
            delete utcServer['dayRule'];
            fetchMock.mockResolvedValue(jsonResponse(utcServer));
            const resolved = await daily.resolve();
            expect(resolved.dayKey).toBe('2026-10-04');
            expect(resolved.visitor).toEqual(hubVisitorForDayKey('2026-10-04'));
            expect(resolved.prize).toEqual(coinPrizeForDayKey('2026-10-04'));
            expect(resolved.source).toBe('server');
        });

        it('falls back to the local clock when the request fails', async () => {
            fetchMock.mockRejectedValue(new Error('offline'));
            const resolved = await daily.resolve();
            expect(resolved.source).toBe('local');
            expect(resolved.dayKey).toBe(today());
        });

        it('falls back on a non-2xx rather than throwing', async () => {
            fetchMock.mockResolvedValue(jsonResponse({ message: 'Bad Gateway' }, false));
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
            fetchMock.mockResolvedValue(jsonResponse(serverDay(today(), new Date().toISOString())));
            const online = await daily.resolve();

            configure();
            fetchMock.mockRejectedValue(new Error('offline'));
            const offline = await daily.resolve();

            expect(offline.dayKey).toBe(online.dayKey);
            expect(offline.visitor).toEqual(online.visitor);
            expect(offline.prize).toEqual(online.prize);
            expect(offline.source).not.toBe(online.source);
        });

        it('caches a server answer for the lifetime of its game day', async () => {
            fetchMock.mockResolvedValue(jsonResponse(serverDay(today(), new Date().toISOString())));
            await daily.resolve();
            await daily.resolve();
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        it('rolls at 02:00 New York with no new request', async () => {
            vi.useFakeTimers({
                toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'],
                now: new Date('2026-10-04T05:58:00.000Z'),
            });
            configure();
            fetchMock.mockResolvedValue(jsonResponse(serverDay('2026-10-03', '2026-10-04T05:58:00.000Z')));
            expect((await daily.resolve()).dayKey).toBe('2026-10-03');

            vi.advanceTimersByTime(2 * 60_000);
            const next = await daily.resolve();
            expect(next.dayKey).toBe('2026-10-04');
            expect(next.visitor).toEqual(hubVisitorForDayKey('2026-10-04'));
            expect(next.source).toBe('server');
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        it('re-asks after a local fallback — being offline once is not forever', async () => {
            fetchMock.mockRejectedValueOnce(new Error('offline'));
            expect((await daily.resolve()).source).toBe('local');
            fetchMock.mockResolvedValue(jsonResponse(serverDay(today(), new Date().toISOString())));
            expect((await daily.resolve()).source).toBe('server');
        });

        it('coalesces concurrent resolutions into one request', async () => {
            fetchMock.mockResolvedValue(jsonResponse(serverDay(today(), new Date().toISOString())));
            await Promise.all([daily.resolve(), daily.resolve(), daily.resolve()]);
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        it('goes with the cookie session and no Authorization header', async () => {
            fetchMock.mockResolvedValue(jsonResponse(serverDay()));
            await daily.resolve();
            const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
            expect(init.credentials).toBe('include');
            expect(new Headers(init.headers).has('Authorization')).toBe(false);
        });

        it("follows the clock's trust, pinned or synced", async () => {
            TestBed.inject(ServerClock).pin({ trusted: true });
            const resolved = await daily.resolve();
            expect(resolved.source).toBe('server');
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('is well-formed for any game day the local clock can name', () => {
            // 03:00Z on 1 March is 22:00 EST on 28 February.
            const local = daily.localDay(new Date('2031-03-01T03:00:00.000Z'));
            expect(local.dayKey).toBe('2031-02-28');
            expect(local.serverTime).toBe('2031-03-01T03:00:00.000Z');
            expect(local.visitor.dexNo).toBeGreaterThan(0);
            expect(local.prize.money).toBeGreaterThanOrEqual(0);
        });
    });
});
