import { FLOOR_LOOT_POOL, ITEM_REGISTRY, getItemDef } from './item-registry';
import { ITEM_CONFIGS } from '../types/dungeon-item-types';
import { SHOP_PRICING, dailyShopStock } from './shop.config';

describe('item registry (doc 06)', () => {
    it('covers the launch families with ~50 items', () => {
        const items = Object.values(ITEM_REGISTRY);
        expect(items.length).toBeGreaterThanOrEqual(45);
        const categories = new Set(items.map(i => i.category));
        for (const cat of ['food', 'berry', 'seed', 'orb', 'drink', 'held', 'tm', 'throwable']) {
            expect(categories.has(cat as never), `missing category ${cat}`).toBe(true);
        }
    });

    it('keeps ids consistent and prices sane', () => {
        for (const [key, item] of Object.entries(ITEM_REGISTRY)) {
            expect(item.id).toBe(key);
            expect(item.buyPrice).toBeGreaterThan(item.sellPrice);
            expect(item.texture.endsWith('.None')).toBe(true);
        }
    });

    it('keeps legacy save keys working (persisted bags reference these)', () => {
        for (const legacy of [
            'oran_berry', 'sitrus_berry', 'apple_red', 'elixir', 'max_elixir',
            'blast_seed', 'sleep_seed', 'reviver_seed', 'petrify_orb', 'escape_orb', 'wonder_orb',
        ]) {
            expect(getItemDef(legacy), `legacy id ${legacy} missing`).toBeDefined();
        }
    });

    it('derives ITEM_CONFIGS and SHOP_PRICING from the registry', () => {
        expect(Object.keys(ITEM_CONFIGS).sort()).toEqual(Object.keys(ITEM_REGISTRY).sort());
        expect(Object.keys(SHOP_PRICING).sort()).toEqual(Object.keys(ITEM_REGISTRY).sort());
    });

    it('floor loot only contains registry items', () => {
        expect(FLOOR_LOOT_POOL.length).toBeGreaterThanOrEqual(15);
        for (const id of FLOOR_LOOT_POOL) {
            expect(ITEM_REGISTRY[id]).toBeDefined();
        }
    });

    it('held items declare their hooks', () => {
        expect(ITEM_REGISTRY['friend_bow'].held?.recruitBonus).toBe(0.1);
        expect(ITEM_REGISTRY['pecha_scarf'].held?.immuneStatuses).toContain('poison');
        expect(ITEM_REGISTRY['power_band'].held?.atk).toBeGreaterThan(0);
    });

    it('the shop still rotates 6–10 items from the bigger registry', () => {
        const stock = dailyShopStock('2026-07-04');
        expect(stock.length).toBeGreaterThanOrEqual(6);
        expect(stock.length).toBeLessThanOrEqual(10);
        for (const entry of stock) {
            expect(ITEM_REGISTRY[entry.itemKey].shopWeight).toBeGreaterThan(0);
        }
    });
});
