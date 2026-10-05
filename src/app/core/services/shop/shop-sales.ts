import type { ShopKind, ShopStockEntry } from '../../../shared/config/shop.config';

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

const SHOP_KINDS: readonly ShopKind[] = ['items', 'tms', 'megas', 'wares'];

/**
 * The stored value, made safe to read. The field is opaque to RxDB and comes
 * back from a cloud restore verbatim, so anything malformed reads as "nothing
 * sold" rather than as a NaN on a shelf.
 */
export function shopSalesRecordOf(raw: unknown): ShopSalesRecord | undefined {
    if (!raw || typeof raw !== 'object') return undefined;
    const { dateUtc, sold } = raw as { dateUtc?: unknown; sold?: unknown };
    if (typeof dateUtc !== 'string' || !sold || typeof sold !== 'object') return undefined;
    const clean: ShopSalesRecord['sold'] = {};
    for (const kind of SHOP_KINDS) {
        const rolls = (sold as Record<string, unknown>)[kind];
        if (!rolls || typeof rolls !== 'object') continue;
        const cleanRolls: Record<string, Record<string, number>> = {};
        for (const [index, items] of Object.entries(rolls as Record<string, unknown>)) {
            if (!/^\d+$/.test(index) || !items || typeof items !== 'object') continue;
            const cleanItems: Record<string, number> = {};
            for (const [itemKey, count] of Object.entries(items as Record<string, unknown>)) {
                if (typeof count === 'number' && Number.isInteger(count) && count > 0) {
                    cleanItems[itemKey] = count;
                }
            }
            cleanRolls[index] = cleanItems;
        }
        clean[kind] = cleanRolls;
    }
    return { dateUtc, sold: clean };
}

/**
 * Copies of each item this counter has sold on `dayKey`, across every roll up
 * to and including `refreshIndex`.
 *
 * Cumulative on purpose: a paid refresh brings NEW wares, not a second helping
 * of the ones already bought. If the morning roll had three Reviver Seeds and
 * the player took them all, a refresh that rolls Reviver Seed ×2 shows it
 * sold out — otherwise a refresh would be a restock of whatever you wanted
 * most, which is the loop the owner asked to close.
 */
export function soldThrough(
    record: ShopSalesRecord | undefined,
    dayKey: string,
    kind: ShopKind,
    refreshIndex: number,
): Record<string, number> {
    const totals: Record<string, number> = {};
    if (!record || record.dateUtc !== dayKey) return totals;
    for (const [index, items] of Object.entries(record.sold[kind] ?? {})) {
        if (Number(index) > refreshIndex) continue;
        for (const [itemKey, count] of Object.entries(items)) {
            totals[itemKey] = (totals[itemKey] ?? 0) + count;
        }
    }
    return totals;
}

/**
 * The shelf as the player finds it: the roll less what was sold. A sold-out
 * row stays ON the shelf at zero — the counter says "Sold out" rather than
 * the ware vanishing — and a row never goes below zero.
 */
export function withSalesApplied(
    stock: readonly ShopStockEntry[],
    sold: Readonly<Record<string, number>>,
): ShopStockEntry[] {
    return stock.map(entry => {
        const gone = sold[entry.itemKey] ?? 0;
        return gone > 0 ? { ...entry, qty: Math.max(0, entry.qty - gone) } : entry;
    });
}

/**
 * The record after one more copy of `itemKey` left `kind`'s counter on
 * `dayKey`, in roll `refreshIndex`. A new day starts a fresh record — the
 * old day's entries are dropped, not kept alongside.
 */
export function recordShopSale(
    record: ShopSalesRecord | undefined,
    dayKey: string,
    kind: ShopKind,
    refreshIndex: number,
    itemKey: string,
    copies = 1,
): ShopSalesRecord {
    if (record && record.dateUtc > dayKey) return record;
    const base: ShopSalesRecord =
        record && record.dateUtc === dayKey ? record : { dateUtc: dayKey, sold: {} };
    const rolls = base.sold[kind] ?? {};
    const index = String(refreshIndex);
    const items = rolls[index] ?? {};
    return {
        dateUtc: dayKey,
        sold: {
            ...base.sold,
            [kind]: {
                ...rolls,
                [index]: { ...items, [itemKey]: (items[itemKey] ?? 0) + copies },
            },
        },
    };
}
