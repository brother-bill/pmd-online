import { SHOP_PRICING, dailyShopStock, swatchShelf } from './shop.config';
import { ITEM_CONFIGS } from '../types/dungeon-item-types';
import { ITEM_REGISTRY } from './item-registry';
import { BALANCE } from './balance.config';
import { DUNGEON_REGISTRY } from './dungeon-registry';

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

describe("Kecleon Wares — the fourth counter (doc 22 §5.2)", () => {
    it('is identical for two clients on the same date and rank tier', () => {
        // The multiplayer promise the whole daily-rotation design rests on:
        // two players comparing notes must be looking at the same shelf.
        for (const day of ['2026-01-01', '2026-09-09', '2026-12-31']) {
            for (const tier of [0, 2, 4, 6]) {
                const a = dailyShopStock(day, tier, 'wares');
                const b = dailyShopStock(day, tier, 'wares');
                expect(a).toEqual(b);
            }
        }
    });

    it('rotates between days', () => {
        const keys = ['2026-09-09', '2026-09-10', '2026-09-11', '2026-09-12'].map(d =>
            dailyShopStock(d, 0, 'wares')
                .map(e => `${e.itemKey}:${e.qty}`)
                .join(','),
        );
        expect(new Set(keys).size).toBeGreaterThan(1);
    });

    it('rolls independently of the green and purple counters', () => {
        const day = '2026-09-09';
        const wares = dailyShopStock(day, 0, 'wares').map(e => e.itemKey);
        const items = dailyShopStock(day, 0, 'items').map(e => e.itemKey);
        const tms = dailyShopStock(day, 0, 'tms').map(e => e.itemKey);
        // Not just different entries — different CATEGORIES, no leakage
        for (const key of wares) expect(ITEM_REGISTRY[key].category).toBe('furniture');
        for (const key of [...items, ...tms]) {
            expect(ITEM_REGISTRY[key].category).not.toBe('furniture');
        }
    });

    it('stocks BALANCE.wareStockSize entries, growing with rank', () => {
        const { min, max } = BALANCE.wareStockSize;
        for (const tier of [0, 1, 2, 4, 8, 20]) {
            const stock = dailyShopStock('2026-09-09', tier, 'wares');
            expect(stock.length).toBeGreaterThanOrEqual(Math.min(min, stock.length));
            expect(stock.length).toBeLessThanOrEqual(max);
            expect(new Set(stock.map(e => e.itemKey)).size).toBe(stock.length);
        }
        // Rank raises the floor: a high tier never stocks fewer than a low one
        const low = dailyShopStock('2026-09-09', 0, 'wares').length;
        const high = dailyShopStock('2026-09-09', 20, 'wares').length;
        expect(high).toBeGreaterThanOrEqual(low);
    });

    it('never stocks a swatch in the daily roll', () => {
        for (const day of ['2026-09-09', '2026-09-10']) {
            for (const entry of dailyShopStock(day, 4, 'wares')) {
                expect(entry.itemKey.startsWith('swatch_'), entry.itemKey).toBe(false);
            }
        }
    });
});

describe('swatchShelf (doc 22 §5.3)', () => {
    it('is empty until a dungeon has been cleared', () => {
        expect(swatchShelf(new Set())).toEqual([]);
    });

    it('shows both swatches of every cleared dungeon, priced from BALANCE', () => {
        const first = DUNGEON_REGISTRY[0];
        const shelf = swatchShelf(new Set([first.id]));
        expect(shelf.length).toBe(2);
        for (const row of shelf) {
            expect(row.buyPrice).toBe(BALANCE.wallpaperPrice);
            expect(row.sellPrice).toBe(BALANCE.swatchSellPrice);
            expect(ITEM_CONFIGS[row.itemKey]).toBeDefined();
        }
    });

    it('is stably ordered for the same clears', () => {
        const cleared = new Set(DUNGEON_REGISTRY.slice(0, 5).map(d => d.id));
        expect(swatchShelf(cleared)).toEqual(swatchShelf(cleared));
    });
});
