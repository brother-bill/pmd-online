import { Injectable } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import type { ShopKind } from '../../../shared/types/records/shop-sales';
import type { FoodRestockRecord } from '../../../shared/lib/records/food-restock';
import type { ShopBuybackRecord } from '../../../shared/lib/records/shop-buyback';

interface ShopRefreshRecord {
    dateUtc: string;
    counts: Partial<Record<ShopKind, number>>;
    /** The food delivery after a clear (`food-restock.ts`): carried over a new day untouched. */
    food?: FoodRestockRecord;
    /** What the player sold each counter today (`shop-buyback.ts`): carries its own day, so kept untouched. */
    buyback?: ShopBuybackRecord;
}

/**
 * Manages shop refresh state and cost calculation. Refreshes reset every
 * game day (the caller's day key, below); each refresh costs more than the
 * last via exponential scaling, and `BALANCE.shopRefresh.maxRefreshesPerDay`
 * caps them (doc 08 §3.1).
 *
 * The day is the CALLER's: the dialog passes `DailyCycleService`'s day key,
 * which is api-time's clock when it answers, so the counter, the roll and
 * the sales ledger (`shop-sales.ts`) all agree on which day it is — and a
 * device clock wound forward does not buy a fresh set of refreshes.
 *
 * State is stored in `pmdTownRecords.shopRefreshes` as an opaque field so the
 * server never reads it and shape changes cost nothing to ship.
 *
 * Only the green and purple counters refresh. Sudowoodo's Wares are
 * api-time's day stock (`WaresStockService`, #4598): one list for every
 * player, which a device cannot re-roll, so every method here refuses
 * `'wares'`. The Mega counter always carries every stone, so a refresh there
 * would re-roll nothing; this service does not refuse it, and the dialog
 * draws no Refresh button for it.
 */
@Injectable({ providedIn: 'root' })
export class ShopRefreshService {
    /**
     * Calculate the Poké cost of a refresh given the number of refreshes
     * already taken today on this shop kind.
     *
     * Cost formula: baseCost × (multiplier ^ refreshCount).
     * Example: 100 × (1.5 ^ 0) = 100, then 150 — and the daily cap stops it there.
     */
    getCostForNextRefresh(refreshCountSoFar: number): number {
        const base = BALANCE.shopRefresh.baseCost;
        const multiplier = BALANCE.shopRefresh.costMultiplier;
        return Math.round(base * Math.pow(multiplier, refreshCountSoFar));
    }

    /** Whether this counter has a Refresh at all: never the Wares (the dialog also leaves the Megas out). */
    refreshable(kind: ShopKind): boolean {
        return kind !== 'wares';
    }

    /**
     * Whether a refresh is allowed: a counter that refreshes, under the
     * daily cap.
     */
    canRefresh(kind: ShopKind, refreshCountSoFar: number): boolean {
        return this.refreshable(kind) && refreshCountSoFar < BALANCE.shopRefresh.maxRefreshesPerDay;
    }

    /**
     * Get the current refresh count for a shop kind today.
     * Returns 0 if no refreshes have been recorded, and always for the Wares
     * (a count an older build recorded there re-rolls nothing).
     */
    getRefreshCountToday(
        record: ShopRefreshRecord | undefined,
        kind: ShopKind,
        dayKey: string,
    ): number {
        if (!record || !this.refreshable(kind)) return 0;
        if (record.dateUtc !== dayKey) return 0;
        return record.counts[kind] ?? 0;
    }

    /**
     * Increment the refresh count for a shop kind. Called after a successful
     * refresh purchase. Returns the NEW record. A record for a LATER day than
     * `dayKey` (a dialog left open across midnight) is returned untouched
     * rather than rewound. The Wares record nothing: the record comes back
     * as it was (an empty one for `dayKey` when there was none). A new day
     * drops yesterday's counts and keeps the food delivery, which follows
     * clears rather than days, and the buyback record, which dates itself.
     */
    recordRefresh(
        record: ShopRefreshRecord | undefined,
        kind: ShopKind,
        dayKey: string,
    ): ShopRefreshRecord {
        if (!this.refreshable(kind)) return record ?? { dateUtc: dayKey, counts: {} };
        if (record && record.dateUtc > dayKey) return record;
        if (!record || record.dateUtc !== dayKey) {
            return {
                ...(record?.food ? { food: record.food } : {}),
                ...(record?.buyback ? { buyback: record.buyback } : {}),
                dateUtc: dayKey,
                counts: { [kind]: 1 },
            };
        }
        const count = (record.counts[kind] ?? 0) + 1;
        return {
            ...record,
            counts: { ...record.counts, [kind]: count },
        };
    }
}
