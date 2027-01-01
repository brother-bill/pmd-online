import { gameDayKey, healGameDayStamp } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';

/**
 * Play-ticket accounting for the Play Yard (design doc 19 §5.1 / doc 26 §5).
 *
 * Pure and total: no I/O, no clock of its own — the caller passes the
 * instant (`ServerClock.now()`) or the day key it resolved from one, so an
 * offline player still earns tickets and nothing here can throw or block.
 * That key is the GAME day (`gameDayKey`, 02:00 America/New_York — owner
 * decision #1453): the cap rolls at the same instant as the daily content,
 * for every player, whatever their device's zone.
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
     * Game day key `earnedToday` belongs to; a different key resets the
     * counter. Older saves hold a device-local key, healed on read
     * (`yardRecordsForDay`).
     */
    day: string;
    /** Tickets earned under the current day key (cap check). */
    earnedToday: number;
    /** Per-game tallies, keyed by `MinigameDef.id`. */
    games: Record<string, YardGameRecord>;
    /** Prize ids already taken off the wall. */
    prizes: string[];
    /** The conversions of old furniture whose tickets came back (`FurnitureConversionService`). */
    refunds?: string[];
}

export type YardResult = 'win' | 'draw' | 'loss';

export function emptyYardRecords(): YardRecords {
    return { tickets: 0, day: '', earnedToday: 0, games: {}, prizes: [] };
}

/**
 * The records as of `now`, with a stored stamp healed onto the game day
 * (`healGameDayStamp`): a stamp ahead of today — a device-local key written
 * east of New York — is clamped to today, so its tickets keep counting
 * against today's cap. Hands back the SAME object when nothing moved; a new
 * one is a heal for the caller to persist (see `dojoRecordForDay`).
 */
export function yardRecordsForDay(records: YardRecords, now: Date): YardRecords {
    const healed = healGameDayStamp(records.day, gameDayKey(now)) ?? '';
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

/**
 * The grant id a furniture prize is delivered under. Deterministic, so the
 * delivery is once-only however many times the wall re-runs it
 * (`ItemGrantService` refuses a settled id).
 */
export function yardPrizeGrantId(prizeId: string): string {
    return `yard:prize:${prizeId}`;
}
