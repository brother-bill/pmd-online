import { BALANCE } from '../../config/balance.config';
import type { ShopKind } from '../../types/records/shop-sales';
import { isRecord } from '../util/is-record';

/**
 * Buying back what you sold by mistake (ticket #5802; owner, dec7 review
 * 2026-12-06: "Kecleon keeps the player's last 5 sold items until the next
 * daily restock; buy back at 2x the price he paid; shown as a 'Buy back'
 * tab").
 *
 * Every square counter remembers the last `BALANCE.shopBuyback.keep` copies
 * the player sold it on the game day, each with the Poké it paid (the
 * Haggler's bonus included). The counter's Buy back tab offers each one back
 * at `buybackPrice`, twice that, so a mistake can be undone and selling and
 * buying back is never a way to make Poké. A sixth sale pushes the oldest
 * off; a copy bought back leaves the list; a new day (the daily restock)
 * starts an empty list, the same rule as the counters' own sales ledger
 * (`shop-sales.ts`). A paid Refresh is not a restock and clears nothing.
 *
 * The record rides inside `pmdTownRecords.shopRefreshes` as its `buyback`
 * field, beside the food delivery: that field is an opaque object in the
 * schema, so this needed no schema bump, and it reaches the cloud save with
 * the rest of the town records. Nothing upstream checks its shape, so
 * `shopBuybackOf` reads it defensively.
 */
export interface ShopBuybackRecord {
    /** Game day key (`DailyCycleService`), e.g. `2026-12-07`. Any other day reads as nothing sold. */
    dateUtc: string;
    /** counter → the copies it bought from the player that day, oldest first. */
    sold: Partial<Record<ShopKind, ShopBuybackEntry[]>>;
}

/** One copy the player sold a counter. */
export interface ShopBuybackEntry {
    itemId: string;
    /** Poké the counter paid for it. */
    paid: number;
}

/** One cell of a Buy back tab: every kept copy of one item. */
export interface ShopBuybackRow {
    itemId: string;
    /** Kept copies of this item. */
    qty: number;
    /** What the next one costs to buy back: the newest copy's price. */
    price: number;
    /** What each copy costs, in the order they are bought back: the newest first. */
    prices: readonly number[];
}

const SHOP_KINDS: readonly ShopKind[] = ['items', 'tms', 'megas', 'wares'];

/** The `buyback` field of a stored `shopRefreshes` record, or undefined when there is none worth reading. */
export function shopBuybackOf(shopRefreshes: unknown): ShopBuybackRecord | undefined {
    if (!isRecord(shopRefreshes)) return undefined;
    const raw = shopRefreshes['buyback'];
    if (!isRecord(raw) || typeof raw['dateUtc'] !== 'string' || !isRecord(raw['sold'])) return undefined;
    const sold: ShopBuybackRecord['sold'] = {};
    for (const kind of SHOP_KINDS) {
        const entries = raw['sold'][kind];
        if (!Array.isArray(entries)) continue;
        sold[kind] = entries
            .filter(
                (entry): entry is ShopBuybackEntry =>
                    isRecord(entry) &&
                    typeof entry['itemId'] === 'string' &&
                    Number.isSafeInteger(entry['paid']) &&
                    (entry['paid'] as number) >= 0,
            )
            .map(({ itemId, paid }) => ({ itemId, paid }))
            .slice(-BALANCE.shopBuyback.keep);
    }
    return { dateUtc: raw['dateUtc'], sold };
}

/**
 * What one copy costs to buy back: `BALANCE.shopBuyback.markup` (2) times
 * what the counter paid for it, and never less than 1 Poké over that.
 */
export function buybackPrice(paid: number): number {
    return Math.max(Math.ceil(paid * BALANCE.shopBuyback.markup), paid + 1);
}

/**
 * The Buy back tab's cells for `kind` on `dayKey`: one per item, newest sale
 * first, carrying how many copies are kept and the price of the one a press
 * buys back (the newest).
 */
export function buybackRows(
    record: ShopBuybackRecord | undefined,
    dayKey: string,
    kind: ShopKind,
): ShopBuybackRow[] {
    if (!record || record.dateUtc !== dayKey) return [];
    const prices = new Map<string, number[]>();
    for (const { itemId, paid } of [...(record.sold[kind] ?? [])].reverse()) {
        prices.set(itemId, [...(prices.get(itemId) ?? []), buybackPrice(paid)]);
    }
    return [...prices].map(([itemId, each]) => ({ itemId, qty: each.length, price: each[0], prices: each }));
}

/**
 * The record after the player sold `kind`'s counter one copy of `itemId` for
 * `paid` Poké on `dayKey`, keeping only the last `BALANCE.shopBuyback.keep`
 * at that counter. A new day starts a fresh record. A sale dated BEFORE the
 * record's day (a dialog left open across midnight) is dropped rather than
 * allowed to wipe today's.
 */
export function withSaleToShop(
    record: ShopBuybackRecord | undefined,
    dayKey: string,
    kind: ShopKind,
    itemId: string,
    paid: number,
): ShopBuybackRecord | undefined {
    if (record && record.dateUtc > dayKey) return record;
    const base: ShopBuybackRecord = record && record.dateUtc === dayKey ? record : { dateUtc: dayKey, sold: {} };
    const entries = [...(base.sold[kind] ?? []), { itemId, paid: Math.max(0, Math.round(paid)) }];
    return {
        dateUtc: dayKey,
        sold: { ...base.sold, [kind]: entries.slice(-BALANCE.shopBuyback.keep) },
    };
}

/**
 * The record after the newest `copies` kept of `itemId` were bought back from
 * `kind`'s counter on `dayKey`. Unchanged when there are none that day.
 */
export function withBuyback(
    record: ShopBuybackRecord | undefined,
    dayKey: string,
    kind: ShopKind,
    itemId: string,
    copies = 1,
): ShopBuybackRecord | undefined {
    if (!record || record.dateUtc !== dayKey) return record;
    const entries = record.sold[kind] ?? [];
    const taken = new Set(entries.flatMap((entry, at) => (entry.itemId === itemId ? [at] : [])).slice(-copies));
    if (taken.size === 0) return record;
    return { ...record, sold: { ...record.sold, [kind]: entries.filter((_, at) => !taken.has(at)) } };
}
