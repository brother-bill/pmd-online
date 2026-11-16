import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { coinPrizeForDayKey, hubVisitorForDayKey, raidForWeekKey } from '@singularity/pmd-contracts';
import { newYorkTime } from '../../../../testing/civil-time';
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

function routes(serverTime: string, weekKey: string | null) {
    return async (url: string) => {
        if (url.endsWith('/pmd/daily')) {
            const dayKey = '2026-10-04';
            return jsonResponse({
                dayKey,
                serverTime,
                visitor: hubVisitorForDayKey(dayKey),
                coinPrize: coinPrizeForDayKey(dayKey),
                dayRule: 1,
            });
        }
        if (weekKey === null) throw new TypeError('Failed to fetch');
        return jsonResponse({ weekKey, raid: raidForWeekKey(weekKey) });
    };
}

describe('RaidScheduleService on the game week (#1453)', () => {
    let fetchMock: ReturnType<typeof vi.fn>;
    let raids: RaidScheduleService;

    beforeEach(() => {
        fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [{ provide: PmdAuthService, useValue: { isSignedIn: () => false, renewSession: async () => false } }],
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
        fetchMock.mockImplementation(routes(MONDAY_EARLY, '2026-W40'));
        const week = await raids.resolve();
        expect(week).toEqual({ weekKey: '2026-W40', raid: raidForWeekKey('2026-W40'), source: 'server' });
    });

    it("treats an old UTC api-time's week as advisory once the clock is trusted", async () => {
        fetchMock.mockImplementation(routes(MONDAY_EARLY, '2026-W41'));
        const week = await raids.resolve();
        expect(week.weekKey).toBe('2026-W40');
        expect(week.raid).toEqual(raidForWeekKey('2026-W40'));
        expect(week.source).toBe('server');
    });

    it('keeps the game week, from the trusted clock, when /pmd/raid is down', async () => {
        fetchMock.mockImplementation(routes(MONDAY_EARLY, null));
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
        const week = await raids.resolve();
        expect(week.source).toBe('local');
        expect(week.weekKey).toBe('2026-W41');
        expect(week.raid).toEqual(raidForWeekKey('2026-W41'));
    });
});
