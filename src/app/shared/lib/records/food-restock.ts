import { isRecord } from '../util/is-record';

/**
 * The Kecleon Mart's delivery after a dungeon clear (owner, 2026-12-04,
 * reshaped 2026-12-06 in the dec7 review).
 *
 * The green counter keeps its day roll and its paid refreshes
 * (`dailyShopStock`, `ShopRefreshService`). On top of that, every dungeon
 * clear brings a delivery of the essentials players were farming Tiny Woods
 * for, which replaces the previous one. What it holds is fixed,
 * `BALANCE.shopFoodRestock.rows` (2 Apples, 2 Oran Berries and 1 Elixir),
 * and `foodRestockStock` in `shop.config.ts` shelves it. Each further
 * delivery on the same game day is dearer (`foodRestockPriceFactor`: +25% a
 * step), and the price comes back down with the day's restock.
 *
 * The record rides inside `pmdTownRecords.shopRefreshes` as its `food` field.
 * That field is an opaque object in the schema, so adding this needed no
 * schema bump, and it reaches the cloud save with the rest of the town
 * records. Nothing upstream checks its shape, so `foodRestockOf` reads it
 * defensively. The delivery does not leave with the game day: it stays on
 * the shelf, less what was bought, until the next clear replaces it.
 */
export interface FoodRestockRecord {
    /** How many clears have brought a delivery on this save. */
    restock: number;
    /**
     * The run seed of the clear that brought the latest delivery. Recording
     * the same run twice is a no-op.
     */
    run: number;
    /** Copies of each item bought out of the latest delivery. */
    sold: Record<string, number>;
    /** True once the green counter has said what the latest delivery brought. */
    told: boolean;
    /**
     * The game day the latest delivery came in on (`gameDayKey`). Empty on a
     * record from before the day was kept, which is never today.
     */
    day: string;
    /** Which of that day's deliveries the latest one is: 1 for the day's first. */
    ofDay: number;
}

/** The `food` field of a stored `shopRefreshes` record, or undefined before the first clear. */
export function foodRestockOf(shopRefreshes: unknown): FoodRestockRecord | undefined {
    if (!isRecord(shopRefreshes)) return undefined;
    const food = shopRefreshes['food'];
    if (!isRecord(food)) return undefined;
    const { restock, run, sold, told, day, ofDay } = food;
    if (!Number.isSafeInteger(restock) || (restock as number) < 1) return undefined;
    if (!Number.isSafeInteger(run)) return undefined;
    const cleanSold: Record<string, number> = {};
    if (isRecord(sold)) {
        for (const [itemKey, count] of Object.entries(sold)) {
            if (Number.isSafeInteger(count) && (count as number) > 0) cleanSold[itemKey] = count as number;
        }
    }
    return {
        restock: restock as number,
        run: run as number,
        sold: cleanSold,
        told: told === true,
        day: typeof day === 'string' ? day : '',
        ofDay: Number.isSafeInteger(ofDay) && (ofDay as number) >= 1 ? (ofDay as number) : 1,
    };
}

/**
 * The record after a clear of run `runSeed` on game day `dayKey`: a new
 * delivery, nothing sold from it yet, not yet announced, counted among that
 * day's deliveries. The same record when `runSeed` already brought the
 * latest one (a clear recorded twice).
 */
export function withFoodRestock(
    record: FoodRestockRecord | undefined,
    runSeed: number,
    dayKey: string,
): FoodRestockRecord {
    if (record && record.run === runSeed) return record;
    const ofDay = record && dayKey !== '' && record.day === dayKey ? record.ofDay + 1 : 1;
    return { restock: (record?.restock ?? 0) + 1, run: runSeed, sold: {}, told: false, day: dayKey, ofDay };
}

/**
 * What the latest delivery's wares cost against their list price, on game
 * day `dayKey` (owner, 2026-12-06): the day's first delivery at list price,
 * each later one that day `BALANCE.shopFoodRestock.priceStep` dearer (1.25×,
 * 1.5×, 1.75×…). A delivery from an earlier day is back at list price: the
 * daily restock resets it.
 */
export function foodRestockPriceFactor(record: FoodRestockRecord, dayKey: string, priceStep: number): number {
    if (record.day === '' || record.day !== dayKey) return 1;
    return 1 + priceStep * (record.ofDay - 1);
}

/**
 * The record after `copies` of `itemKey` were bought from delivery number
 * `restock`. A sale from a delivery that a later clear has already replaced
 * (a dialog left open over a clear) is dropped.
 */
export function withFoodSale(
    record: FoodRestockRecord | undefined,
    restock: number,
    itemKey: string,
    copies = 1,
): FoodRestockRecord | undefined {
    if (!record || record.restock !== restock) return record;
    return { ...record, sold: { ...record.sold, [itemKey]: (record.sold[itemKey] ?? 0) + copies } };
}

/** The record with delivery number `restock` announced; unchanged for any other delivery. */
export function withFoodRestockTold(
    record: FoodRestockRecord | undefined,
    restock: number,
): FoodRestockRecord | undefined {
    if (!record || record.restock !== restock || record.told) return record;
    return { ...record, told: true };
}
