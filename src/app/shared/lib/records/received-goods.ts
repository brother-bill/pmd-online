import { gameDayKey, healGameDayStamp } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { POKE_MONEY_ITEM_ID } from '../../config/item-registry';
import { isRecord } from '../util/is-record';

/**
 * What came from other players (doc 100 §4.8): the day's count, which the
 * daily limit reads, and a short list of who gave what. Kept in
 * `townRecords.daily.received`, beside the seeded runs' record, so it needs
 * no database version bump and travels with the cloud save.
 *
 * Pure, like `seeded-records.ts`: every function takes the record and hands
 * back a new one, and `TownRecordsService` is the only thing that reads or
 * writes the document.
 *
 * - **The limit** is `BALANCE.partyGoods.itemsPerDay` copies a game day, all
 *   ways together. Poké is a currency, not an item: a rescue's thank-you in
 *   Poké is listed and never counted.
 * - **The list** holds `BALANCE.partyGoods.listMax` lines, the oldest
 *   dropped first. The same item from the same player, the same way and on
 *   the same day is one line whose count grows. It is a hint for a reviewer,
 *   never proof: the save it sits in is the player's own.
 */

/** How the goods arrived. `throw`: caught. `floor`: a teammate put it down. `thanks`: a rescue's thank-you or SOS offer. */
export type ReceivedHow = 'trade' | 'throw' | 'floor' | 'thanks';
const HOWS: readonly ReceivedHow[] = ['trade', 'throw', 'floor', 'thanks'];

/** One arrival, as its caller reports it. `from` is the name the other player shows; '' when nobody knows it. */
export interface ReceivedGoods {
    how: ReceivedHow;
    item: string;
    count: number;
    from: string;
}

/** One line of the list. `at` is the last arrival in it, ISO. */
export interface ReceivedLine extends ReceivedGoods {
    at: string;
}

/** `townRecords.daily.received`. */
export interface ReceivedGoodsRecord {
    /** The game day `count` belongs to; absent = nothing ever came in. */
    day?: string;
    /** Items taken from other players that day. */
    count: number;
    /** Oldest first. */
    list: ReceivedLine[];
}

export function emptyReceivedGoods(): ReceivedGoodsRecord {
    return { count: 0, list: [] };
}

function wholeCount(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0
        ? Math.min(Math.floor(value), Number.MAX_SAFE_INTEGER)
        : 0;
}

function shownName(value: string): string {
    // By code point, so a cut never leaves half of a character behind.
    let name = '';
    for (const char of value) {
        if (name.length + char.length > BALANCE.partyGoods.nameMaxLength) break;
        name += char;
    }
    return name;
}

function lineOf(raw: unknown): ReceivedLine | null {
    if (!isRecord(raw)) return null;
    const { how, item, from, at } = raw;
    const count = wholeCount(raw['count']);
    if (!HOWS.includes(how as ReceivedHow) || typeof item !== 'string' || !item || count === 0) return null;
    if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null;
    return { how: how as ReceivedHow, item, count, from: typeof from === 'string' ? shownName(from) : '', at };
}

/** The record as stored, read defensively: nothing upstream has checked its shape. */
export function receivedGoodsOf(raw: unknown): ReceivedGoodsRecord {
    if (!isRecord(raw)) return emptyReceivedGoods();
    const list = Array.isArray(raw['list'])
        ? raw['list'].map(lineOf).filter((line): line is ReceivedLine => line !== null)
        : [];
    return {
        ...(typeof raw['day'] === 'string' && raw['day'] ? { day: raw['day'] } : {}),
        count: wholeCount(raw['count']),
        list: list.slice(-BALANCE.partyGoods.listMax),
    };
}

/** Items already taken on `now`'s game day. A stamp ahead of today (a clock wound back) counts as today's. */
export function receivedToday(record: ReceivedGoodsRecord, now: Date): number {
    const today = gameDayKey(now);
    return healGameDayStamp(record.day, today) === today ? record.count : 0;
}

/** How many more items may come from other players today. */
export function receivedRoom(record: ReceivedGoodsRecord, now: Date): number {
    return Math.max(0, BALANCE.partyGoods.itemsPerDay - receivedToday(record, now));
}

/** What an arrival adds to the day's count: its copies, and nothing for Poké. */
export function countedItems(goods: readonly Pick<ReceivedGoods, 'item' | 'count'>[]): number {
    return goods.reduce((sum, { item, count }) => sum + (item === POKE_MONEY_ITEM_ID ? 0 : wholeCount(count)), 0);
}

/**
 * The record with `goods` in it. It never refuses: the caller asked for the
 * room before the goods moved, and what did arrive has to be counted. The
 * same object comes back when there is nothing to add.
 */
export function withReceived(
    record: ReceivedGoodsRecord,
    goods: readonly ReceivedGoods[],
    now: Date,
): ReceivedGoodsRecord {
    const real = goods.filter(entry => entry.item && wholeCount(entry.count) > 0);
    if (real.length === 0) return record;
    const today = gameDayKey(now);
    const at = now.toISOString();
    let list = record.list;
    for (const { how, item, count, from: rawFrom } of real) {
        const from = shownName(rawFrom);
        const same = list.find(line =>
            line.how === how && line.item === item && line.from === from && gameDayKey(new Date(line.at)) === today);
        const line: ReceivedLine = { how, item, count: wholeCount(count) + (same?.count ?? 0), from, at };
        // Grown or new, it is the latest arrival, so it goes last: the front
        // of the list is always the oldest.
        list = [...list.filter(entry => entry !== same), line];
    }
    return {
        day: today,
        count: receivedToday(record, now) + countedItems(real),
        list: list.slice(-BALANCE.partyGoods.listMax),
    };
}
