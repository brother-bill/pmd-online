import {
    SHOP_PRICING,
    dailyShopStock,
    swatchShelf,
    wardrobeShelf,
    wardrobeWareAccessory,
    wardrobeWareId,
    waresCategory,
} from './shop.config';
import { ACCESSORIES, waresAccessories } from './accessories.config';
import { getEmoteDef } from './emote-registry';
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

describe('wardrobeShelf — the Wardrobe shelf at Kecleon Wares (2026-10-04)', () => {
    const none = new Set<string>();
    const ids = (day: string, owned = none, refresh = 0) =>
        wardrobeShelf(day, owned, refresh).map(entry => entry.itemKey);

    it('rolls the same shelf for everyone on a day, BALANCE.wardrobeShelf pieces per slot', () => {
        expect(wardrobeShelf('2026-10-04', none)).toEqual(wardrobeShelf('2026-10-04', none));
        for (const day of ['2026-01-01', '2026-10-04', '2026-12-31']) {
            const pieces = wardrobeShelf(day, none).map(entry => wardrobeWareAccessory(entry.itemKey)!);
            expect(new Set(pieces.map(def => def.id)).size).toBe(pieces.length);
            for (const slot of ['hat', 'face', 'neck'] as const) {
                expect(pieces.filter(def => def.slot === slot)).toHaveLength(BALANCE.wardrobeShelf[slot]);
            }
        }
    });

    it('rotates between days and on a paid refresh', () => {
        const week = ['2026-10-04', '2026-10-05', '2026-10-06', '2026-10-07'].map(day => ids(day).join());
        expect(new Set(week).size).toBe(week.length);
        expect(ids('2026-10-04', none, 1)).not.toEqual(ids('2026-10-04'));
    });

    it('rotates through every piece: any 17 days hold a whole cycle of each slot', () => {
        // The longest cycle is the hats' ceil(25 / 3) = 9 days, so any run of
        // 2 x 9 - 1 days contains one whole cycle — and with it every piece.
        for (const start of [Date.UTC(2026, 10, 1), Date.UTC(2027, 1, 13)]) {
            const seen = new Set<string>();
            for (let day = 0; day < 17; day++) {
                const key = new Date(start + day * 86_400_000).toISOString().slice(0, 10);
                for (const id of ids(key)) seen.add(id);
            }
            expect(seen.size).toBe(waresAccessories().length);
        }
    });

    it('takes owned pieces off without changing what anyone else is offered', () => {
        const today = ids('2026-10-04');
        const owned = new Set([wardrobeWareAccessory(today[0])!.id]);
        expect(ids('2026-10-04', owned)).toEqual(today.slice(1));
    });

    it('prices from BALANCE.wardrobePrice by tier, sells nothing back, and is one of a kind', () => {
        for (let day = 1; day <= 9; day++) {
            for (const entry of wardrobeShelf(`2026-10-0${day}`, none)) {
                const def = wardrobeWareAccessory(entry.itemKey)!;
                expect(entry.buyPrice).toBe(BALANCE.wardrobePrice[def.waresTier!]);
                expect(entry.sellPrice).toBe(0);
                expect(entry.unique).toBe(true);
                expect(entry.qty).toBe(1);
            }
        }
        expect(BALANCE.wardrobePrice.fancy).toBeGreaterThan(BALANCE.wardrobePrice.plain);
    });

    it('files its rows on the Wardrobe tab under ids no other shelf can answer for', () => {
        for (const def of waresAccessories()) {
            const key = wardrobeWareId(def.id);
            expect(waresCategory(key)).toBe('wardrobe');
            expect(SHOP_PRICING[key]).toBeUndefined();
            expect(getEmoteDef(key)).toBeUndefined();
        }
        // A free or café piece is not for sale, and a bare id is not a row.
        for (const id of ['straw-hat', 'golden-toque']) {
            expect(wardrobeWareAccessory(wardrobeWareId(id))).toBeUndefined();
        }
        expect(wardrobeWareAccessory(ACCESSORIES.at(-1)!.id)).toBeUndefined();
    });
});
