import { localDayKey } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import {
    canSpendDojoTickets,
    dojoRecordForDay,
    dojoTicketsFor,
    earnDojoTickets,
    emptyDojoRecord,
    refundDojoTickets,
    sparOutcome,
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

describe('what a bout pays (owner decision 2026-09-28, doc 25 §5.3)', () => {
    it('a win pays 2, a loss and a draw pay 1', () => {
        expect(BALANCE.dojoTicketsPerWin).toBe(2);
        expect(BALANCE.dojoTicketsPerLoss).toBe(1);
        expect(dojoTicketsFor('win')).toBe(BALANCE.dojoTicketsPerWin);
        expect(dojoTicketsFor('loss')).toBe(BALANCE.dojoTicketsPerLoss);
        expect(dojoTicketsFor('draw')).toBe(BALANCE.dojoTicketsPerLoss);
    });

    it('keeps the challenge in winning: a loss always pays less than a win', () => {
        expect(BALANCE.dojoTicketsPerLoss).toBeGreaterThan(0);
        expect(BALANCE.dojoTicketsPerLoss).toBeLessThan(BALANCE.dojoTicketsPerWin);
    });

    it('reads a spar result from one fighter’s side', () => {
        expect(sparOutcome('a', 'a')).toBe('win');
        expect(sparOutcome('b', 'a')).toBe('loss');
        expect(sparOutcome(null, 'a')).toBe('draw');
        expect(sparOutcome(null, 'b')).toBe('draw');
    });

    it('pays losses and draws into the SAME daily cap as wins', () => {
        let record = emptyDojoRecord();
        const losses = BALANCE.dojoTicketCapPerDay / BALANCE.dojoTicketsPerLoss;
        for (let i = 0; i < losses; i++) {
            const award = earnDojoTickets(record, dojoTicketsFor(i % 2 ? 'loss' : 'draw'), MORNING);
            expect(award.granted).toBe(BALANCE.dojoTicketsPerLoss);
            record = award.record;
        }
        expect(record.tickets).toBe(BALANCE.dojoTicketCapPerDay);
        expect(ticketsEarnableToday(record, MORNING)).toBe(0);

        const capped = earnDojoTickets(record, dojoTicketsFor('loss'), MORNING);
        expect(capped.granted).toBe(0);
        expect(capped.capped).toBe(BALANCE.dojoTicketsPerLoss);
        // …and a win is no way round it
        expect(earnDojoTickets(record, dojoTicketsFor('win'), EVENING).granted).toBe(0);
    });

    it('a mixed day stops exactly at the cap, however it got there', () => {
        // 5 wins (10) + 1 loss (11) + a win that only 1 of fits
        let record = winStreak(emptyDojoRecord(), 5);
        record = earnDojoTickets(record, dojoTicketsFor('loss'), MORNING).record;
        const last = earnDojoTickets(record, dojoTicketsFor('win'), MORNING);
        expect(last.granted).toBe(BALANCE.dojoTicketCapPerDay - 11);
        expect(last.capped).toBe(BALANCE.dojoTicketsPerWin - (BALANCE.dojoTicketCapPerDay - 11));
        expect(last.record.tickets).toBe(BALANCE.dojoTicketCapPerDay);
    });
});
