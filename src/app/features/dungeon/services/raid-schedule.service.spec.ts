import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import type { HttpRequest } from '@angular/common/http';
import { coinPrizeForDayKey, hubVisitorForDayKey, raidForWeekKey } from '@singularity/pmd-contracts';
import { newYorkTime } from '../../../../testing/civil-time';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { RaidScheduleService } from './raid-schedule.service';

/**
 * The raid week is the GAME week (#1453): it rolls on Monday at 02:00 New
 * York, on `ServerClock`'s time. Monday 2026-10-05 05:30Z is 01:30 EDT, so
 * the game week is still W40 while the UTC week is already W41 — the window
 * in which an api-time on the UTC rule disagrees.
 */

const MONDAY_EARLY = '2026-10-05T05:30:00.000Z';

function jsonResponse(body: unknown, ok = true): Response {
    return { ok, status: ok ? 200 : 500, json: async () => body } as unknown as Response;
}

/** The clock's `GET /pmd/daily`, which `ServerClock` still fetches itself. */
function daily(serverTime: string) {
    return async (url: string) => {
        if (!url.endsWith('/pmd/daily')) throw new Error(`unexpected fetch ${url}`);
        const dayKey = '2026-10-04';
        return jsonResponse({
            dayKey,
            serverTime,
            visitor: hubVisitorForDayKey(dayKey),
            coinPrize: coinPrizeForDayKey(dayKey),
            dayRule: 1,
        });
    };
}

/** `GET /pmd/raid` through the generated client: that week's raid, or no answer at all. */
function raidAnswer(weekKey: string | null): PmdApiReply {
    return weekKey === null ? 'offline' : { body: { weekKey, raid: raidForWeekKey(weekKey) } };
}

describe('RaidScheduleService on the game week (#1453)', () => {
    let fetchMock: ReturnType<typeof vi.fn>;
    let raids: RaidScheduleService;
    /** How api-time answers `GET /pmd/raid`. */
    let raid: PmdApiReply;
    /** Every `/pmd/raid` request as sent. */
    let raidRequests: HttpRequest<unknown>[];

    beforeEach(() => {
        fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        raid = 'offline';
        raidRequests = [];
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: PmdAuthService, useValue: { isSignedIn: () => false, renewSession: async () => false } },
                answerPmdApiAsSent(request => {
                    raidRequests.push(request);
                    return raid;
                }),
            ],
        });
        raids = TestBed.inject(RaidScheduleService);
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('computes the week locally from the game day', () => {
        const week = raids.localWeek(new Date(MONDAY_EARLY));
        expect(week.weekKey).toBe('2026-W40');
        expect(week.raid).toEqual(raidForWeekKey('2026-W40'));
        expect(week.source).toBe('local');
    });

    it("takes the server's raid when it names the game week", async () => {
        fetchMock.mockImplementation(daily(MONDAY_EARLY));
        raid = raidAnswer('2026-W40');
        const week = await raids.resolve();
        expect(week).toEqual({ weekKey: '2026-W40', raid: raidForWeekKey('2026-W40'), source: 'server' });
        // Public: the week is everyone's, so the generated client asks it with no query.
        expect(raidRequests.map(request => `${request.method} ${request.urlWithParams}`)).toEqual(['GET /api/pmd/raid']);
    });

    it("treats an old UTC api-time's week as advisory once the clock is trusted", async () => {
        fetchMock.mockImplementation(daily(MONDAY_EARLY));
        raid = raidAnswer('2026-W41');
        const week = await raids.resolve();
        expect(week.weekKey).toBe('2026-W40');
        expect(week.raid).toEqual(raidForWeekKey('2026-W40'));
        expect(week.source).toBe('server');
    });

    it('keeps the game week, from the trusted clock, when /pmd/raid is down', async () => {
        fetchMock.mockImplementation(daily(MONDAY_EARLY));
        raid = raidAnswer(null);
        const week = await raids.resolve();
        expect(week.weekKey).toBe('2026-W40');
        expect(week.source).toBe('server');
    });

    it('is the device week, untrusted, with the API unreachable', async () => {
        // The device clock pinned a minute before the Monday 02:00 roll, so
        // the answer is one week by construction — not whichever week the
        // box is in, read twice and racing the roll between the reads. Only
        // `Date` is faked: the clock's sync timeout stays on real timers.
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(newYorkTime(2026, 9, 12, 1, 59));
        fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
        raid = 'offline';
        const week = await raids.resolve();
        expect(week.source).toBe('local');
        expect(week.weekKey).toBe('2026-W41');
        expect(week.raid).toEqual(raidForWeekKey('2026-W41'));
    });
});
