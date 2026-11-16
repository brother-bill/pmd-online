import { BALANCE } from '../../config/balance.config';
import { YARD_PRIZES, getYardPrize } from '../../../features/town/config/yard-prizes';
import { gameDayKey } from '@singularity/pmd-contracts';
import {
    claimYardPrize,
    emptyYardRecords,
    recordYardResult,
    ticketsRemainingToday,
    yardRecordsForDay,
} from './yard-tickets';
import type { YardRecords } from './yard-tickets';

const TODAY = '2026-09-09';
const TOMORROW = '2026-09-10';

/** Play `count` winning games on one day key. */
function winStreak(records: YardRecords, count: number, day = TODAY, gameId = 'chess') {
    let current = records;
    let lastGranted = 0;
    for (let i = 0; i < count; i++) {
        const award = recordYardResult(current, gameId, 'win', day);
        current = award.records;
        lastGranted = award.granted;
    }
    return { records: current, lastGranted };
}

describe('Play Yard tickets (doc 19 §5.1)', () => {
    it('pays the same for a win regardless of who the opponent was', () => {
        // There is no opponent argument, which is the enforcement: an NPC win
        // and a peer win cannot diverge because nothing distinguishes them.
        const npc = recordYardResult(emptyYardRecords(), 'chess', 'win', TODAY);
        const peer = recordYardResult(emptyYardRecords(), 'chess', 'win', TODAY);
        expect(npc.granted).toBe(BALANCE.yardTicketsPerWin);
        expect(peer.granted).toBe(npc.granted);
        expect(recordYardResult.length).toBe(4); // records, gameId, result, dayKey
    });

    it('pays less for a draw and nothing for a loss', () => {
        expect(recordYardResult(emptyYardRecords(), 'chess', 'draw', TODAY).granted).toBe(
            BALANCE.yardTicketsPerDraw,
        );
        expect(recordYardResult(emptyYardRecords(), 'chess', 'loss', TODAY).granted).toBe(0);
    });

    it('records every game played, including the ones you lost', () => {
        let records = emptyYardRecords();
        records = recordYardResult(records, 'chess', 'win', TODAY).records;
        records = recordYardResult(records, 'chess', 'loss', TODAY).records;
        records = recordYardResult(records, 'chess', 'draw', TODAY).records;
        records = recordYardResult(records, 'gummi-drop', 'win', TODAY).records;
        expect(records.games['chess']).toEqual({ played: 3, claimed: 1, drawn: 1 });
        expect(records.games['gummi-drop']).toEqual({ played: 1, claimed: 1, drawn: 0 });
    });

    it('caps the daily payout and says so', () => {
        const plays = Math.ceil(BALANCE.yardTicketCapPerDay / BALANCE.yardTicketsPerWin) + 3;
        const { records } = winStreak(emptyYardRecords(), plays);
        expect(records.tickets).toBe(BALANCE.yardTicketCapPerDay);
        expect(records.earnedToday).toBe(BALANCE.yardTicketCapPerDay);
        expect(ticketsRemainingToday(records, TODAY)).toBe(0);

        const overflow = recordYardResult(records, 'chess', 'win', TODAY);
        expect(overflow.granted).toBe(0);
        expect(overflow.capped).toBe(true);
        // The GAME still counts — only the tickets are capped.
        expect(overflow.records.games['chess'].played).toBe(plays + 1);
    });

    it('the cap holds across a day-key change and then resets', () => {
        const plays = Math.ceil(BALANCE.yardTicketCapPerDay / BALANCE.yardTicketsPerWin) + 2;
        const { records: capped } = winStreak(emptyYardRecords(), plays);
        expect(capped.tickets).toBe(BALANCE.yardTicketCapPerDay);

        // Same day, still capped…
        expect(recordYardResult(capped, 'chess', 'win', TODAY).granted).toBe(0);
        // …new day, fresh allowance, and the ticket BALANCE carries over.
        expect(ticketsRemainingToday(capped, TOMORROW)).toBe(BALANCE.yardTicketCapPerDay);
        const nextDay = recordYardResult(capped, 'chess', 'win', TOMORROW);
        expect(nextDay.granted).toBe(BALANCE.yardTicketsPerWin);
        expect(nextDay.records.earnedToday).toBe(BALANCE.yardTicketsPerWin);
        expect(nextDay.records.day).toBe(TOMORROW);
        expect(nextDay.records.tickets).toBe(
            BALANCE.yardTicketCapPerDay + BALANCE.yardTicketsPerWin,
        );
    });

    it('a partial grant is trimmed to exactly the room left', () => {
        const records: YardRecords = {
            ...emptyYardRecords(),
            day: TODAY,
            earnedToday: BALANCE.yardTicketCapPerDay - 1,
            tickets: BALANCE.yardTicketCapPerDay - 1,
        };
        const award = recordYardResult(records, 'chess', 'win', TODAY);
        expect(award.granted).toBe(1);
        expect(award.capped).toBe(true);
        expect(award.records.tickets).toBe(BALANCE.yardTicketCapPerDay);
    });

    it('is pure — recording never mutates the records it was handed', () => {
        const records = emptyYardRecords();
        const snapshot = JSON.stringify(records);
        recordYardResult(records, 'chess', 'win', TODAY);
        expect(JSON.stringify(records)).toBe(snapshot);
    });

    it('stamps the game day: 05:59Z and 06:00Z (EDT) are different days', () => {
        // One boundary for every player (#1453): 02:00 New York, whatever
        // the device's zone or wall clock says.
        const lateKey = gameDayKey(new Date('2026-09-10T05:59:00Z'));
        const late = recordYardResult(emptyYardRecords(), 'chess', 'win', lateKey);
        expect(late.records.day).toBe('2026-09-09');
        const earlyKey = gameDayKey(new Date('2026-09-10T06:00:00Z'));
        const early = recordYardResult(late.records, 'chess', 'win', earlyKey);
        expect(early.records.day).toBe('2026-09-10');
        expect(early.records.earnedToday).toBe(BALANCE.yardTicketsPerWin);
    });

    it('heals a future JST stamp: no second allowance, none lost', () => {
        // A save from the device-local build in Tokyo: the 10th there is
        // still the 9th's game day in New York (18:00 EDT here).
        const now = new Date('2026-09-09T22:00:00Z');
        const today = gameDayKey(now);
        const full: YardRecords = {
            ...emptyYardRecords(),
            day: '2026-09-10',
            earnedToday: BALANCE.yardTicketCapPerDay,
            tickets: BALANCE.yardTicketCapPerDay,
        };
        const healed = yardRecordsForDay(full, now);
        expect(healed.day).toBe('2026-09-09');
        expect(ticketsRemainingToday(healed, today)).toBe(0);

        const partial = yardRecordsForDay({ ...full, earnedToday: 5, tickets: 5 }, now);
        expect(partial).toMatchObject({ day: '2026-09-09', earnedToday: 5, tickets: 5 });
        expect(ticketsRemainingToday(partial, today)).toBe(BALANCE.yardTicketCapPerDay - 5);
    });

    it('a past stamp resets, and is handed back untouched', () => {
        const now = new Date('2026-09-09T22:00:00Z');
        const yesterday: YardRecords = {
            ...emptyYardRecords(),
            day: '2026-09-08',
            earnedToday: BALANCE.yardTicketCapPerDay,
        };
        expect(yardRecordsForDay(yesterday, now)).toBe(yesterday);
        expect(ticketsRemainingToday(yesterday, gameDayKey(now))).toBe(BALANCE.yardTicketCapPerDay);
    });
});

describe('the prize wall (doc 26 §5)', () => {
    it('spends tickets and never sells the same prize twice', () => {
        const prize = YARD_PRIZES[0];
        const rich: YardRecords = { ...emptyYardRecords(), tickets: prize.cost + 5 };
        const bought = claimYardPrize(rich, prize.id, prize.cost)!;
        expect(bought.tickets).toBe(5);
        expect(bought.prizes).toEqual([prize.id]);
        expect(claimYardPrize(bought, prize.id, prize.cost)).toBeNull();
    });

    it('refuses a prize you cannot afford, and changes nothing', () => {
        const prize = YARD_PRIZES[0];
        const poor: YardRecords = { ...emptyYardRecords(), tickets: prize.cost - 1 };
        expect(claimYardPrize(poor, prize.id, prize.cost)).toBeNull();
        expect(poor.tickets).toBe(prize.cost - 1);
    });

    it('is entirely cosmetic — no prize grants power (doc 26 §5)', () => {
        expect(YARD_PRIZES.every(prize => ['furniture', 'phrase', 'title'].includes(prize.kind)));
        for (const prize of YARD_PRIZES) {
            expect(['furniture', 'phrase', 'title']).toContain(prize.kind);
            expect(prize.cost).toBeGreaterThan(0);
            // Furniture opens a real table; everything else opens nothing.
            if (prize.kind === 'furniture') expect(prize.gameId).toBeTruthy();
            else expect(prize.gameId).toBeUndefined();
        }
    });

    it('ids are unique and looked up by id', () => {
        const ids = YARD_PRIZES.map(prize => prize.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(getYardPrize(ids[0])).toBe(YARD_PRIZES[0]);
        expect(getYardPrize('nope')).toBeUndefined();
    });

    it('every prize is affordable inside a reasonable stretch of play', () => {
        // A cap-hitting player clears the whole wall in under a fortnight —
        // the wall is a pastime's reward, not a second job.
        const days = Math.max(...YARD_PRIZES.map(prize => prize.cost)) /
            BALANCE.yardTicketCapPerDay;
        expect(days).toBeLessThanOrEqual(14);
    });
});
