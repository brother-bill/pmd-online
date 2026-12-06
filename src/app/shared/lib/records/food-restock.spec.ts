import { describe, expect, it } from 'vitest';
import {
    foodRestockOf,
    foodRestockSeed,
    withFoodRestock,
    withFoodRestockTold,
    withFoodSale,
    type FoodRestockRecord,
} from './food-restock';
import { BALANCE } from '../../config/balance.config';
import { ITEM_REGISTRY } from '../../config/item-registry';
import { foodRestockCandidates, foodRestockStock } from '../../config/shops/shop.config';

/**
 * The Kecleon Mart's food delivery after a dungeon clear (owner 2026-12-04:
 * "keep daily refresh; add a free refresh of food items only after a clear.
 * keep food items very minimal. sometimes it can be a bad hit too").
 */
describe('the food delivery record', () => {
    const delivered: FoodRestockRecord = { restock: 3, run: 1234, sold: { apple_red: 1 }, told: true };

    it('reads nothing before the first clear, and nothing from a malformed field', () => {
        expect(foodRestockOf(undefined)).toBeUndefined();
        expect(foodRestockOf({ dateUtc: '2026-12-04', counts: {} })).toBeUndefined();
        expect(foodRestockOf({ food: 'apples' })).toBeUndefined();
        expect(foodRestockOf({ food: { restock: 0, run: 1, sold: {} } })).toBeUndefined();
        expect(foodRestockOf({ food: { restock: 1.5, run: 1, sold: {} } })).toBeUndefined();
        expect(foodRestockOf({ food: { restock: 1, run: 'x', sold: {} } })).toBeUndefined();
    });

    it('reads a stored delivery, dropping sale counts that are not whole and positive', () => {
        const raw = { food: { restock: 2, run: -7, sold: { apple_red: 1, oran_berry: -1, nectar: 0.5 }, told: 'yes' } };
        expect(foodRestockOf(raw)).toEqual({ restock: 2, run: -7, sold: { apple_red: 1 }, told: false });
        expect(foodRestockOf({ food: delivered })).toEqual(delivered);
    });

    it('starts a new delivery on each clear: nothing sold from it, not yet announced', () => {
        const first = withFoodRestock(undefined, 99);
        expect(first).toEqual({ restock: 1, run: 99, sold: {}, told: false });
        expect(withFoodRestock(delivered, 5678)).toEqual({ restock: 4, run: 5678, sold: {}, told: false });
    });

    it('writes nothing when the same run is recorded twice', () => {
        expect(withFoodRestock(delivered, delivered.run)).toBe(delivered);
    });

    it('books a sale only against the delivery it was made from', () => {
        expect(withFoodSale(delivered, 3, 'apple_red')!.sold).toEqual({ apple_red: 2 });
        expect(withFoodSale(delivered, 3, 'oran_berry')!.sold).toEqual({ apple_red: 1, oran_berry: 1 });
        // A dialog left open over the next clear: the old shelf's sale is dropped.
        expect(withFoodSale(delivered, 2, 'oran_berry')).toBe(delivered);
        expect(withFoodSale(undefined, 1, 'oran_berry')).toBeUndefined();
    });

    it('marks only the delivery on screen as announced', () => {
        const fresh = { ...delivered, told: false };
        expect(withFoodRestockTold(fresh, 3)).toEqual(delivered);
        expect(withFoodRestockTold(fresh, 2)).toBe(fresh);
        expect(withFoodRestockTold(delivered, 3)).toBe(delivered);
    });

    it('seeds each delivery differently, from the run and its number', () => {
        expect(foodRestockSeed(delivered)).not.toBe(foodRestockSeed({ ...delivered, restock: 4 }));
        expect(foodRestockSeed(delivered)).not.toBe(foodRestockSeed({ ...delivered, run: 1235 }));
        expect(foodRestockSeed(delivered)).toBe(foodRestockSeed({ ...delivered, sold: {}, told: false }));
    });
});

describe('foodRestockStock — what a delivery brings', () => {
    const seeds = Array.from({ length: 600 }, (_, i) => foodRestockSeed({ restock: 1 + i, run: 4242, sold: {}, told: false }));
    const deliveries = seeds.map(seed => foodRestockStock(seed));

    it('draws only food and berries the counter stocks: Big Apples, Gummis, Berries, never Grimy Food', () => {
        const keys = new Set(foodRestockCandidates().map(([key]) => key));
        for (const key of ['big_apple', 'oran_berry', 'sitrus_berry', 'normal_gummi', 'wonder_gummi']) {
            expect(keys.has(key), key).toBe(true);
        }
        expect(keys.has('grimy_food')).toBe(false);
        // The plain Apple is on the day's shelf every day (owner 2026-12-06),
        // so a delivery never spends a row on one.
        expect(keys.has('apple_red')).toBe(false);
        for (const key of keys) expect(['food', 'berry']).toContain(ITEM_REGISTRY[key].category);
    });

    it('is very minimal: at most the largest size, one copy each, no ware twice', () => {
        const largest = Math.max(...BALANCE.shopFoodRestock.sizes);
        for (const delivery of deliveries) {
            expect(delivery.length).toBeLessThanOrEqual(largest);
            expect(new Set(delivery.map(row => row.itemKey)).size).toBe(delivery.length);
            for (const row of delivery) {
                expect(row.qty).toBe(BALANCE.shopFoodRestock.qty);
                expect(['food', 'berry']).toContain(ITEM_REGISTRY[row.itemKey].category);
                expect(row.buyPrice).toBe(ITEM_REGISTRY[row.itemKey].buyPrice);
            }
        }
    });

    it('is sometimes a bad hit: some clears bring nothing', () => {
        const empty = deliveries.filter(delivery => delivery.length === 0).length;
        // One size entry in six is 0; over 600 draws that is ~100.
        expect(empty).toBeGreaterThan(50);
        expect(empty).toBeLessThan(160);
    });

    it('is the same delivery for the same seed, so a reopen shows the same shelf', () => {
        expect(foodRestockStock(seeds[7])).toEqual(deliveries[7]);
    });
});
