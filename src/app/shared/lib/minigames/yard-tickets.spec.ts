import { BALANCE } from '../../config/balance.config';
import { YARD_PRIZES, getYardPrize } from '../../config/yard-prizes';
import { localDayKey } from '@singularity/pmd-contracts';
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

    it('stamps the LOCAL calendar day, not the UTC one', () => {
        // The yard used to stamp `toISOString()`, which is UTC: at UTC-7 an
        // 18:00-Monday table was recorded as Tuesday and bought a second
        // full allowance seven hours early, every day. `localDayKey` reads
        // the device's own calendar, so the stamp is whatever the player's
        // wall clock says the date is.
        const evening = new Date(2026, 8, 9, 23, 30);
        expect(localDayKey(evening)).toBe('2026-09-09');
        expect(localDayKey(new Date(2026, 0, 5))).toBe('2026-01-05');
        expect(localDayKey()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('heals a UTC stamp from the future rather than paying a second allowance', () => {
        // What a save written by the old build looks like west of UTC: the
        // counter is full and stamped with TOMORROW's date. Reading that as
        // "not today" is exactly the free reset this must not hand out.
        const now = new Date(2026, 8, 9, 18, 0);
        const stale: YardRecords = {
            ...emptyYardRecords(),
            day: '2026-09-10',
            earnedToday: BALANCE.yardTicketCapPerDay,
            tickets: BALANCE.yardTicketCapPerDay,
        };
        const healed = yardRecordsForDay(stale, now);
        expect(healed.day).toBe('2026-09-09');
        expect(ticketsRemainingToday(healed, localDayKey(now))).toBe(0);

        // …and the genuinely old stamp still rolls over.
        const yesterday = yardRecordsForDay({ ...stale, day: '2026-09-08' }, now);
        expect(ticketsRemainingToday(yesterday, localDayKey(now))).toBe(
            BALANCE.yardTicketCapPerDay,
        );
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
