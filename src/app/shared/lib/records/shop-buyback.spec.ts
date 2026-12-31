import { BALANCE } from '../../config/balance.config';
import { buybackPrice, buybackRows, shopBuybackOf, withBuyback, withSaleToShop } from './shop-buyback';
import type { ShopBuybackRecord } from './shop-buyback';

/** Ticket #5802 (owner, dec7 review 2026-12-06): the last 5 sold, until the next restock, at 2x. */
describe('shop buyback record', () => {
    const DAY = '2026-12-07';

    it('holds the owner numbers: five kept, twice the price', () => {
        expect(BALANCE.shopBuyback).toEqual({ keep: 5, markup: 2 });
    });

    it('prices a copy back at twice what the counter paid, and always above it', () => {
        expect(buybackPrice(15)).toBe(30);
        expect(buybackPrice(18)).toBe(36);
        expect(buybackPrice(0)).toBe(1);
    });

    it('keeps sales per counter, oldest first, and lists one cell per item at its newest price', () => {
        let record = withSaleToShop(undefined, DAY, 'items', 'apple', 15);
        record = withSaleToShop(record, DAY, 'items', 'oran_berry', 10);
        record = withSaleToShop(record, DAY, 'items', 'apple', 18);
        record = withSaleToShop(record, DAY, 'tms', 'tm-01', 400);
        expect(record!.sold.items).toEqual([
            { itemId: 'apple', paid: 15 },
            { itemId: 'oran_berry', paid: 10 },
            { itemId: 'apple', paid: 18 },
        ]);
        expect(buybackRows(record, DAY, 'items')).toEqual([
            { itemId: 'apple', qty: 2, price: 36, prices: [36, 30] },
            { itemId: 'oran_berry', qty: 1, price: 20, prices: [20] },
        ]);
        expect(buybackRows(record, DAY, 'tms')).toEqual([{ itemId: 'tm-01', qty: 1, price: 800, prices: [800] }]);
        expect(buybackRows(record, DAY, 'megas')).toEqual([]);
    });

    it('keeps only the last five a counter bought; a sixth pushes the oldest off', () => {
        let record: ShopBuybackRecord | undefined;
        for (let n = 1; n <= 6; n++) record = withSaleToShop(record, DAY, 'items', `item-${n}`, n);
        expect(record!.sold.items!.map(entry => entry.itemId)).toEqual(['item-2', 'item-3', 'item-4', 'item-5', 'item-6']);
        // Another counter's five are its own.
        record = withSaleToShop(record, DAY, 'wares', 'bench', 40);
        expect(record!.sold.items).toHaveLength(5);
        expect(record!.sold.wares).toHaveLength(1);
    });

    it('forgets yesterday: a new day (the restock) starts fresh and an old record lists nothing', () => {
        const yesterday = withSaleToShop(undefined, '2026-12-06', 'items', 'apple', 15);
        expect(buybackRows(yesterday, DAY, 'items')).toEqual([]);
        expect(withSaleToShop(yesterday, DAY, 'items', 'oran_berry', 10)).toEqual({
            dateUtc: DAY,
            sold: { items: [{ itemId: 'oran_berry', paid: 10 }] },
        });
    });

    it("drops a sale dated before the record's day rather than wiping today", () => {
        const today = withSaleToShop(undefined, DAY, 'items', 'apple', 15);
        expect(withSaleToShop(today, '2026-12-06', 'items', 'oran_berry', 10)).toBe(today);
    });

    it('takes the newest copy of the item out on a buyback', () => {
        let record: ShopBuybackRecord | undefined = {
            dateUtc: DAY,
            sold: {
                items: [
                    { itemId: 'apple', paid: 15 },
                    { itemId: 'oran_berry', paid: 10 },
                    { itemId: 'apple', paid: 18 },
                ],
            },
        };
        record = withBuyback(record, DAY, 'items', 'apple');
        expect(record!.sold.items).toEqual([
            { itemId: 'apple', paid: 15 },
            { itemId: 'oran_berry', paid: 10 },
        ]);
        expect(buybackRows(record, DAY, 'items')[0]).toEqual({ itemId: 'oran_berry', qty: 1, price: 20, prices: [20] });
        // Nothing to take: unchanged, and so is another day's record.
        expect(withBuyback(record, DAY, 'items', 'tm-01')).toBe(record);
        expect(withBuyback(record, '2026-12-08', 'items', 'apple')).toBe(record);
    });

    it('takes several copies back at once, the newest first, and leaves the other items', () => {
        let record: ShopBuybackRecord | undefined;
        for (const [itemId, paid] of [['apple', 1], ['apple', 2], ['oran_berry', 3], ['apple', 4]] as const) {
            record = withSaleToShop(record, DAY, 'items', itemId, paid);
        }
        expect(withBuyback(record, DAY, 'items', 'apple', 2)!.sold.items).toEqual([
            { itemId: 'apple', paid: 1 },
            { itemId: 'oran_berry', paid: 3 },
        ]);
    });

    it('reads a stored record defensively', () => {
        expect(shopBuybackOf(undefined)).toBeUndefined();
        expect(shopBuybackOf({ dateUtc: DAY, counts: {} })).toBeUndefined();
        expect(shopBuybackOf({ buyback: { dateUtc: 7, sold: {} } })).toBeUndefined();
        expect(
            shopBuybackOf({
                buyback: {
                    dateUtc: DAY,
                    sold: {
                        items: [
                            { itemId: 'apple', paid: 15 },
                            { itemId: 'bad', paid: -1 },
                            { itemId: 'nan', paid: NaN },
                            { paid: 3 },
                            'nope',
                        ],
                        tms: 'nope',
                        bogus: [{ itemId: 'apple', paid: 1 }],
                    },
                },
            }),
        ).toEqual({ dateUtc: DAY, sold: { items: [{ itemId: 'apple', paid: 15 }] } });
        // More than five stored (an edited save) reads as the last five.
        const many = Array.from({ length: 8 }, (_, n) => ({ itemId: `item-${n}`, paid: n }));
        expect(shopBuybackOf({ buyback: { dateUtc: DAY, sold: { items: many } } })!.sold.items).toEqual(many.slice(-5));
    });
});
