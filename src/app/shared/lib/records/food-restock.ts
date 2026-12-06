import { isRecord } from '../util/is-record';
import { mixSeed } from '../util/rng';

/**
 * The Kecleon Mart's food delivery after a dungeon clear (owner, 2026-12-04).
 *
 * The green counter keeps its day roll and its paid refreshes
 * (`dailyShopStock`, `ShopRefreshService`). On top of that, every dungeon
 * clear brings a small, free delivery of food (apples, Gummis, Berries) that
 * replaces the previous one. It is kept small on purpose, and some deliveries
 * bring nothing at all: the owner asked for food "very minimal" and said
 * "sometimes it can be a bad hit too". What a delivery holds is
 * `foodRestockStock` in `shop.config.ts`; its sizes are
 * `BALANCE.shopFoodRestock`.
 *
 * The record rides inside `pmdTownRecords.shopRefreshes` as its `food` field.
 * That field is an opaque object in the schema, so adding this needed no
 * schema bump, and it reaches the cloud save with the rest of the town
 * records. Nothing upstream checks its shape, so `foodRestockOf` reads it
 * defensively. The delivery does not follow the game day: it stays on the
 * shelf, less what was bought, until the next clear replaces it.
 */
export interface FoodRestockRecord {
    /** How many clears have brought a delivery on this save. */
    restock: number;
    /**
     * The run seed of the clear that brought the latest delivery. It seeds
     * that delivery's roll, and recording the same run twice is a no-op.
     */
    run: number;
    /** Copies of each item bought out of the latest delivery. */
    sold: Record<string, number>;
    /** True once the green counter has said what the latest delivery brought. */
    told: boolean;
}

/** The `food` field of a stored `shopRefreshes` record, or undefined before the first clear. */
export function foodRestockOf(shopRefreshes: unknown): FoodRestockRecord | undefined {
    if (!isRecord(shopRefreshes)) return undefined;
    const food = shopRefreshes['food'];
    if (!isRecord(food)) return undefined;
    const { restock, run, sold, told } = food;
    if (!Number.isSafeInteger(restock) || (restock as number) < 1) return undefined;
    if (!Number.isSafeInteger(run)) return undefined;
    const cleanSold: Record<string, number> = {};
    if (isRecord(sold)) {
        for (const [itemKey, count] of Object.entries(sold)) {
            if (Number.isSafeInteger(count) && (count as number) > 0) cleanSold[itemKey] = count as number;
        }
    }
    return { restock: restock as number, run: run as number, sold: cleanSold, told: told === true };
}

/**
 * The record after a clear of run `runSeed`: a new delivery, nothing sold
 * from it yet, not yet announced. The same record when `runSeed` already
 * brought the latest one (a clear recorded twice).
 */
export function withFoodRestock(record: FoodRestockRecord | undefined, runSeed: number): FoodRestockRecord {
    if (record && record.run === runSeed) return record;
    return { restock: (record?.restock ?? 0) + 1, run: runSeed, sold: {}, told: false };
}

/**
 * The record after one copy of `itemKey` was bought from delivery number
 * `restock`. A sale from a delivery that a later clear has already replaced
 * (a dialog left open over a clear) is dropped.
 */
export function withFoodSale(
    record: FoodRestockRecord | undefined,
    restock: number,
    itemKey: string,
): FoodRestockRecord | undefined {
    if (!record || record.restock !== restock) return record;
    return { ...record, sold: { ...record.sold, [itemKey]: (record.sold[itemKey] ?? 0) + 1 } };
}

/** The record with delivery number `restock` announced; unchanged for any other delivery. */
export function withFoodRestockTold(
    record: FoodRestockRecord | undefined,
    restock: number,
): FoodRestockRecord | undefined {
    if (!record || record.restock !== restock || record.told) return record;
    return { ...record, told: true };
}

/** The seed of the latest delivery's roll: the clear's run seed, mixed with the delivery's number. */
export function foodRestockSeed(record: FoodRestockRecord): number {
    return mixSeed(record.run, record.restock);
}
