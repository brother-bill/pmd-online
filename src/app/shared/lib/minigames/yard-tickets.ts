import { healDayKey } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';

/**
 * Play-ticket accounting for the Play Yard (design doc 19 §5.1 / doc 26 §5).
 *
 * Pure and total: no I/O, no clock of its own — the caller passes the day key
 * it resolved, so an offline player earns tickets on their own clock and
 * nothing here can throw or block. That key is the player's LOCAL calendar
 * day (`localDayKey`, pmd-contracts): the yard's cap paces one player, and
 * `day-key.ts` states why every pacing cap uses the local boundary while
 * shared content uses UTC. It used to be `toISOString()`, which is UTC —
 * named local, documented local, UTC in fact — so a player west of UTC got a
 * second full allowance hours early, every day.
 *
 * The rule this module exists to make unbreakable: **NPC and peer wins pay
 * exactly the same.** There is no opponent parameter to differ on. The yard
 * is a place to play with people, and the moment beating a person paid
 * better than beating Munchlax, the yard would have quietly become a
 * grinding spot with a person as the resource.
 *
 * There is **no ranked mode, ever** (doc 19 §5.1). The records below count
 * what you *claimed* — games played, games won, prizes taken off the wall —
 * and there is deliberately nowhere to put a rating.
 */

export interface YardGameRecord {
    played: number;
    /** Games claimed. Not a rating, not a ladder position — a count. */
    claimed: number;
    drawn: number;
}

export interface YardRecords {
    /** Unspent play tickets. */
    tickets: number;
    /**
     * LOCAL day key `earnedToday` belongs to; a different key resets the
     * counter. Local, never UTC — this is a pacing cap (see day-key.ts).
     */
    day: string;
    /** Tickets earned under the current day key (cap check). */
    earnedToday: number;
    /** Per-game tallies, keyed by `MinigameDef.id`. */
    games: Record<string, YardGameRecord>;
    /** Prize ids already taken off the wall. */
    prizes: string[];
}

export type YardResult = 'win' | 'draw' | 'loss';

export function emptyYardRecords(): YardRecords {
    return { tickets: 0, day: '', earnedToday: 0, games: {}, prizes: [] };
}

/**
 * The records as of `now`, with a stored stamp healed onto the local-day
 * boundary (`healDayKey`). Read through this and a save written by a build
 * that stamped UTC is never mistaken for a day it does not belong to.
 */
export function yardRecordsForDay(records: YardRecords, now: Date = new Date()): YardRecords {
    const healed = healDayKey(records.day, now) ?? '';
    return healed === records.day ? records : { ...records, day: healed };
}

/** Tickets left before today's cap, given a (possibly stale) record. */
export function ticketsRemainingToday(records: YardRecords, dayKey: string): number {
    const earned = records.day === dayKey ? records.earnedToday : 0;
    return Math.max(0, BALANCE.yardTicketCapPerDay - earned);
}

export interface YardAward {
    records: YardRecords;
    /** Tickets actually granted after the daily cap. May be 0. */
    granted: number;
    /** True when the cap is what stopped a larger payout. */
    capped: boolean;
}

/**
 * Record one finished table and pay for it.
 *
 * Note the missing argument: nothing about *who* the opponent was. Rolling
 * the day over is handled here rather than by a scheduled reset, because a
 * client-authoritative save has no scheduler it can trust — the counter is
 * simply stamped with the day it belongs to, and a different stamp means a
 * fresh allowance.
 */
export function recordYardResult(
    records: YardRecords,
    gameId: string,
    result: YardResult,
    dayKey: string,
): YardAward {
    const prior = records.games[gameId] ?? { played: 0, claimed: 0, drawn: 0 };
    const games: Record<string, YardGameRecord> = {
        ...records.games,
        [gameId]: {
            played: prior.played + 1,
            claimed: prior.claimed + (result === 'win' ? 1 : 0),
            drawn: prior.drawn + (result === 'draw' ? 1 : 0),
        },
    };

    const rolledOver = records.day !== dayKey;
    const earnedToday = rolledOver ? 0 : records.earnedToday;
    const earned =
        result === 'win'
            ? BALANCE.yardTicketsPerWin
            : result === 'draw'
              ? BALANCE.yardTicketsPerDraw
              : 0;
    const room = Math.max(0, BALANCE.yardTicketCapPerDay - earnedToday);
    const granted = Math.min(earned, room);

    return {
        records: {
            ...records,
            games,
            day: dayKey,
            earnedToday: earnedToday + granted,
            tickets: records.tickets + granted,
        },
        granted,
        capped: granted < earned,
    };
}

/** Spend tickets on a prize. Returns null when the player can't afford it. */
export function claimYardPrize(
    records: YardRecords,
    prizeId: string,
    cost: number,
): YardRecords | null {
    if (records.prizes.includes(prizeId) || records.tickets < cost) return null;
    return {
        ...records,
        tickets: records.tickets - cost,
        prizes: [...records.prizes, prizeId],
    };
}
