import type { DailyBoardRecord } from './daily-board';
import type { ReceivedGoodsRecord } from './received-goods';
import type { PmdSeededRecord } from './seeded-records';

/**
 * The save's memory of the daily one-shots (doc 21 §4, doc 34 §Daily Dig):
 * the Daily Dig, the once-a-day ten-second whack-a-mole at Meowth's casino,
 * and beside it the seeded runs' record (`seeded`, doc 87 §4.4), whose rules
 * are `seeded-records.ts`'s.
 *
 * Pure, like `dojo-tickets.ts` and `fishing-records.ts`: every function here
 * takes the record and the day it is being read against and hands back a new
 * record. `TownRecordsService` is the only thing that reads or writes the
 * document, and it does so inside `SaveService.mutateTownRecords`.
 *
 * **The day key here is the game day** (`ServerClock.gameDay()`, through
 * `DailyCycleService`). Read the rule in `@singularity/pmd-contracts`'s
 * `game-day.ts` before changing that: every other daily surface in the game
 * (the mission board, the hub visitor, the day's advertised pot) and every
 * pacing cap (the dojo's, the yard's, the pond's, the café's budget) rolls at
 * 02:00 America/New_York, one boundary for all of them (#1453), and a record
 * stamped on a different boundary would report "played" and "available" on
 * different days than the thing it is pacing.
 *
 * ## What changed when the coin flip became the Dig, 2026-09-20
 *
 * The daily used to be a coin flip whose OUTCOME the server owned
 * (`POST /pmd/daily/claim`), and this record was a mirror of that claim row.
 * A skill minigame cannot be resolved that way — the server cannot see which
 * moles you hit — so the Dig is scored on this side and this record is the
 * authority rather than a mirror. Two consequences worth stating plainly:
 *
 * - the once-a-day bound is now enforced HERE, by `recordDailyDig` refusing
 *   to write a second row for a day that already has one;
 * - and it is therefore a client-authoritative daily: the day key still
 *   comes from the server's clock when the server answers, but nothing
 *   outside this save remembers that today's round was played.
 *
 * The coin-flip fields (`coinFlipDay`, `coinFlipWon`, `coinFlipItemId`,
 * `coinFlipMoney`, `coinFlipAt`, `coinFlipPaid`) are GONE rather than
 * deprecated, and nothing reads them: a save written before this change
 * simply has no Dig row, so its owner's first visit finds today's round
 * unplayed. That is the whole cost of the reset, and it is a day.
 */

/** Which score band a round landed in. Mirrors `DailyDigTier['tier']`. */
export type DailyDigTierId = 'gold' | 'silver' | 'bronze' | 'none';

/** What a recorded Daily Dig round scored and paid. */
export interface PmdDailyRecord {
    /** Game day of the last recorded round; absent = never played. */
    digDay?: string;
    /** Points scored that round. */
    digScore?: number;
    /** The band that score reached. */
    digTier?: DailyDigTierId;
    /** Prize item the band included, or null when it did not. */
    digItemId?: string | null;
    /** Prize Poké the band paid; 0 when it paid none. */
    digMoney?: number;
    /** When the round finished, for the Team Log and for debugging. */
    digAt?: string;
    /**
     * True once the prize actually reached the bag and the wallet. The
     * pay-once bound: a second dialog (another tab, a reopen mid-credit)
     * finds the row already paid and credits nothing.
     */
    digPaid?: boolean;
    /**
     * The seeded runs' record (doc 87 §4.4, SR-3): the Daily Descent's one
     * attempt a day and the Weekly Trial's best, beside the Dig's row.
     * Opaque here and read through `seededRecordOf` (`seeded-records.ts`).
     */
    seeded?: PmdSeededRecord;
    /**
     * What came from other players (doc 100 §4.8): the day's count and the
     * list. Read through `receivedGoodsOf` (`received-goods.ts`).
     */
    received?: ReceivedGoodsRecord;
    /** The daily jobs on this team's board today (doc 05 §2). Read through `postedJobIds` (`daily-board.ts`). */
    board?: DailyBoardRecord;
}

/** A fresh record — every field absent, which reads as "never played". */
export function emptyDailyRecord(): PmdDailyRecord {
    return {};
}

/** The round a player just finished, in the shape the record stores. */
export interface DailyDigOutcome {
    dayKey: string;
    score: number;
    tier: DailyDigTierId;
    itemId: string | null;
    money: number;
    at: string;
}

/**
 * Has today's round already been played?
 *
 * Deliberately an exact day-key match rather than `>=`: a record stamped
 * with a day the world has since moved past is yesterday's round, and a
 * record stamped AHEAD of the day being asked about (only reachable by
 * restoring a save made on a later game day) still names a different day than
 * today's, so it neither blocks nor permits by accident.
 */
export function digPlayed(record: PmdDailyRecord, dayKey: string): boolean {
    return !!dayKey && record.digDay === dayKey;
}

/** What the recorded round for a day scored and paid, or null for no row. */
export function digResult(
    record: PmdDailyRecord,
    dayKey: string,
): { score: number; tier: DailyDigTierId; itemId: string | null; money: number } | null {
    if (!digPlayed(record, dayKey)) return null;
    return {
        score: record.digScore ?? 0,
        tier: record.digTier ?? 'none',
        itemId: record.digItemId ?? null,
        money: record.digMoney ?? 0,
    };
}

/**
 * Fold a finished round into the record and say whether THIS caller owes the
 * player the prize.
 *
 * Two bounds in one function, because they are the same fact:
 *
 * - **play once.** A day that already has a row is not overwritten. The
 *   record comes back unchanged and `pay` is false, so a second dialog — or
 *   a second round somebody found a way to start — cannot replace a score or
 *   buy a second payout.
 * - **pay once.** `pay` is true exactly when a row is written AND the band
 *   actually pays something, and `digPaid` records that on the same write.
 *
 * Recording happens BEFORE the credit, on purpose: the failure mode of that
 * order is a prize lost to a crash mid-claim, and the failure mode of the
 * other order is a prize paid twice. In a client-authoritative economy the
 * second is the one that matters.
 */
export function recordDailyDig(
    record: PmdDailyRecord,
    outcome: DailyDigOutcome,
): { record: PmdDailyRecord; pay: boolean } {
    if (digPlayed(record, outcome.dayKey)) return { record, pay: false };
    const pay = outcome.money > 0 || !!outcome.itemId;
    return {
        record: {
            ...record,
            digDay: outcome.dayKey,
            digScore: outcome.score,
            digTier: outcome.tier,
            digItemId: outcome.itemId,
            digMoney: outcome.money,
            digAt: outcome.at,
            digPaid: pay,
        },
        pay,
    };
}
