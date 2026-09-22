import { Injectable } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import type { ShopKind } from '../../../shared/config/shop.config';

interface ShopRefreshRecord {
    dateUtc: string;
    counts: Partial<Record<ShopKind, number>>;
}

/**
 * Manages shop refresh state and cost calculation. Refreshes reset daily per
 * UTC date; each refresh costs more than the last via exponential scaling
 * to naturally cap abuse (doc 08 §3.1).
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
     * Example: 100 × (1.5 ^ 0) = 100, then 150, then 225, then 337, then 506.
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
    getRefreshCountToday(record: ShopRefreshRecord | undefined, kind: ShopKind): number {
        if (!record) return 0;
        const today = this.getTodayUtc();
        if (record.dateUtc !== today) return 0;
        return record.counts[kind] ?? 0;
    }

    /**
     * Increment the refresh count for a shop kind. Called after a successful
     * refresh purchase. Returns the NEW refresh count.
     */
    recordRefresh(record: ShopRefreshRecord | undefined, kind: ShopKind): ShopRefreshRecord {
        const today = this.getTodayUtc();
        if (!record || record.dateUtc !== today) {
            return {
                dateUtc: today,
                counts: { [kind]: 1 },
            };
        }
        const count = (record.counts[kind] ?? 0) + 1;
        return {
            ...record,
            counts: { ...record.counts, [kind]: count },
        };
    }

    private getTodayUtc(): string {
        return new Date().toISOString().slice(0, 10);
    }
}
