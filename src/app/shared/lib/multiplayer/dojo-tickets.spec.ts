import { BALANCE } from '../../config/balance.config';
import {
    canSpendTicket,
    emptyLedger,
    ledgerForDay,
    spendTicket,
    ticketDayKey,
    ticketsRemaining,
    ticketsSpent,
} from './dojo-tickets';
import type { TicketActivity } from './dojo-tickets';

const DAY = '2026-09-10';

/** Spend `count` tickets, alternating activities, from a fresh day. */
function drain(count: number, activities: TicketActivity[] = ['spar', 'maze']) {
    let ledger = emptyLedger(DAY);
    for (let i = 0; i < count; i++) {
        ledger = spendTicket(ledger, activities[i % activities.length]);
    }
    return ledger;
}

describe('daily activity tickets (doc 25 §5) — one shared pool', () => {
    it('sparring and the solo mazes draw from the SAME cap', () => {
        const cap = BALANCE.dojoTicketCapPerDay;
        const half = Math.floor(cap / 2);
        let ledger = emptyLedger(DAY);
        for (let i = 0; i < half; i++) ledger = spendTicket(ledger, 'maze');
        // The mazes ate half the day; sparring sees a half-empty pool, not
        // a full one — the whole point of a shared ledger
        expect(ticketsRemaining(ledger)).toBe(cap - half);
        expect(ledger.spent.spar).toBeUndefined();
    });

    it('NEVER exceeds the day cap, however the spends are split', () => {
        const cap = BALANCE.dojoTicketCapPerDay;
        // Ask for far more than the cap, alternating activities
        const ledger = drain(cap * 3);
        expect(ticketsSpent(ledger)).toBe(cap);
        expect(ticketsRemaining(ledger)).toBe(0);
        expect(canSpendTicket(ledger)).toBe(false);
        // A refusal returns the ledger UNCHANGED — a caller that ignores
        // the verdict still cannot push the count past the cap
        expect(spendTicket(ledger, 'spar')).toBe(ledger);
    });

    it('a multi-ticket spend is all-or-nothing at the boundary', () => {
        const cap = BALANCE.dojoTicketCapPerDay;
        const ledger = drain(cap - 1);
        expect(canSpendTicket(ledger, 2)).toBe(false);
        expect(spendTicket(ledger, 'spar', 2)).toBe(ledger);
        expect(canSpendTicket(ledger, 1)).toBe(true);
        expect(ticketsSpent(spendTicket(ledger, 'spar', 1))).toBe(cap);
    });

    it('non-positive counts buy nothing', () => {
        const ledger = emptyLedger(DAY);
        expect(canSpendTicket(ledger, 0)).toBe(false);
        expect(canSpendTicket(ledger, -5)).toBe(false);
        expect(spendTicket(ledger, 'spar', -5)).toBe(ledger);
    });

    it('rolls over on the local calendar day, not on a server date', () => {
        const spent = drain(BALANCE.dojoTicketCapPerDay);
        const sameDay = new Date(2026, 8, 10, 23, 59);
        const nextDay = new Date(2026, 8, 11, 0, 1);
        expect(ticketDayKey(sameDay)).toBe(DAY);
        expect(ticketsRemaining(ledgerForDay(spent, sameDay))).toBe(0);
        expect(ticketsRemaining(ledgerForDay(spent, nextDay))).toBe(
            BALANCE.dojoTicketCapPerDay,
        );
    });

    it('day keys are zero-padded so string comparison matches the calendar', () => {
        expect(ticketDayKey(new Date(2026, 0, 5))).toBe('2026-01-05');
    });

    it('an unreadable ledger reads as a fresh day rather than a lockout', () => {
        const now = new Date(2026, 8, 10);
        for (const garbage of [undefined, null, 'nope', 42, {}, { day: 7 }]) {
            expect(ledgerForDay(garbage, now)).toEqual({ day: DAY, spent: {} });
        }
    });

    it('a tampered ledger cannot mint tickets by going negative', () => {
        const now = new Date(2026, 8, 10);
        const ledger = ledgerForDay({ day: DAY, spent: { spar: -999, maze: 3 } }, now);
        // The negative count is dropped, not trusted — it would otherwise
        // read as "-996 spent", i.e. a thousand free tickets
        expect(ledger.spent.spar).toBeUndefined();
        expect(ticketsSpent(ledger)).toBe(3);
        expect(ticketsRemaining(ledger)).toBe(BALANCE.dojoTicketCapPerDay - 3);
    });

    it('an over-cap stored count clamps remaining to zero, never negative', () => {
        const now = new Date(2026, 8, 10);
        const ledger = ledgerForDay(
            { day: DAY, spent: { spar: BALANCE.dojoTicketCapPerDay + 50 } },
            now,
        );
        expect(ticketsRemaining(ledger)).toBe(0);
        expect(canSpendTicket(ledger)).toBe(false);
    });
});
