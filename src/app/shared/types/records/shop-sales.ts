/**
 * What the Kecleon counters have SOLD today (owner playtest, 2026-09-27).
 *
 * The daily stock is a pure seeded roll (`dailyShopStock`), so without a
 * record of what left the shelf every reopen of the dialog rolled the full
 * quantities again, and closing and reopening restocked the counter for
 * free. This is that record: one game day, per counter, per refresh index,
 * item → copies sold.
 *
 * Stored in `pmdTownRecords.shopSales`, beside `shopRefreshes`, as an opaque
 * object — so it rides the cloud save with the rest of the town records and
 * `shopSalesRecordOf` is the only thing that has to trust its shape.
 *
 * Only ONE day is ever kept: a sale on a new day replaces the record, which
 * is the pruning. A write for a day OLDER than the record's (a dialog left
 * open across midnight) is dropped rather than allowed to wipe today's.
 */
export interface ShopSalesRecord {
    /** Game day key, e.g. `2026-09-27`. Any other day reads as nothing sold. */
    dateUtc: string;
    /**
     * counter → refresh index (`'0'` is the morning roll) → item id → copies
     * sold. Per index so a sale is recorded against the roll it came from.
     */
    sold: Partial<Record<ShopKind, Record<string, Record<string, number>>>>;
}

/**
 * The shop brothers split the counter like the original game: green
 * Kecleon sells consumables/held items, purple Kecleon sells TMs.
 *
 * 'wares' (doc 22 §5.2) is the fourth counter — the cousin, who has
 * opinions about that — and sells home furniture. Its swatch catalogue is
 * NOT part of the daily roll; see `unlockedSwatches`.
 */
export type ShopKind = 'items' | 'tms' | 'megas' | 'wares';
