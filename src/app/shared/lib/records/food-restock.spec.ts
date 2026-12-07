import { describe, expect, it } from 'vitest';
import {
    foodRestockOf,
    foodRestockPriceFactor,
    withFoodRestock,
    withFoodRestockTold,
    withFoodSale,
    type FoodRestockRecord,
} from './food-restock';
import { BALANCE } from '../../config/balance.config';

/**
 * The Kecleon Mart's delivery after a dungeon clear (owner 2026-12-04, and
 * 2026-12-06 in the dec7 review: each clear restocks 2 Apples, 2 Oran
 * Berries and 1 Elixir; each extra restock that day costs +25%, reset at
 * the daily restock).
 */
describe('the food delivery record', () => {
    const DAY = '2026-12-06';
    const delivered: FoodRestockRecord = {
        restock: 3,
        run: 1234,
        sold: { apple_red: 1 },
        told: true,
        day: DAY,
        ofDay: 2,
    };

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
        // A record from before the day was kept reads as no day, the day's first.
        expect(foodRestockOf(raw)).toEqual({ restock: 2, run: -7, sold: { apple_red: 1 }, told: false, day: '', ofDay: 1 });
        expect(foodRestockOf({ food: { ...delivered, day: 7, ofDay: 0 } })).toEqual({ ...delivered, day: '', ofDay: 1 });
        expect(foodRestockOf({ food: delivered })).toEqual(delivered);
    });

    it('starts a new delivery on each clear: nothing sold from it, not yet announced', () => {
        const first = withFoodRestock(undefined, 99, DAY);
        expect(first).toEqual({ restock: 1, run: 99, sold: {}, told: false, day: DAY, ofDay: 1 });
        expect(withFoodRestock(delivered, 5678, DAY)).toEqual({
            restock: 4,
            run: 5678,
            sold: {},
            told: false,
            day: DAY,
            ofDay: 3,
        });
    });

    it("counts a new day's deliveries from one again", () => {
        expect(withFoodRestock(delivered, 5678, '2026-12-07')).toMatchObject({ restock: 4, day: '2026-12-07', ofDay: 1 });
        expect(withFoodRestock({ ...delivered, day: '' }, 5678, DAY)).toMatchObject({ ofDay: 1 });
    });

    it('writes nothing when the same run is recorded twice', () => {
        expect(withFoodRestock(delivered, delivered.run, DAY)).toBe(delivered);
        expect(withFoodRestock(delivered, delivered.run, '2026-12-07')).toBe(delivered);
    });

    it("prices the day's first delivery at list, each later one that day 25% more, and resets next day", () => {
        const step = BALANCE.shopFoodRestock.priceStep;
        expect(step).toBe(0.25);
        const nth = (ofDay: number) => foodRestockPriceFactor({ ...delivered, ofDay }, DAY, step);
        expect([1, 2, 3, 4].map(nth)).toEqual([1, 1.25, 1.5, 1.75]);
        expect(foodRestockPriceFactor({ ...delivered, ofDay: 4 }, '2026-12-07', step)).toBe(1);
        expect(foodRestockPriceFactor({ ...delivered, day: '' }, '', step)).toBe(1);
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
});
