import { Injectable, inject } from '@angular/core';
import { SaveService } from '../../../../core/services/save/save.service';
import { ItemGrantService, type GrantResult } from '../../../../core/services/grant/item-grant.service';
import { PendingGrantStore } from '../../../../core/services/grant/pending-grant.store';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { findSwap, swapPlan, type SwapRecipe, type SwapShortfall } from '../../lib/swap-shop/swap-shop';

/**
 * Why a swap wrote nothing.
 * - `unknown` — no offered swap gives that item in this build (`findSwap`).
 * - `short` / `picks` — `swapPlan`'s refusals: an input not held, or an
 *   any-five swap's picks that are not five exclusive items.
 */
export type SwapRefusal = 'unknown' | SwapShortfall;

/**
 * Where a swapped item went: the crafting bench's words
 * (`CraftDelivery`, minus the Wardrobe), since it is the same delivery.
 */
export type SwapDelivery = 'bag' | 'storage' | 'owed' | 'declined' | 'delivered';

export type SwapResult =
    | { ok: true; recipe: SwapRecipe; delivery: SwapDelivery }
    | { ok: false; reason: SwapRefusal; recipe?: SwapRecipe; missing?: readonly string[] };

export interface SwapOptions {
    /**
     * An any-five swap's payment: five bag ids, one per copy. A named swap
     * ignores it.
     */
    picks?: readonly string[];
    /**
     * May a delivery with no room open the make-room panel? Default false;
     * the counter passes true (a safe place for a modal, as the bench is).
     */
    interactive?: boolean;
}

/** The grant id a swap's item is owed under: one per swap, never reused. */
export function swapGrantId(outputId: string, nonce: string): string {
    return `swap:${outputId}:${nonce}`;
}

/**
 * Croagunk's Swap Shop (doc 88 §5, §8 EX-2): one swap, paid from the bag and
 * storage and handed over. Personal, like the bag it spends from: nothing a
 * peer sends reaches it.
 *
 * The same three steps as `CraftingService.craftRecipe`, so the same
 * guarantee:
 *
 * 1. **Check**: re-read the bag and storage and ask `swapPlan`. A refusal
 *    writes nothing.
 * 2. **Pay**: `SaveService.spendItems`, one queued write that re-checks the
 *    plan against its own read.
 * 3. **Deliver**: `ItemGrantService.grant` under `swap:<item>:<nonce>`.
 *
 * The item is owed BEFORE the inputs leave (the spend's `record` hook queues
 * the ledger row after the re-check and before the first removal), so a tab
 * that dies mid-swap finds it owed on the next drain, never lost.
 */
@Injectable({ providedIn: 'root' })
export class SwapShopService {
    private readonly save = inject(SaveService);
    private readonly grants = inject(ItemGrantService);
    private readonly ledger = inject(PendingGrantStore);
    private readonly crashReports = inject(CrashReportService);

    /** Swap for the offered item `outputId`. */
    async swap(outputId: string, opts: SwapOptions = {}): Promise<SwapResult> {
        const recipe = findSwap(outputId);
        if (!recipe) return { ok: false, reason: 'unknown' };

        const [bag, storage] = await Promise.all([this.save.getBag(), this.save.getStorage()]);
        const plan = swapPlan(recipe, bag, storage, opts.picks);
        if (!plan.ok) return { ok: false, reason: plan.reason, recipe, missing: plan.missing };

        const grantId = swapGrantId(recipe.outputId, globalThis.crypto.randomUUID());
        const spent = await this.save.spendItems(plan.steps, {
            record: async () =>
                (await this.ledger.enqueue({ id: grantId, itemId: recipe.outputId, qty: 1, source: 'swap' })) ===
                'queued',
        });
        if (!spent) {
            // The stock moved between the read and the spend (a deposit, a
            // second swap): say what is short now.
            const [bagNow, storageNow] = await Promise.all([this.save.getBag(), this.save.getStorage()]);
            const now = swapPlan(recipe, bagNow, storageNow, opts.picks);
            return { ok: false, reason: now.ok ? 'short' : now.reason, recipe, missing: now.ok ? [] : now.missing };
        }
        return { ok: true, recipe, delivery: await this.deliver(recipe, grantId, opts) };
    }

    /**
     * Hand over an item whose ledger row is already queued. A failure here
     * loses nothing (the row stays owed for the next drain), so it is
     * reported and answered as `owed`.
     */
    private async deliver(recipe: SwapRecipe, grantId: string, opts: SwapOptions): Promise<SwapDelivery> {
        let placed: GrantResult;
        try {
            placed = await this.grants.grant({
                id: grantId,
                itemId: recipe.outputId,
                qty: 1,
                source: 'swap',
                interactive: opts.interactive ?? false,
            });
        } catch (error) {
            this.crashReports.reportRejection('swap-shop')(error);
            return 'owed';
        }
        switch (placed) {
            case 'bag':
            case 'storage':
            case 'declined':
                return placed;
            case 'already-granted':
                return 'delivered';
            case 'pending':
                return 'owed';
        }
    }
}
