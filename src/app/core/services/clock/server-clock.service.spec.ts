import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { coinPrizeForDayKey, hubVisitorForDayKey } from '@singularity/pmd-contracts';
import { DAILY } from '../../../shared/config/balance.config';
import { ServerClock } from './server-clock.service';

/**
 * The client's clock is the server's (#1453). What has to hold:
 *
 * 1. The offset is taken against the MIDPOINT of the round trip.
 * 2. After a sync, time advances on `performance.now()`, so winding the
 *    device clock moves nothing.
 * 3. `gameDay` flips at 02:00 New York: 06:00Z in EDT, 07:00Z in EST.
 * 4. Re-syncs on return are bounded by the minimum interval.
 * 5. Offline is the device clock, untrusted, and never a throw.
 *
 * The clock is faked down to `performance.now()`. `vi.setSystemTime` moves
 * `Date` alone, which is exactly a player changing the device clock.
 */

const MIN_GAP = DAILY.clockResyncMinIntervalMs;

function dailyBody(serverTime: string, dayKey = serverTime.slice(0, 10)) {
    return {
        dayKey,
        serverTime,
        visitor: hubVisitorForDayKey(dayKey),
        coinPrize: coinPrizeForDayKey(dayKey),
        dayRule: 1,
    };
}

function jsonResponse(body: unknown, ok = true): Response {
    return { ok, status: ok ? 200 : 500, json: async () => body } as unknown as Response;
}

describe('ServerClock (#1453)', () => {
    let fetchMock: ReturnType<typeof vi.fn>;
    let visibility: DocumentVisibilityState;

    /** The clock as the app runs it: built, and started (`provideGameClock()`). */
    function clock(): ServerClock {
        const built = TestBed.inject(ServerClock);
        built.start();
        return built;
    }

    it('arms no listener or timer when it is only built', () => {
        const listen = vi.spyOn(window, 'addEventListener');
        const interval = vi.spyOn(globalThis, 'setInterval');
        TestBed.inject(ServerClock).now();
        expect(listen).not.toHaveBeenCalledWith('focus', expect.anything());
        expect(interval).not.toHaveBeenCalled();
        listen.mockRestore();
        interval.mockRestore();
    });

    function setVisibility(state: DocumentVisibilityState): void {
        visibility = state;
        document.dispatchEvent(new Event('visibilitychange'));
    }

    beforeEach(() => {
        vi.useFakeTimers({
            toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'],
            now: new Date('2026-10-04T12:00:00.000Z'),
        });
        visibility = 'visible';
        vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
        fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    describe('syncing', () => {
        it('takes the offset against the midpoint of the round trip', async () => {
            const sentAt = Date.now();
            const server = Date.parse('2026-10-04T15:00:00.000Z');
            fetchMock.mockImplementation(async () => {
                // 400ms on the wire; the server stamped its answer at 200.
                vi.advanceTimersByTime(400);
                return jsonResponse(dailyBody(new Date(server).toISOString()));
            });

            expect(await clock().sync()).toBe(true);

            const state = clock().state();
            expect(state.rttMs).toBe(400);
            expect(state.offsetMs).toBe(server - (sentAt + 200));
            // Received 200ms after the server's stamp.
            expect(clock().now().getTime()).toBe(server + 200);
            expect(clock().trusted()).toBe(true);
            expect(clock().gameDay()).toBe('2026-10-04');
        });

        it('keeps the body for the daily cycle to read', async () => {
            fetchMock.mockResolvedValue(jsonResponse(dailyBody('2026-10-04T15:00:00.000Z')));
            await clock().sync();
            expect(clock().daily()?.dayKey).toBe('2026-10-04');
        });

        it('advances on the monotonic clock: winding the device clock moves nothing', async () => {
            const server = Date.parse('2026-10-04T15:00:00.000Z');
            fetchMock.mockResolvedValue(jsonResponse(dailyBody(new Date(server).toISOString())));
            await clock().sync();

            vi.setSystemTime(new Date('2026-12-25T00:00:00.000Z'));
            expect(clock().now().getTime()).toBe(server);
            expect(clock().gameDay()).toBe('2026-10-04');

            vi.advanceTimersByTime(90_000);
            expect(clock().now().getTime()).toBe(server + 90_000);
        });

        it('coalesces concurrent syncs into one request', async () => {
            fetchMock.mockResolvedValue(jsonResponse(dailyBody('2026-10-04T12:00:00.000Z')));
            await Promise.all([clock().sync(), clock().ensureSynced(), clock().sync()]);
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        it('ensureSynced does not ask again once trusted', async () => {
            fetchMock.mockResolvedValue(jsonResponse(dailyBody('2026-10-04T12:00:00.000Z')));
            await clock().ensureSynced();
            await clock().ensureSynced();
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        it('tells a listener the time base moved', async () => {
            const listener = vi.fn();
            clock().onSync(listener);
            fetchMock.mockResolvedValue(jsonResponse(dailyBody('2026-10-04T15:00:00.000Z')));
            await clock().sync();
            expect(listener).toHaveBeenCalledTimes(1);
        });
    });

    describe("the device's offset (doc 52 §8)", () => {
        it('is null until the server has answered', async () => {
            expect(clock().deviceOffsetMs()).toBeNull();
            fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
            await clock().sync();
            expect(clock().deviceOffsetMs()).toBeNull();
        });

        it('is positive for a device 47 minutes slow, and negative for one fast', async () => {
            const server = Date.parse('2026-10-04T12:47:00.000Z');
            fetchMock.mockResolvedValue(jsonResponse(dailyBody(new Date(server).toISOString())));
            await clock().sync();
            expect(clock().deviceOffsetMs()).toBe(47 * 60_000);

            clock().pin({ offsetMs: -47 * 60_000 });
            expect(clock().deviceOffsetMs()).toBe(-47 * 60_000);
        });

        it('keeps the last answer through a failed re-sync, and forgets it on unpin', async () => {
            fetchMock.mockResolvedValueOnce(jsonResponse(dailyBody('2026-10-04T12:47:00.000Z')));
            await clock().sync();
            fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
            await clock().sync();
            expect(clock().deviceOffsetMs()).toBe(47 * 60_000);

            clock().pin({ trusted: true });
            clock().unpin();
            expect(clock().deviceOffsetMs()).toBeNull();
        });
    });

    describe('the game day', () => {
        it('flips at 06:00Z while New York is on EDT', () => {
            vi.setSystemTime(new Date('2026-10-04T05:59:00.000Z'));
            expect(clock().gameDay()).toBe('2026-10-03');
            vi.advanceTimersByTime(59_999);
            expect(clock().gameDay()).toBe('2026-10-03');
            vi.advanceTimersByTime(1);
            expect(clock().gameDay()).toBe('2026-10-04');
        });

        it('flips at 07:00Z while New York is on EST', () => {
            vi.setSystemTime(new Date('2026-12-04T06:59:00.000Z'));
            expect(clock().gameDay()).toBe('2026-12-03');
            vi.advanceTimersByTime(59_999);
            expect(clock().gameDay()).toBe('2026-12-03');
            vi.advanceTimersByTime(1);
            expect(clock().gameDay()).toBe('2026-12-04');
        });

        it("flips on the server's clock, not the device's", async () => {
            // The device is an hour slow: by its own clock the flip is an hour off.
            vi.setSystemTime(new Date('2026-10-04T05:00:00.000Z'));
            fetchMock.mockResolvedValue(jsonResponse(dailyBody('2026-10-04T05:59:30.000Z', '2026-10-03')));
            await clock().sync();
            expect(clock().gameDay()).toBe('2026-10-03');
            vi.advanceTimersByTime(30_000);
            expect(clock().gameDay()).toBe('2026-10-04');
        });

        it('gives the raid week of the game day (Monday 02:00 New York)', () => {
            // Monday 2026-10-05 05:30Z is 01:30 EDT: still Sunday's game day.
            vi.setSystemTime(new Date('2026-10-05T05:30:00.000Z'));
            expect(clock().gameWeek()).toBe('2026-W40');
            vi.advanceTimersByTime(30 * 60_000);
            expect(clock().gameWeek()).toBe('2026-W41');
        });
    });

    describe('re-syncing', () => {
        beforeEach(async () => {
            fetchMock.mockImplementation(async () => jsonResponse(dailyBody(new Date().toISOString())));
            await clock().sync();
            fetchMock.mockClear();
        });

        it('re-syncs on return to visible, at most once per minimum interval', async () => {
            vi.advanceTimersByTime(60_000);
            setVisibility('visible');
            window.dispatchEvent(new Event('focus'));
            expect(fetchMock).not.toHaveBeenCalled();

            vi.advanceTimersByTime(MIN_GAP);
            setVisibility('visible');
            await vi.advanceTimersByTimeAsync(0);
            expect(fetchMock).toHaveBeenCalledTimes(1);

            // …and the focus that follows the same tab-in asks nothing more.
            window.dispatchEvent(new Event('focus'));
            await vi.advanceTimersByTimeAsync(0);
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        it('re-syncs on window focus past the minimum interval', async () => {
            vi.advanceTimersByTime(MIN_GAP);
            window.dispatchEvent(new Event('focus'));
            await vi.advanceTimersByTimeAsync(0);
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        it('does not re-sync on going hidden', async () => {
            vi.advanceTimersByTime(MIN_GAP);
            setVisibility('hidden');
            await vi.advanceTimersByTimeAsync(0);
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('re-syncs periodically while visible, and not while hidden', async () => {
            await vi.advanceTimersByTimeAsync(DAILY.clockResyncIntervalMs);
            expect(fetchMock).toHaveBeenCalledTimes(1);
            visibility = 'hidden';
            await vi.advanceTimersByTimeAsync(DAILY.clockResyncIntervalMs);
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        it('keeps the periodic and visibility re-syncs inside the clock-read throttle', () => {
            // api-time's `clock-read` is 120 a minute per caller; this asks
            // at most once per minimum interval, per tab.
            expect(MIN_GAP).toBeGreaterThanOrEqual(5 * 60_000);
            expect(DAILY.clockResyncIntervalMs).toBeGreaterThanOrEqual(MIN_GAP);
        });
    });

    it('makes no request until a consumer asks for one', async () => {
        clock();
        await vi.advanceTimersByTimeAsync(DAILY.clockResyncIntervalMs);
        window.dispatchEvent(new Event('focus'));
        await vi.advanceTimersByTimeAsync(0);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    describe('offline', () => {
        it('is the device clock, untrusted, when the request fails', async () => {
            fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
            expect(await clock().sync()).toBe(false);
            expect(clock().trusted()).toBe(false);
            expect(clock().now().getTime()).toBe(Date.now());
            expect(clock().daily()).toBeNull();
        });

        it('stays untrusted on a non-2xx or a body the contract rejects', async () => {
            fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'Bad Gateway' }, false));
            expect(await clock().sync()).toBe(false);
            fetchMock.mockResolvedValueOnce(jsonResponse({ dayKey: '2026-10-04', serverTime: 'soon' }));
            expect(await clock().sync()).toBe(false);
            expect(clock().trusted()).toBe(false);
        });

        it('stays untrusted when the request times out', async () => {
            fetchMock.mockImplementation(
                (_url: string, init: RequestInit) =>
                    new Promise((_resolve, reject) =>
                        init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))),
                    ),
            );
            const pending = clock().sync(1_000);
            await vi.advanceTimersByTimeAsync(1_000);
            expect(await pending).toBe(false);
            expect(clock().trusted()).toBe(false);
        });

        it('drops trust when a later sync fails, but keeps the last good time', async () => {
            const server = Date.parse('2026-10-04T15:00:00.000Z');
            fetchMock.mockResolvedValueOnce(jsonResponse(dailyBody(new Date(server).toISOString())));
            await clock().sync();
            fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
            expect(await clock().sync()).toBe(false);
            expect(clock().trusted()).toBe(false);
            expect(clock().now().getTime()).toBe(server);
        });
    });

    describe('pinning (the test API)', () => {
        it('pins the offset and the trust flag, and ignores the network until unpinned', async () => {
            clock().pin({ offsetMs: 3_600_000, trusted: true });
            expect(clock().trusted()).toBe(true);
            expect(clock().now().getTime()).toBe(Date.now() + 3_600_000);

            expect(await clock().sync()).toBe(true);
            expect(fetchMock).not.toHaveBeenCalled();

            clock().unpin();
            expect(clock().trusted()).toBe(false);
            expect(clock().state().pinned).toBe(false);
            expect(clock().now().getTime()).toBe(Date.now());
        });

        it('keeps the current value of a field the pin omits', () => {
            clock().pin({ offsetMs: 60_000 });
            clock().pin({ trusted: true });
            expect(clock().state().offsetMs).toBe(60_000);
            expect(clock().trusted()).toBe(true);
        });
    });
});
