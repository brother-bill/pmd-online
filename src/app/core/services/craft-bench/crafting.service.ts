import { Injectable, computed, inject, signal } from '@angular/core';
import { SaveService } from '../save/save.service';
import { ItemGrantService, type GrantResult } from '../grant/item-grant.service';
import { PendingGrantStore } from '../grant/pending-grant.store';
import { WardrobeOwnershipService } from '../wardrobe/wardrobe-ownership.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import type { PmdProfile, PmdTownRecords } from '../database/database.service';
import {
    getCraftRecipe,
    starterCraftRecipeIds,
    type CraftRecipeDef,
} from '../../../shared/config/craft-recipes.config';
import { ACCESSORIES, isEarnedAccessory } from '../../../shared/config/accessories.config';
import { craftability, craftCounts, spendPlan, type Craftability } from '../../../shared/lib/craft-resolver/craft-resolver';
import { recipesTaughtBy } from '../../../shared/lib/craft-resolver/craft-teaching';
import { highestTierReached } from '../../../shared/lib/rank/rank-rewards';
import { craftingRecordOf, learnRecipes } from '../../../shared/lib/records/crafting-records';

/**
 * Why a craft wrote nothing.
 * - `unknown`   — no such recipe in this build, or its accessory is not an
 *                 earned catalogue piece (nothing could be delivered).
 * - `not-known` — the player has not learned it.
 * - `short`     — an input or a tool is missing; `craftability` says which.
 * - `owned`     — an accessory recipe whose piece is already in the wardrobe.
 */
export type CraftRefusal = 'unknown' | 'not-known' | 'short' | 'owned';

/**
 * Where a crafted output went.
 * - `bag` / `storage` — placed through the grant ledger (a full bag falls
 *   back to storage there).
 * - `owed`      — no room on either side, or the delivery write failed after
 *   the inputs were spent. The ledger row is queued, so the next drain (hub
 *   entry) hands it over.
 * - `declined`  — an interactive craft whose make-room panel was answered
 *   "leave it behind".
 * - `delivered` — the ledger says another caller (a drain) already placed it.
 * - `wardrobe`  — an accessory, now owned.
 */
export type CraftDelivery = 'bag' | 'storage' | 'owed' | 'declined' | 'delivered' | 'wardrobe';

export type CraftResult =
    /** `count` crafts went through, so `count × output.qty` copies were made. */
    | { ok: true; recipe: CraftRecipeDef; delivery: CraftDelivery; count: number }
    | { ok: false; reason: CraftRefusal; recipe?: CraftRecipeDef; craftability?: Craftability };

export interface CraftOptions {
    /**
     * May an item delivery with no room open the make-room panel? Default
     * false. The crafting dialog passes true (doc 53 §3.4: it is a safe place
     * for a modal); anything else leaves the output owed for the drain.
     */
    interactive?: boolean;
    /**
     * How many crafts in one go (doc 53 §15). Default 1; a whole number of at
     * least one, and always 1 for a Wardrobe piece. The batch is ONE spend
     * and ONE owed row of `count × output.qty`, so it lands whole or not at
     * all: a batch is never half paid.
     */
    count?: number;
}

/** The grant id a craft's output is owed under: one per craft, never reused. */
export function craftGrantId(recipeId: string, nonce: string): string {
    return `craft:${recipeId}:${nonce}`;
}

const STARTER_IDS: readonly string[] = starterCraftRecipeIds();

/**
 * Crafting (doc 53 §3): which recipes this player knows, and the craft
 * itself. Personal, like the bag it spends from — nothing a peer sends
 * reaches this service.
 *
 * A craft is three steps, `YardPrizeService.buy`'s pay-then-deliver:
 *
 * 1. **Check** — re-read the known set, the bag and storage, and ask the
 *    resolver (`craft-resolver.ts`). A refusal writes nothing.
 * 2. **Pay** — `SaveService.spendItems`, one queued write over bag and
 *    storage that re-checks the plan against its own read.
 * 3. **Deliver** — an item or furniture output through
 *    `ItemGrantService.grant` under `craft:<recipe>:<nonce>`; an accessory
 *    through `WardrobeOwnershipService.grant`.
 *
 * The output is owed BEFORE the inputs leave. The spend's `record` hook
 * writes the ledger row (or owns the accessory) after the re-check and
 * before the first removal, so a tab that dies anywhere past that point
 * still finds the output owed on the next drain. Doc 53 §3.4 first chose the
 * other order (a crash costs one craft's inputs); this ticket ruled that the
 * output must never be lost. The one crash window left is between that row
 * and the last removal, and it errs toward the player: the output is owed
 * and some inputs may still be in the bag.
 */
@Injectable({ providedIn: 'root' })
export class CraftingService {
    private readonly save = inject(SaveService);
    private readonly grants = inject(ItemGrantService);
    private readonly ledger = inject(PendingGrantStore);
    private readonly wardrobe = inject(WardrobeOwnershipService);
    private readonly crashReports = inject(CrashReportService);

    /** `townRecords.crafting.known` as last read or written. */
    private readonly stored = signal<readonly string[]>([]);

    /**
     * Every recipe this player knows: the starter set plus what the save
     * records. Ids from a newer build stay in it (the record keeps them);
     * whatever shows recipes filters through the table.
     */
    readonly known = computed<ReadonlySet<string>>(() => new Set([...STARTER_IDS, ...this.stored()]));

    async load(): Promise<ReadonlySet<string>> {
        this.adopt(await this.save.getTownRecords());
        return this.known();
    }

    /**
     * Learn recipes (a scroll, a prize). Ids this build's table does not have
     * are ignored, and an id already known writes nothing. Returns the ids
     * that were NEW.
     */
    async learn(ids: readonly string[]): Promise<string[]> {
        const real = ids.filter(id => getCraftRecipe(id) !== undefined);
        const fresh = await this.save.mutateTownRecords(current => {
            const before = craftingRecordOf(current.crafting);
            const after = learnRecipes(before, real);
            const added = after.known.filter(id => !before.known.includes(id));
            return { patch: after === before ? {} : { crafting: after }, result: { known: after.known, added } };
        });
        this.stored.set(fresh.known);
        return fresh.added;
    }

    /**
     * Learn every recipe the story and the rank ladder have taught this save
     * (doc 53 §15), and return the ids that were NEW. Idempotent, and it reads
     * the whole save each time, so one that passed a beat or a rank before the
     * recipe existed gets it too.
     */
    async learnTaught(): Promise<string[]> {
        const profile = await this.save.getProfile();
        return this.learn(recipesTaughtBy({
            beats: playedBeats(profile),
            rankTier: highestTierReached(profile.rankPoints, profile.storyFlags),
        }));
    }

    /** Craft a recipe from the table by id. */
    craft(recipeId: string, opts: CraftOptions = {}): Promise<CraftResult> {
        const recipe = getCraftRecipe(recipeId);
        if (!recipe) return Promise.resolve({ ok: false, reason: 'unknown' });
        return this.craftRecipe(recipe, opts);
    }

    /**
     * Craft one recipe row. `craft` is this plus the table lookup; a row the
     * table does not hold yet (an accessory recipe, before doc 53 §10's rows
     * land) can be crafted through here directly.
     */
    async craftRecipe(recipe: CraftRecipeDef, opts: CraftOptions = {}): Promise<CraftResult> {
        const accessory = recipe.output.kind === 'accessory';
        if (accessory && !isEarnedPiece(recipe.output.id)) return { ok: false, reason: 'unknown', recipe };
        const count = accessory ? 1 : Math.max(1, Math.floor(opts.count ?? 1));

        const [records, bag, storage] = await Promise.all([
            this.save.getTownRecords(),
            this.save.getBag(),
            this.save.getStorage(),
        ]);
        this.adopt(records);
        const check = craftability(recipe, craftCounts(bag, storage), this.known(), count);
        if (!check.ok) {
            return { ok: false, reason: check.unknown ? 'not-known' : 'short', recipe, craftability: check };
        }
        if (accessory && (await this.wardrobe.load()).has(recipe.output.id)) {
            return { ok: false, reason: 'owned', recipe };
        }
        // `check.ok` means every input is covered, so the plan exists; the
        // guard is for the type, and refuses rather than spending a partial.
        const plan = spendPlan(recipe, bag, storage, count);
        if (!plan) return { ok: false, reason: 'short', recipe, craftability: check };

        const grantId = craftGrantId(recipe.id, globalThis.crypto.randomUUID());
        let ownedAlready = false;
        const spent = await this.save.spendItems(plan, {
            record: accessory
                ? async () => {
                      // A second craft of the same piece can pass the check
                      // above while this one is in the queue; only the one
                      // that actually adds it pays.
                      ownedAlready = (await this.wardrobe.grant([recipe.output.id])).length === 0;
                      return !ownedAlready;
                  }
                : async () =>
                      (await this.ledger.enqueue({
                          id: grantId,
                          itemId: recipe.output.id,
                          qty: recipe.output.qty * count,
                          source: 'craft',
                      })) === 'queued',
        });
        if (!spent) {
            if (ownedAlready) return { ok: false, reason: 'owned', recipe };
            // The stock moved between the read and the spend (a sale, a
            // deposit): report what is short now.
            return { ok: false, reason: 'short', recipe, craftability: await this.recheck(recipe, count) };
        }
        if (accessory) return { ok: true, recipe, delivery: 'wardrobe', count };
        return { ok: true, recipe, delivery: await this.deliver(recipe, grantId, count, opts), count };
    }

    /**
     * Hand over an output whose ledger row is already queued. A failure here
     * loses nothing — the row stays owed for the next drain — so it is
     * reported and answered as `owed` rather than thrown at a player whose
     * inputs have already gone.
     */
    private async deliver(recipe: CraftRecipeDef, grantId: string, count: number, opts: CraftOptions): Promise<CraftDelivery> {
        let placed: GrantResult;
        try {
            placed = await this.grants.grant({
                id: grantId,
                itemId: recipe.output.id,
                qty: recipe.output.qty * count,
                source: 'craft',
                interactive: opts.interactive ?? false,
            });
        } catch (error) {
            this.crashReports.reportRejection('crafting')(error);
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

    private async recheck(recipe: CraftRecipeDef, count: number): Promise<Craftability> {
        const [bag, storage] = await Promise.all([this.save.getBag(), this.save.getStorage()]);
        return craftability(recipe, craftCounts(bag, storage), this.known(), count);
    }

    private adopt(records: PmdTownRecords): void {
        this.stored.set(craftingRecordOf(records.crafting).known);
    }
}

/**
 * The beats a save has played, without the `spine.` storage prefix. The same
 * read as `buildGateSnapshot`, which belongs to the story feature and so
 * cannot be imported from here.
 */
function playedBeats(profile: PmdProfile): ReadonlySet<string> {
    return new Set(
        Object.entries(profile.story?.beats ?? {})
            .filter(([, done]) => done === true)
            .map(([key]) => (key.startsWith('spine.') ? key.slice('spine.'.length) : key)),
    );
}

function isEarnedPiece(id: string): boolean {
    const def = ACCESSORIES.find(piece => piece.id === id);
    return def !== undefined && isEarnedAccessory(def);
}
