import { gameDayKey, healGameDayStamp } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';

/**
 * The Marowak Dojo's tickets (design doc 25 §5) — ONE ledger, one cap, one
 * meaning, and the only place the arithmetic is written.
 *
 * `BALANCE.dojoTicketCapPerDay` is an **earn** ceiling and nothing else: at
 * most that many tickets can be earned in a game day, which is six bouts at
 * `dojoTicketsPerWin` (a lost or drawn bout pays `dojoTicketsPerLoss` into
 * the same cap — `dojoTicketsFor`). Everything that costs a ticket —
 * sparring and the dojo's prizes — spends the balance those bouts produced, so
 * "spending on one side is spending" is finally true: a player cannot farm
 * past the cap by alternating activities, because there is only one pot.
 *
 * Before this module the cap meant two different things on two counters that
 * never saw each other (an earn cap on the dojo record, a spend cap on a
 * separate profile ledger whose `'maze'` arm nothing ever called), so two
 * screens both said "12" while reading unrelated numbers.
 *
 * Pure and offline. Nothing here reads the network — the cap has to hold
 * with the server down (doc 21 §6 OFF-1) — so the instant arrives as an
 * argument: `ServerClock.now()`, which is the device's own clock until the
 * first sync. The day key is the GAME day of that instant (`gameDayKey`,
 * 02:00 America/New_York, owner decision #1453), the same boundary the daily
 * content rolls on. An offline clock is still forgeable by anyone willing to
 * change it, and that does not matter: tickets bound churn, and sparring
 * results are cosmetic records either way (doc 19 §5.1). This is a pacing
 * knob, not an anti-cheat boundary.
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

/**
 * Spar games played, counted from this player's side (doc 25 §4.6): local,
 * cosmetic and *claimed*. A forfeit is none of the three, and a spectator
 * played nothing.
 */
export interface DojoSparTally {
    wins: number;
    losses: number;
    draws: number;
}

/** The Marowak Dojo's records (dojo-config): belts, clears, tickets, spars. */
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
     * Game day key (YYYY-MM-DD, `gameDayKey`) the earn counter belongs to.
     * Saves written before #1453 hold a device-local key here; reading
     * through `dojoRecordForDay` heals one of those.
     */
    ticketDay: string;
    /** Tickets EARNED on `ticketDay` — capped by BALANCE.dojoTicketCapPerDay. */
    ticketsToday: number;
    /** Marowak has fought his bout and stayed in town (doc 20 §8). */
    marowakResident: boolean;
    /**
     * The spar record. Optional because every save from before it lacks
     * one; read it through `sparTally`, which counts a missing or
     * malformed count as 0.
     */
    spar?: DojoSparTally;
    /**
     * Prizes paid for (`DOJO_PRIZES` ids), in the order they were bought.
     * Optional because every save from before the prizes lacks it; read it
     * through `dojoPrizesOwned`.
     */
    prizes?: string[];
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
        spar: { wins: 0, losses: 0, draws: 0 },
    };
}

/** One count off a stored tally: a whole number of games, or 0. */
function sparCount(value: unknown): number {
    return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0;
}

/**
 * The spar record as it reads, whatever the save holds: an old save's
 * missing tally, or a count that is not a whole number, is 0. So is a
 * record not loaded yet (null).
 */
export function sparTally(record: PmdDojoRecord | null | undefined): DojoSparTally {
    const spar: Partial<Record<keyof DojoSparTally, unknown>> = record?.spar ?? {};
    return { wins: sparCount(spar.wins), losses: sparCount(spar.losses), draws: sparCount(spar.draws) };
}

/** The record with one more spar game of `outcome` on it. */
export function recordSparGame(record: PmdDojoRecord, outcome: DojoOutcome): PmdDojoRecord {
    const tally = sparTally(record);
    const key = outcome === 'win' ? 'wins' : outcome === 'loss' ? 'losses' : 'draws';
    return { ...record, spar: { ...tally, [key]: tally[key] + 1 } };
}

/**
 * The record as of `now`, with a stored stamp healed onto the game day
 * (`healGameDayStamp`): a stamp ahead of today's game day — a device-local
 * key written east of New York, or a clock since wound back — is clamped to
 * today, so the tickets it counts stay counted and no second allowance opens.
 * Hands back the SAME object when nothing moved; a different object is a
 * heal the caller persists, or the clamped stamp reads as "today" again on
 * the next game day and counts those tickets twice.
 */
export function dojoRecordForDay(record: PmdDojoRecord, now: Date): PmdDojoRecord {
    const healed = healGameDayStamp(record.ticketDay, gameDayKey(now)) ?? '';
    return healed === record.ticketDay ? record : { ...record, ticketDay: healed };
}

/** Tickets still EARNABLE today. A different stamp means a fresh allowance. */
export function ticketsEarnableToday(record: PmdDojoRecord, now: Date): number {
    const healed = dojoRecordForDay(record, now);
    const earned = healed.ticketDay === gameDayKey(now) ? healed.ticketsToday : 0;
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
    now: Date,
): DojoTicketAward {
    const today = gameDayKey(now);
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

/** The prizes this record paid for. A missing list, or one that is no list, is empty. */
export function dojoPrizesOwned(record: PmdDojoRecord | null | undefined): readonly string[] {
    const prizes: unknown = record?.prizes;
    return Array.isArray(prizes) ? prizes.filter((id): id is string => typeof id === 'string') : [];
}

/**
 * Spend tickets on a prize. Null when it is owned already or the balance is
 * short, so a refusal can charge nothing. A spend like any other:
 * `ticketsToday` stays as it is.
 */
export function claimDojoPrize(record: PmdDojoRecord, prizeId: string, cost: number): PmdDojoRecord | null {
    const owned = dojoPrizesOwned(record);
    if (owned.includes(prizeId)) return null;
    const { record: paid, spent } = spendDojoTickets(record, cost);
    return spent ? { ...paid, prizes: [...owned, prizeId] } : null;
}
