import { dailyShopStock } from '../../../shared/config/shops/shop.config';
import type { ShopStockEntry } from '../../../shared/config/shops/shop.config';
import {
    recordShopSale,
    shopSalesRecordOf,
    soldThrough,
    withSalesApplied,
} from './shop-sales';

/**
 * The Kecleon sold ledger (owner playtest, 2026-09-27: "The shop refreshes
 * every time I close the dialog … you can infinitely get more").
 *
 * The roll is a pure function of the day, so these pin the half that is NOT:
 * what left the shelf, per counter and per refresh roll, and that a later
 * roll — a paid refresh — never hands back what an earlier one sold.
 */

const DAY = '2026-09-27';

const entry = (itemKey: string, qty: number): ShopStockEntry => ({
    itemKey,
    name: itemKey,
    qty,
    buyPrice: 10,
    sellPrice: 5,
});

describe('shop sales ledger', () => {
    it('books a sale against its day, counter and refresh roll', () => {
        let record = recordShopSale(undefined, DAY, 'items', 0, 'oran-berry');
        record = recordShopSale(record, DAY, 'items', 0, 'oran-berry');
        record = recordShopSale(record, DAY, 'tms', 0, 'tm-toxic');
        record = recordShopSale(record, DAY, 'items', 1, 'apple');

        expect(record).toEqual({
            dateUtc: DAY,
            sold: {
                items: { '0': { 'oran-berry': 2 }, '1': { apple: 1 } },
                tms: { '0': { 'tm-toxic': 1 } },
            },
        });
    });

    it("keeps the brothers' counters apart", () => {
        const record = recordShopSale(undefined, DAY, 'tms', 0, 'oran-berry');
        expect(soldThrough(record, DAY, 'items', 0)).toEqual({});
        expect(soldThrough(record, DAY, 'tms', 0)).toEqual({ 'oran-berry': 1 });
    });

    it('reads another day as nothing sold, and prunes it on the next sale', () => {
        const yesterday = recordShopSale(undefined, '2026-09-26', 'items', 0, 'oran-berry');
        expect(soldThrough(yesterday, DAY, 'items', 0)).toEqual({});

        const today = recordShopSale(yesterday, DAY, 'items', 0, 'apple');
        expect(today).toEqual({ dateUtc: DAY, sold: { items: { '0': { apple: 1 } } } });
    });

    it('never lets a sale booked for an older day wipe a newer one', () => {
        // A dialog opened before midnight and bought from after it.
        const today = recordShopSale(undefined, DAY, 'items', 0, 'apple');
        expect(recordShopSale(today, '2026-09-26', 'items', 0, 'oran-berry')).toBe(today);
    });

    it('a refresh does not restore what an earlier roll sold', () => {
        // Bought out of the morning roll, then paid for a refresh: roll 1 is
        // new wares, not a second helping of the ones already taken.
        let record = recordShopSale(undefined, DAY, 'items', 0, 'oran-berry');
        record = recordShopSale(record, DAY, 'items', 0, 'oran-berry');
        record = recordShopSale(record, DAY, 'items', 1, 'apple');

        expect(soldThrough(record, DAY, 'items', 0)).toEqual({ 'oran-berry': 2 });
        expect(soldThrough(record, DAY, 'items', 1)).toEqual({ 'oran-berry': 2, apple: 1 });

        const refreshed = withSalesApplied(
            [entry('oran-berry', 3), entry('apple', 1), entry('reviver-seed', 2)],
            soldThrough(record, DAY, 'items', 1),
        );
        expect(refreshed.map(e => [e.itemKey, e.qty])).toEqual([
            ['oran-berry', 1],
            ['apple', 0],
            ['reviver-seed', 2],
        ]);
    });

    it('leaves a sold-out row on the shelf at zero, never below', () => {
        const shelf = withSalesApplied([entry('apple', 1)], { apple: 4 });
        expect(shelf).toEqual([entry('apple', 0)]);
    });

    it('trims a day that listed three Farsight Specs on the next open, touching nothing else', () => {
        // Before maxPerStock (owner playtest 2026-11-29) a counter could list
        // up to three pairs. The stock is never saved, only rolled, so the
        // next open IS the re-roll: one pair at most. What a player bought
        // out of the old three still counts against the one, so the shelf
        // reads sold out rather than below zero, and every other row keeps
        // its own sales.
        const day = Array.from({ length: 4000 }, (_, d) =>
            new Date(Date.UTC(2026, 0, 1) + d * 86_400_000).toISOString().slice(0, 10),
        ).find(key => dailyShopStock(key, 0, 'items', 0).some(e => e.itemKey === 'farsight_specs'))!;
        expect(day).toBeDefined();
        const roll = dailyShopStock(day, 0, 'items', 0);
        const specsAt = roll.findIndex(e => e.itemKey === 'farsight_specs');
        expect(roll[specsAt].qty).toBe(1);
        const other = roll.find(e => e.itemKey !== 'farsight_specs')!;

        let record = recordShopSale(undefined, day, 'items', 0, 'farsight_specs', 2);
        record = recordShopSale(record, day, 'items', 0, other.itemKey);
        const shelf = withSalesApplied(roll, soldThrough(record, day, 'items', 0));

        expect(shelf[specsAt].qty).toBe(0);
        expect(shelf.find(e => e.itemKey === other.itemKey)!.qty).toBe(Math.max(0, other.qty - 1));
        expect(shelf.map(e => e.itemKey)).toEqual(roll.map(e => e.itemKey));
    });

    it('subtracts from the real roll the dialog shows', () => {
        const roll = dailyShopStock(DAY, 0, 'items', 0);
        const first = roll[0];
        let record = undefined;
        for (let i = 0; i < first.qty; i++) {
            record = recordShopSale(record, DAY, 'items', 0, first.itemKey);
        }
        const shelf = withSalesApplied(roll, soldThrough(record, DAY, 'items', 0));
        expect(shelf[0].qty).toBe(0);
        expect(shelf.slice(1)).toEqual(roll.slice(1));
    });

    describe('shopSalesRecordOf — the opaque field, made safe to read', () => {
        it('round-trips a well-formed record', () => {
            const record = recordShopSale(undefined, DAY, 'wares', 2, 'bed');
            expect(shopSalesRecordOf(JSON.parse(JSON.stringify(record)))).toEqual(record);
        });

        it('reads garbage as no record', () => {
            expect(shopSalesRecordOf(undefined)).toBeUndefined();
            expect(shopSalesRecordOf('2026-09-27')).toBeUndefined();
            expect(shopSalesRecordOf({ dateUtc: 7, sold: {} })).toBeUndefined();
            expect(shopSalesRecordOf({ dateUtc: DAY })).toBeUndefined();
        });

        it('drops counts that could put a NaN or a negative on a shelf', () => {
            const record = shopSalesRecordOf({
                dateUtc: DAY,
                sold: {
                    items: { '0': { apple: 2, pear: -1, plum: 'x', fig: 1.5 }, bogus: { apple: 1 } },
                    nonsense: { '0': { apple: 1 } },
                },
            });
            expect(record).toEqual({ dateUtc: DAY, sold: { items: { '0': { apple: 2 } } } });
        });
    });
});
