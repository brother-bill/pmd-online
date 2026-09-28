import { healDayKey, localDayKey } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';

/**
 * The Marowak Dojo's tickets (design doc 25 §5) — ONE ledger, one cap, one
 * meaning, and the only place the arithmetic is written.
 *
 * `BALANCE.dojoTicketCapPerDay` is an **earn** ceiling and nothing else: at
 * most that many tickets can be earned in a local day, which is six bouts at
 * `dojoTicketsPerWin` (a lost or drawn bout pays `dojoTicketsPerLoss` into
 * the same cap — `dojoTicketsFor`). Everything that costs a ticket —
 * sparring today, prizes when the wall lands — spends the balance those
 * bouts produced, so
 * "spending on one side is spending" is finally true: a player cannot farm
 * past the cap by alternating activities, because there is only one pot.
 *
 * Before this module the cap meant two different things on two counters that
 * never saw each other (an earn cap on the dojo record, a spend cap on a
 * separate profile ledger whose `'maze'` arm nothing ever called), so two
 * screens both said "12" while reading unrelated numbers.
 *
 * Pure and local. Nothing here reads the network — the cap has to hold with
 * the server down (doc 21 §6 OFF-1), and the day key is the player's own
 * local calendar day, never a server date. That is deliberately forgeable by
 * anyone willing to change their clock and it does not matter: tickets bound
 * churn, and sparring results are cosmetic records either way (doc 19 §5.1).
 * This is a pacing knob, not an anti-cheat boundary.
 *
 * This file lives under `lib/economy/` rather than `lib/multiplayer/`: the
 * SOLO dojo is what mints these, and sparring is one of the things they buy.
 */

/** How a bout ended for ONE fighter — what decides its ticket pay. */
export type DojoOutcome = 'win' | 'loss' | 'draw';

/**
 * Tickets a bout pays before the daily cap: a win `dojoTicketsPerWin`, a
 * loss or a draw `dojoTicketsPerLoss` (owner's call, 2026-09-28). The one
 * place the outcome → amount rule is written; the mazes and sparring both
 * read it.
 */
export function dojoTicketsFor(outcome: DojoOutcome): number {
    return outcome === 'win' ? BALANCE.dojoTicketsPerWin : BALANCE.dojoTicketsPerLoss;
}

/**
 * A spar result, read from one fighter's side: `winnerTeam: null` is a
 * draw for everybody, otherwise it is a win for the winning team and a
 * loss for every other one.
 */
export function sparOutcome(winnerTeam: string | null, myTeam: string): DojoOutcome {
    if (winnerTeam === null) return 'draw';
    return winnerTeam === myTeam ? 'win' : 'loss';
}

/** The Marowak Dojo's records (dojo-config): belts, clears, tickets. */
export interface PmdDojoRecord {
    /** Belts earned, by belt id. Order is DOJO_BELTS, not insertion order. */
    belts: string[];
    /** Bout id → times won. */
    clears: Record<string, number>;
    /** Bout id → ISO timestamp of the first win. */
    firstClearedAt: Record<string, string>;
    /** Unspent tickets — the balance every ticket cost is paid from. */
    tickets: number;
    /**
     * LOCAL calendar day key (YYYY-MM-DD) the earn counter belongs to. Local,
     * never UTC: this is a pacing cap, and `day-key.ts` in pmd-contracts
     * states why those are the player's own calendar day.
     */
    ticketDay: string;
    /** Tickets EARNED on `ticketDay` — capped by BALANCE.dojoTicketCapPerDay. */
    ticketsToday: number;
    /** Marowak has fought his bout and stayed in town (doc 20 §8). */
    marowakResident: boolean;
}

/** A fresh (never-visited) dojo record. */
export function emptyDojoRecord(): PmdDojoRecord {
    return {
        belts: [],
        clears: {},
        firstClearedAt: {},
        tickets: 0,
        ticketDay: '',
        ticketsToday: 0,
        marowakResident: false,
    };
}

/**
 * The record as of `now`, with a stored stamp healed onto the local-day
 * boundary (see `healDayKey`). Callers read through this so a save written
 * by an older build is never read as a day it does not belong to.
 */
export function dojoRecordForDay(
    record: PmdDojoRecord,
    now: Date = new Date(),
): PmdDojoRecord {
    const healed = healDayKey(record.ticketDay, now) ?? '';
    return healed === record.ticketDay ? record : { ...record, ticketDay: healed };
}

/** Tickets still EARNABLE today. A different stamp means a fresh allowance. */
export function ticketsEarnableToday(record: PmdDojoRecord, now: Date = new Date()): number {
    const healed = dojoRecordForDay(record, now);
    const earned = healed.ticketDay === localDayKey(now) ? healed.ticketsToday : 0;
    return Math.max(0, BALANCE.dojoTicketCapPerDay - earned);
}

export interface DojoTicketAward {
    record: PmdDojoRecord;
    /** Tickets actually granted after the daily earn cap. May be 0. */
    granted: number;
    /** Tickets the cap withheld — shown to the player, never silently dropped. */
    capped: number;
}

/**
 * Earn against the daily cap, rolling the counter over when the day key
 * moved. Rollover is handled here rather than by a scheduled reset, because
 * a client-authoritative save has no scheduler it can trust — the counter is
 * simply stamped with the day it belongs to, and a different stamp means a
 * fresh allowance.
 */
export function earnDojoTickets(
    record: PmdDojoRecord,
    amount: number,
    now: Date = new Date(),
): DojoTicketAward {
    const today = localDayKey(now);
    const healed = dojoRecordForDay(record, now);
    const earnedToday = healed.ticketDay === today ? healed.ticketsToday : 0;
    const room = Math.max(0, BALANCE.dojoTicketCapPerDay - earnedToday);
    const granted = Math.max(0, Math.min(amount, room));
    return {
        record: {
            ...healed,
            tickets: healed.tickets + granted,
            ticketDay: today,
            ticketsToday: earnedToday + granted,
        },
        granted,
        capped: Math.max(0, amount - granted),
    };
}

/**
 * Spend from the balance. Returns the record unchanged with `spent: false`
 * when it cannot be paid — the caller checks `canSpendDojoTickets` to explain
 * why, and the clamp here is what makes the refusal true even if it forgets.
 *
 * Note what this does NOT touch: `ticketsToday`. The cap counts what was
 * EARNED today, so spending never buys back earning room.
 */
export function spendDojoTickets(
    record: PmdDojoRecord,
    count = 1,
): { record: PmdDojoRecord; spent: boolean } {
    if (!canSpendDojoTickets(record, count)) return { record, spent: false };
    return { record: { ...record, tickets: record.tickets - count }, spent: true };
}

/**
 * Put back a spend that bought nothing — an aborted spar (doc 39 §2.11: a
 * `dojoStart` no seat ever acknowledged). The balance only: like a spend it
 * leaves `ticketsToday` alone, because a refund was never EARNED and must
 * not eat into today's earn cap, and it is not clamped by that cap either.
 */
export function refundDojoTickets(record: PmdDojoRecord, count = 1): PmdDojoRecord {
    if (!(count > 0)) return record;
    return { ...record, tickets: record.tickets + count };
}

export function canSpendDojoTickets(record: PmdDojoRecord, count = 1): boolean {
    return count > 0 && record.tickets >= count;
}
