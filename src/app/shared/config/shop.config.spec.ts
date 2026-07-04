import { SHOP_PRICING, dailyShopStock } from './shop.config';
import { ITEM_CONFIGS } from '../types/dungeon-item-types';

describe('dailyShopStock', () => {
    it('is deterministic for a given date (same rotation for everyone)', () => {
        const a = dailyShopStock('2026-07-04');
        const b = dailyShopStock('2026-07-04');
        expect(a).toEqual(b);
    });

    it('rotates between days', () => {
        const days = ['2026-07-04', '2026-07-05', '2026-07-06', '2026-07-07'];
        const keys = days.map(d =>
            dailyShopStock(d)
                .map(e => `${e.itemKey}:${e.qty}`)
                .join(','),
        );
        expect(new Set(keys).size).toBeGreaterThan(1);
    });

    it('stocks 6–10 distinct known items with sane prices', () => {
        for (const day of ['2026-01-01', '2026-07-04', '2026-12-31']) {
            const stock = dailyShopStock(day);
            expect(stock.length).toBeGreaterThanOrEqual(6);
            expect(stock.length).toBeLessThanOrEqual(10);
            expect(new Set(stock.map(e => e.itemKey)).size).toBe(stock.length);
            for (const entry of stock) {
                expect(ITEM_CONFIGS[entry.itemKey]).toBeDefined();
                expect(entry.buyPrice).toBeGreaterThan(entry.sellPrice);
                expect(entry.qty).toBeGreaterThanOrEqual(1);
            }
        }
    });

    it('prices every current item', () => {
        for (const key of Object.keys(ITEM_CONFIGS)) {
            expect(SHOP_PRICING[key], `missing pricing for ${key}`).toBeDefined();
        }
    });
});
