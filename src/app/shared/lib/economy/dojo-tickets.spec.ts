import { localDayKey } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import {
    canSpendDojoTickets,
    dojoRecordForDay,
    earnDojoTickets,
    emptyDojoRecord,
    refundDojoTickets,
    spendDojoTickets,
    ticketsEarnableToday,
} from './dojo-tickets';
import type { PmdDojoRecord } from './dojo-tickets';

const MORNING = new Date(2026, 8, 9, 10, 0);
const EVENING = new Date(2026, 8, 9, 23, 30);
const NEXT_DAY = new Date(2026, 8, 10, 0, 30);

/** Win `count` bouts on one instant. */
function winStreak(record: PmdDojoRecord, count: number, now = MORNING): PmdDojoRecord {
    let current = record;
    for (let i = 0; i < count; i++) {
        current = earnDojoTickets(current, BALANCE.dojoTicketsPerWin, now).record;
    }
    return current;
}

describe('dojo tickets — one ledger, one cap, one meaning (audit F3)', () => {
    it('starts every profile unbelted and ticketless', () => {
        const fresh = emptyDojoRecord();
        expect(fresh.tickets).toBe(0);
        expect(fresh.ticketsToday).toBe(0);
        expect(fresh.ticketDay).toBe('');
        expect(fresh.belts).toEqual([]);
    });

    it('caps what a day can EARN, and says what it withheld', () => {
        const wins = Math.ceil(BALANCE.dojoTicketCapPerDay / BALANCE.dojoTicketsPerWin);
        const full = winStreak(emptyDojoRecord(), wins);
        expect(full.tickets).toBe(BALANCE.dojoTicketCapPerDay);
        expect(ticketsEarnableToday(full, MORNING)).toBe(0);

        const capped = earnDojoTickets(full, BALANCE.dojoTicketsPerWin, MORNING);
        expect(capped.granted).toBe(0);
        expect(capped.capped).toBe(BALANCE.dojoTicketsPerWin);
        expect(capped.record.tickets).toBe(BALANCE.dojoTicketCapPerDay);
    });

    it('the cap is six fights at dojoTicketsPerWin — the documented arithmetic', () => {
        expect(BALANCE.dojoTicketCapPerDay).toBe(BALANCE.dojoTicketsPerWin * 6);
    });

    it('rolls the allowance over at the LOCAL day boundary', () => {
        const wins = Math.ceil(BALANCE.dojoTicketCapPerDay / BALANCE.dojoTicketsPerWin);
        const full = winStreak(emptyDojoRecord(), wins);
        expect(ticketsEarnableToday(full, EVENING)).toBe(0);
        expect(ticketsEarnableToday(full, NEXT_DAY)).toBe(BALANCE.dojoTicketCapPerDay);
        expect(full.ticketDay).toBe(localDayKey(MORNING));
    });

    it('spending draws down the same balance the mazes filled', () => {
        // This is the whole of F3: there is no second counter for sparring to
        // spend against. What the mazes earn is what sparring spends.
        const earned = winStreak(emptyDojoRecord(), 2);
        expect(earned.tickets).toBe(BALANCE.dojoTicketsPerWin * 2);

        const spent = spendDojoTickets(earned);
        expect(spent.spent).toBe(true);
        expect(spent.record.tickets).toBe(BALANCE.dojoTicketsPerWin * 2 - 1);
        // …and spending never buys back earning room: the cap counts EARNING.
        expect(spent.record.ticketsToday).toBe(earned.ticketsToday);
        expect(ticketsEarnableToday(spent.record, MORNING)).toBe(
            BALANCE.dojoTicketCapPerDay - BALANCE.dojoTicketsPerWin * 2,
        );
    });

    it('refuses a spend it cannot pay for, and changes nothing', () => {
        const broke = emptyDojoRecord();
        expect(canSpendDojoTickets(broke)).toBe(false);
        const refused = spendDojoTickets(broke);
        expect(refused.spent).toBe(false);
        expect(refused.record).toBe(broke);

        const one = { ...emptyDojoRecord(), tickets: 1 };
        expect(canSpendDojoTickets(one, 2)).toBe(false);
        expect(spendDojoTickets(one, 2).record.tickets).toBe(1);
        expect(canSpendDojoTickets(one, 0)).toBe(false);
    });

    it('a day of alternating cannot out-earn the cap', () => {
        // The promise doc 25 §5 makes the player, checked end to end: earn to
        // the cap, spend every ticket sparring, and the mazes still pay
        // nothing more until tomorrow.
        const wins = Math.ceil(BALANCE.dojoTicketCapPerDay / BALANCE.dojoTicketsPerWin);
        let record = winStreak(emptyDojoRecord(), wins);
        while (canSpendDojoTickets(record)) record = spendDojoTickets(record).record;
        expect(record.tickets).toBe(0);
        expect(earnDojoTickets(record, BALANCE.dojoTicketsPerWin, MORNING).granted).toBe(0);
        expect(earnDojoTickets(record, BALANCE.dojoTicketsPerWin, NEXT_DAY).granted).toBe(
            BALANCE.dojoTicketsPerWin,
        );
    });

    it('is pure — earning never mutates the record it was handed', () => {
        const record = emptyDojoRecord();
        const snapshot = JSON.stringify(record);
        earnDojoTickets(record, BALANCE.dojoTicketsPerWin, MORNING);
        spendDojoTickets({ ...record, tickets: 5 });
        expect(JSON.stringify(record)).toBe(snapshot);
    });

    it('heals a future-dated stamp instead of paying a second allowance', () => {
        // What a save stamped on the UTC boundary looks like west of UTC: the
        // counter is full and dated TOMORROW. Reading that as "not today" is
        // the free reset the boundary change must not hand out.
        const stale: PmdDojoRecord = {
            ...emptyDojoRecord(),
            ticketDay: localDayKey(NEXT_DAY),
            ticketsToday: BALANCE.dojoTicketCapPerDay,
            tickets: BALANCE.dojoTicketCapPerDay,
        };
        expect(dojoRecordForDay(stale, MORNING).ticketDay).toBe(localDayKey(MORNING));
        expect(ticketsEarnableToday(stale, MORNING)).toBe(0);
        expect(earnDojoTickets(stale, BALANCE.dojoTicketsPerWin, MORNING).granted).toBe(0);

        // A genuinely older stamp still rolls over, as it always did.
        const yesterday = { ...stale, ticketDay: '2026-09-08' };
        expect(ticketsEarnableToday(yesterday, MORNING)).toBe(BALANCE.dojoTicketCapPerDay);
    });

    it('never loses a ticket a player already earned', () => {
        const stale: PmdDojoRecord = {
            ...emptyDojoRecord(),
            ticketDay: localDayKey(NEXT_DAY),
            ticketsToday: BALANCE.dojoTicketCapPerDay,
            tickets: BALANCE.dojoTicketCapPerDay,
        };
        // The heal moves the STAMP, never the balance.
        expect(dojoRecordForDay(stale, MORNING).tickets).toBe(BALANCE.dojoTicketCapPerDay);
        expect(canSpendDojoTickets(dojoRecordForDay(stale, MORNING))).toBe(true);
    });

    it('refunds an aborted spar to the balance without touching the earn cap', () => {
        const full = winStreak(emptyDojoRecord(), 1);
        const { record: spent } = spendDojoTickets(full);
        const refunded = refundDojoTickets(spent);
        expect(refunded.tickets).toBe(full.tickets);
        // A refund was never EARNED: today's earn counter does not move.
        expect(refunded.ticketsToday).toBe(full.ticketsToday);
        expect(refundDojoTickets(spent, 0)).toBe(spent);
    });
});
