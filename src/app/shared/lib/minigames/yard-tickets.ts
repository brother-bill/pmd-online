import { BALANCE } from '../../config/balance.config';

/**
 * Play-ticket accounting for the Play Yard (design doc 19 §5.1 / doc 26 §5).
 *
 * Pure and total: one function, no I/O, no clock of its own — the caller
 * passes the day key it resolved (server-preferred, local fallback, exactly
 * as `RaidScheduleService` does), so an offline player earns tickets on
 * their own clock and nothing here can throw or block.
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
    /** Day key `earnedToday` belongs to; a different key resets the counter. */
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

/** Local day key. The caller may pass a server-preferred one instead. */
export function localDayKey(now: Date = new Date()): string {
    return now.toISOString().slice(0, 10);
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
