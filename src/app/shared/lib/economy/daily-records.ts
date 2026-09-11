/**
 * The save's memory of the daily one-shots (doc 21 §4) — today only the
 * coin flip, which is the one daily interaction whose outcome the SERVER
 * owns.
 *
 * Pure, like `dojo-tickets.ts` and `fishing-records.ts`: every function here
 * takes the record and the day it is being read against and hands back a new
 * record. `TownRecordsService` is the only thing that reads or writes the
 * document, and it does so inside `SaveService.mutateTownRecords`.
 *
 * **The day key here is the UTC one** (`utcDayKey`), not `localDayKey`. Read
 * the rule in `@singularity/pmd-contracts`'s `day-key.ts` before changing
 * that: a pacing cap belongs to the player's own calendar day, but this is
 * not a cap — it is the client's mirror of a row the server keyed by ITS UTC
 * day, and a mirror stamped on a different boundary would report "spent" and
 * "available" on different days than the server does. That mismatch is also
 * the whole defence against a wound-back device clock: the stamp we compare
 * is the one the claim response carried, so moving the clock moves nothing.
 */

/** What a recorded coin flip paid, mirrored from the server's claim row. */
export interface PmdDailyRecord {
    /** UTC day of the last recorded flip; absent = never flipped. */
    coinFlipDay?: string;
    /** The server's roll for that day. */
    coinFlipWon?: boolean;
    /** Prize item on a win (null on a loss, or when the row predates one). */
    coinFlipItemId?: string | null;
    /** Prize Poké on a win; 0 on a loss. */
    coinFlipMoney?: number;
    /** When the claim landed, for the Team Log and for debugging. */
    coinFlipAt?: string;
    /**
     * True once the prize actually reached the bag and the wallet. The
     * pay-once bound: a replayed claim (`alreadyClaimed`) re-reports the same
     * win, and without this the second read would pay it again.
     */
    coinFlipPaid?: boolean;
}

/** A fresh record — every field absent, which reads as "never flipped". */
export function emptyDailyRecord(): PmdDailyRecord {
    return {};
}

/** The outcome a claim reported, in the shape the record stores. */
export interface CoinFlipOutcomeRecord {
    dayKey: string;
    won: boolean;
    itemId: string | null;
    money: number;
    at: string;
}

/**
 * Has today's flip already been spent?
 *
 * Deliberately an exact day-key match rather than `>=`: a record stamped with
 * a day the server has since moved past is yesterday's flip, and a record
 * stamped AHEAD of the day we are asking about (only reachable by restoring a
 * save made in a later UTC day) still names a different day than today's, so
 * it neither blocks nor permits by accident. The server is the authority
 * either way — this answers "what should the dialog show before we ask".
 */
export function coinFlipSpent(record: PmdDailyRecord, dayKey: string): boolean {
    return !!dayKey && record.coinFlipDay === dayKey;
}

/** The recorded outcome for a day, or null when that day has no row. */
export function coinFlipResult(
    record: PmdDailyRecord,
    dayKey: string,
): { won: boolean; itemId: string | null; money: number } | null {
    if (!coinFlipSpent(record, dayKey)) return null;
    return {
        won: record.coinFlipWon === true,
        itemId: record.coinFlipItemId ?? null,
        money: record.coinFlipMoney ?? 0,
    };
}

/**
 * Fold a claim outcome into the record and say whether THIS caller owes the
 * player the prize.
 *
 * `pay` is true exactly once per winning day: the first time a row for that
 * day is written with `won`. A replay of the same claim — the server
 * answering `alreadyClaimed` after a lost response, a second dialog on
 * another tab — finds `coinFlipPaid` already set and pays nothing.
 */
export function recordCoinFlip(
    record: PmdDailyRecord,
    outcome: CoinFlipOutcomeRecord,
): { record: PmdDailyRecord; pay: boolean } {
    const sameDay = record.coinFlipDay === outcome.dayKey;
    const alreadyPaid = sameDay && record.coinFlipPaid === true;
    const pay = outcome.won && !alreadyPaid;
    return {
        record: {
            ...record,
            coinFlipDay: outcome.dayKey,
            coinFlipWon: outcome.won,
            coinFlipItemId: outcome.won ? outcome.itemId : null,
            coinFlipMoney: outcome.won ? outcome.money : 0,
            coinFlipAt: outcome.at,
            coinFlipPaid: alreadyPaid || pay,
        },
        pay,
    };
}
