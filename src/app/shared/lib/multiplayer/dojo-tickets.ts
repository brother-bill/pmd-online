import { BALANCE } from '../../config/balance.config';

/**
 * Daily activity tickets (design doc 25 §5), SHARED between sparring and the
 * solo mazes. One ledger, one cap: spending on one side is spending, full
 * stop, so neither activity can be farmed past `dojoTicketCapPerDay` by
 * alternating with the other.
 *
 * Pure and local. Nothing here reads the network — the cap has to hold with
 * the server down (doc 21 §6 OFF-1), and the day key is the player's own
 * local calendar day, not a server date. That is deliberately forgeable by
 * anyone willing to change their clock, and it does not matter: tickets
 * bound churn, and sparring results are cosmetic records either way
 * (doc 19 §5.1). This is a pacing knob, not an anti-cheat boundary.
 */

/** What a ticket was spent on. Both draw from the same daily pool. */
export type TicketActivity = 'spar' | 'maze';

export interface TicketLedger {
    /** Local calendar day the counts belong to, 'YYYY-MM-DD'. */
    day: string;
    /** Tickets spent today, by activity — the cap applies to the SUM. */
    spent: Partial<Record<TicketActivity, number>>;
}

/** Local calendar day key. Local, never UTC: "today" is the player's today. */
export function ticketDayKey(now: Date): string {
    const year = now.getFullYear();
    const month = `${now.getMonth() + 1}`.padStart(2, '0');
    const day = `${now.getDate()}`.padStart(2, '0');
    return `${year}-${month}-${day}`;
}

export function emptyLedger(day: string): TicketLedger {
    return { day, spent: {} };
}

/**
 * Read a stored ledger for `now`, rolling it over when the day changed.
 * A missing/instorable/garbled ledger reads as a fresh day rather than
 * throwing — a save that cannot be parsed must not lock a player out of an
 * activity, and the worst case is one extra day's worth of tickets.
 */
export function ledgerForDay(stored: unknown, now: Date): TicketLedger {
    const day = ticketDayKey(now);
    if (!stored || typeof stored !== 'object') return emptyLedger(day);
    const record = stored as Partial<TicketLedger>;
    if (typeof record.day !== 'string' || record.day !== day) return emptyLedger(day);
    const spent: Partial<Record<TicketActivity, number>> = {};
    for (const activity of ['spar', 'maze'] as const) {
        const value = (record.spent as Record<string, unknown> | undefined)?.[activity];
        if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
            spent[activity] = Math.floor(value);
        }
    }
    return { day, spent };
}

/** Total tickets spent today across every activity. */
export function ticketsSpent(ledger: TicketLedger): number {
    return (['spar', 'maze'] as const).reduce(
        (total, activity) => total + Math.max(0, ledger.spent[activity] ?? 0),
        0,
    );
}

/** Tickets left today. Never negative, even if a stored count overshot. */
export function ticketsRemaining(ledger: TicketLedger): number {
    return Math.max(0, BALANCE.dojoTicketCapPerDay - ticketsSpent(ledger));
}

export function canSpendTicket(ledger: TicketLedger, count = 1): boolean {
    return count > 0 && ticketsRemaining(ledger) >= count;
}

/**
 * Spend against the shared pool. Returns the ledger unchanged when the cap
 * would be exceeded — the caller checks `canSpendTicket` to explain why, and
 * the clamp here is what makes the cap true even if it forgets to.
 */
export function spendTicket(
    ledger: TicketLedger,
    activity: TicketActivity,
    count = 1,
): TicketLedger {
    if (!canSpendTicket(ledger, count)) return ledger;
    return {
        day: ledger.day,
        spent: { ...ledger.spent, [activity]: (ledger.spent[activity] ?? 0) + count },
    };
}
