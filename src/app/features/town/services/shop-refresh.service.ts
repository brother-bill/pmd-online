import { Injectable } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import type { ShopKind } from '../../../shared/types/records/shop-sales';

interface ShopRefreshRecord {
    dateUtc: string;
    counts: Partial<Record<ShopKind, number>>;
}

/**
 * Manages shop refresh state and cost calculation. Refreshes reset daily per
 * UTC date; each refresh costs more than the last via exponential scaling,
 * and `BALANCE.shopRefresh.maxRefreshesPerDay` caps them (doc 08 §3.1).
 *
 * The day is the CALLER's: the dialog passes `DailyCycleService`'s day key,
 * which is api-time's clock when it answers, so the counter, the roll and
 * the sales ledger (`shop-sales.ts`) all agree on which day it is — and a
 * device clock wound forward does not buy a fresh set of refreshes.
 *
 * State is stored in `pmdTownRecords.shopRefreshes` as an opaque field so the
 * server never reads it and shape changes cost nothing to ship.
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

    /**
     * Whether a refresh is allowed. Checks against the daily cap.
     */
    canRefresh(refreshCountSoFar: number): boolean {
        return refreshCountSoFar < BALANCE.shopRefresh.maxRefreshesPerDay;
    }

    /**
     * Get the current refresh count for a shop kind today.
     * Returns 0 if no refreshes have been recorded.
     */
    getRefreshCountToday(
        record: ShopRefreshRecord | undefined,
        kind: ShopKind,
        dayKey: string,
    ): number {
        if (!record) return 0;
        if (record.dateUtc !== dayKey) return 0;
        return record.counts[kind] ?? 0;
    }

    /**
     * Increment the refresh count for a shop kind. Called after a successful
     * refresh purchase. Returns the NEW record. A record for a LATER day than
     * `dayKey` (a dialog left open across midnight) is returned untouched
     * rather than rewound.
     */
    recordRefresh(
        record: ShopRefreshRecord | undefined,
        kind: ShopKind,
        dayKey: string,
    ): ShopRefreshRecord {
        if (record && record.dateUtc > dayKey) return record;
        if (!record || record.dateUtc !== dayKey) {
            return {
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
