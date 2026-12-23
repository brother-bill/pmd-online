import { SAVE_LIMITS } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { POKE_MONEY_ITEM_ID } from '../../config/item-registry';
import {
    emptyReceivedGoods,
    receivedGoodsOf,
    receivedRoom,
    receivedToday,
    withReceived,
    type ReceivedGoods,
    type ReceivedGoodsRecord,
} from './received-goods';

/** What came from other players (doc 100 §4.8): the day's count and the bounded list. */

const NOW = new Date('2026-12-22T17:00:00Z');
const LATER = new Date('2026-12-22T20:00:00Z');
const TOMORROW = new Date('2026-12-23T17:00:00Z');
const { itemsPerDay, listMax, nameMaxLength } = BALANCE.partyGoods;

const goods = (over: Partial<ReceivedGoods> = {}): ReceivedGoods =>
    ({ how: 'trade', item: 'oran_berry', count: 1, from: 'Ann', ...over });

describe('the daily count', () => {
    it('counts copies, all ways together, and leaves what is left as room', () => {
        const record = withReceived(emptyReceivedGoods(), [
            goods({ count: 10 }),
            goods({ how: 'throw', count: 1 }),
            goods({ how: 'floor', count: 5 }),
            goods({ how: 'thanks', count: 1 }),
        ], NOW);
        expect(receivedToday(record, NOW)).toBe(17);
        expect(receivedRoom(record, NOW)).toBe(itemsPerDay - 17);
    });

    it('starts again on the next game day, and keeps the list', () => {
        const record = withReceived(emptyReceivedGoods(), [goods({ count: itemsPerDay })], NOW);
        expect(receivedRoom(record, NOW)).toBe(0);
        expect(receivedRoom(record, TOMORROW)).toBe(itemsPerDay);
        const next = withReceived(record, [goods({ count: 2 })], TOMORROW);
        expect(receivedToday(next, TOMORROW)).toBe(2);
        expect(next.list.map(line => line.count)).toEqual([itemsPerDay, 2]);
    });

    it('does not open again when the clock is wound back a day', () => {
        const record = withReceived(emptyReceivedGoods(), [goods({ count: itemsPerDay })], TOMORROW);
        expect(receivedRoom(record, NOW)).toBe(0);
    });

    it('lists Poké and never counts it: it is a currency, not an item', () => {
        const record = withReceived(emptyReceivedGoods(), [goods({ how: 'thanks', item: POKE_MONEY_ITEM_ID, count: 900 })], NOW);
        expect(receivedRoom(record, NOW)).toBe(itemsPerDay);
        expect(record.list).toEqual([{ how: 'thanks', item: POKE_MONEY_ITEM_ID, count: 900, from: 'Ann', at: NOW.toISOString() }]);
    });

    it('counts what arrived even past the limit, and never reports less than no room', () => {
        const record = withReceived(emptyReceivedGoods(), [goods({ count: itemsPerDay + 9 })], NOW);
        expect(receivedToday(record, NOW)).toBe(itemsPerDay + 9);
        expect(receivedRoom(record, NOW)).toBe(0);
    });
});

describe('the list', () => {
    it('says when, how, what, how many and from whom, one line for the same thing on one day', () => {
        let record = withReceived(emptyReceivedGoods(), [goods({ count: 2 }), goods({ how: 'floor' })], NOW);
        record = withReceived(record, [goods({ count: 3 }), goods({ from: 'Bob' })], LATER);
        expect(record.list).toEqual([
            { how: 'floor', item: 'oran_berry', count: 1, from: 'Ann', at: NOW.toISOString() },
            { how: 'trade', item: 'oran_berry', count: 5, from: 'Ann', at: LATER.toISOString() },
            { how: 'trade', item: 'oran_berry', count: 1, from: 'Bob', at: LATER.toISOString() },
        ]);
    });

    it('drops the oldest first', () => {
        const all = Array.from({ length: listMax + 3 }, (_, i) => goods({ from: `P${i}` }));
        const record = withReceived(emptyReceivedGoods(), all, NOW);
        expect(record.list).toHaveLength(listMax);
        expect(record.list[0].from).toBe('P3');
        expect(record.list.at(-1)!.from).toBe(`P${listMax + 2}`);
    });

    it('at its fullest takes at most an eighth of what the save allows town records', () => {
        const name = (i: number) => String(i).padStart(4, '0') + '漢'.repeat(200);
        const all = Array.from({ length: listMax * 2 }, (_, i) =>
            goods({ how: 'thanks', item: `${'x'.repeat(40)}${i}`, count: 999_999, from: name(i) }));
        const record = withReceived(emptyReceivedGoods(), all, NOW);
        const bytes = new TextEncoder().encode(JSON.stringify(record)).length;
        expect(record.list).toHaveLength(listMax);
        expect(bytes).toBeLessThan(SAVE_LIMITS.townRecordsBytes / 8);
    });

    it('cuts a long name without splitting a character', () => {
        const record = withReceived(emptyReceivedGoods(), [goods({ from: `a${'😀'.repeat(40)}` })], NOW);
        const { from } = record.list[0];
        expect(from.length).toBeLessThanOrEqual(nameMaxLength);
        expect(from).toBe(`a${'😀'.repeat(15)}`);
    });

    it('is the same object when nothing came in', () => {
        const record = emptyReceivedGoods();
        expect(withReceived(record, [], NOW)).toBe(record);
        expect(withReceived(record, [goods({ count: 0 }), goods({ item: '' })], NOW)).toBe(record);
    });
});

describe('receivedGoodsOf', () => {
    it('reads back what it wrote', () => {
        const record = withReceived(emptyReceivedGoods(), [goods({ count: 4 })], NOW);
        expect(receivedGoodsOf(JSON.parse(JSON.stringify(record)))).toEqual(record);
    });

    it('reads anything else as nothing received, and drops only the bad lines', () => {
        for (const raw of [undefined, null, 7, 'x', [], {}]) expect(receivedGoodsOf(raw)).toEqual(emptyReceivedGoods());
        const good = { how: 'floor', item: 'apple_red', count: 1, from: 'Ann', at: NOW.toISOString() };
        const read: ReceivedGoodsRecord = receivedGoodsOf({
            day: 5,
            count: -3,
            list: [good, null, { ...good, how: 'gift' }, { ...good, count: 0 }, { ...good, at: 'soon' }, { ...good, from: 9 }],
        });
        expect(read).toEqual({ count: 0, list: [good, { ...good, from: '' }] });
    });
});
