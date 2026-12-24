import { Injectable, computed, inject, signal } from '@angular/core';
import { SaveService } from '../save/save.service';
import { ItemGrantService, type GrantResult } from '../grant/item-grant.service';
import { PendingGrantStore } from '../grant/pending-grant.store';
import { WardrobeOwnershipService } from '../wardrobe/wardrobe-ownership.service';
import { PIECE_HOME } from './piece-home';
import { CrashReportService } from '../crash-report/crash-report.service';
import type { PmdProfile, PmdTownRecords } from '../database/database.service';
import {
    CRAFT_TABLE_UPGRADES,
    RETIRED_STATION_LEVEL,
    craftLevelOf,
    craftTableLevelOf,
    getCraftRecipe,
    isCraftOffered,
    levelFromStations,
    starterCraftRecipeIds,
    upgradeLevelOf,
    type CraftRecipeDef,
    type CraftTableLevel,
} from '../../../shared/config/craft-recipes.config';
import { ACCESSORIES, isEarnedAccessory } from '../../../shared/config/accessories.config';
import { craftability, craftCounts, spendPlan, type Craftability } from '../../../shared/lib/craft-resolver/craft-resolver';
import { recipesTaughtBy } from '../../../shared/lib/craft-resolver/craft-teaching';
import { highestTierReached } from '../../../shared/lib/rank/rank-rewards';
import { craftingRecordOf, learnRecipes } from '../../../shared/lib/records/crafting-records';
import { isFurniturePlaced, ownedCopies } from '../../../shared/lib/save-repair/transfer-recovery';

/**
 * Why a craft wrote nothing.
 * - `unknown`   — no such recipe in this build, or its accessory is not an
 *                 earned catalogue piece (nothing could be delivered).
 * - `not-known` — the player has not learned it.
 * - `short`     — an input or a tool is missing; `craftability` says which.
 * - `owned`     — an accessory recipe whose piece is already in the wardrobe,
 *                 or a table upgrade already made.
 * - `level`     — the Crafting Table is not upgraded far enough.
 * - `home-full` — the home keeps no more kinds of furniture, and this is a new one.
 */
export type CraftRefusal = 'unknown' | 'not-known' | 'short' | 'owned' | 'level' | 'home-full';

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
 * - `level`     — the Crafting Table is one level higher.
 * - `home`      — a piece of the art packs, now at home.
 */
export type CraftDelivery = 'bag' | 'storage' | 'owed' | 'declined' | 'delivered' | 'wardrobe' | 'level' | 'home';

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
 *    through `WardrobeOwnershipService.grant`; a piece of the art packs
 *    through `PIECE_HOME`.
 *
 * The output is owed BEFORE the inputs leave. The spend's `record` hook
 * writes the ledger row (or owns the accessory, or takes the piece home) after the re-check and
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
    private readonly pieceHome = inject(PIECE_HOME);
    private readonly crashReports = inject(CrashReportService);

    /** `townRecords.crafting.known` as last read or written. */
    private readonly stored = signal<readonly string[]>([]);

    /**
     * Every recipe this player knows: the starter set plus what the save
     * records. Ids from a newer build stay in it (the record keeps them);
     * whatever shows recipes filters through the table.
     */
    readonly known = computed<ReadonlySet<string>>(() => new Set([...starterCraftRecipeIds(), ...this.stored()]));

    /** How far this player's Crafting Table is upgraded. One level, for every table they stand at. */
    readonly level = computed<CraftTableLevel>(() => craftTableLevelOf(this.known()));

    async load(): Promise<ReadonlySet<string>> {
        this.adopt(await this.save.getTownRecords());
        await this.creditRetiredStations();
        return this.known();
    }

    /**
     * A player who owns a station the table took over (in the bag, in
     * storage or placed) has the level it is worth, for free and for good, so
     * it stays when the station goes. Writes only when it raises the level.
     */
    private async creditRetiredStations(): Promise<void> {
        if (this.level() === 3) return;
        const [bag, storage, home] = await Promise.all([this.save.getBag({ converted: true }), this.save.getStorage({ converted: true }), this.save.getHome()]);
        const stock = [...bag, ...storage];
        const owned = Object.keys(RETIRED_STATION_LEVEL).filter(
            id => ownedCopies(id, stock) > 0 || isFurniturePlaced(home.rooms, id),
        );
        const level = levelFromStations(owned);
        if (level > this.level()) await this.remember(upgradesUpTo(level));
    }

    /**
     * Learn recipes (a scroll, a prize). Ids this build's table does not have
     * are ignored, and an id already known writes nothing. Returns the ids
     * that were NEW.
     */
    async learn(ids: readonly string[]): Promise<string[]> {
        return this.remember(ids.filter(id => getCraftRecipe(id) !== undefined));
    }

    /** Add ids to the known set in the save. Returns the ones that were new. */
    private async remember(ids: readonly string[]): Promise<string[]> {
        const fresh = await this.save.mutateTownRecords(current => {
            const before = craftingRecordOf(current.crafting);
            const after = learnRecipes(before, ids);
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
        if (!recipe || !isCraftOffered(recipe)) return Promise.resolve({ ok: false, reason: 'unknown' });
        return this.craftRecipe(recipe, opts);
    }

    /**
     * Craft one recipe row. `craft` is this plus the table lookup; a row the
     * table does not hold yet (an accessory recipe, before doc 53 §10's rows
     * land) can be crafted through here directly.
     */
    async craftRecipe(recipe: CraftRecipeDef, opts: CraftOptions = {}): Promise<CraftResult> {
        const accessory = recipe.output.kind === 'accessory';
        const ware = recipe.output.kind === 'ware';
        const upgradesTo = upgradeLevelOf(recipe);
        if (accessory && !isEarnedPiece(recipe.output.id)) return { ok: false, reason: 'unknown', recipe };
        const count = accessory || upgradesTo ? 1 : Math.max(1, Math.floor(opts.count ?? 1));

        const [records, bag, storage] = await Promise.all([
            this.save.getTownRecords(),
            this.save.getBag(),
            this.save.getStorage(),
        ]);
        this.adopt(records);
        if (upgradesTo && this.level() >= upgradesTo) return { ok: false, reason: 'owned', recipe };
        // An upgrade needs the level just below it; a recipe, its own.
        if (this.level() < (upgradesTo ? upgradesTo - 1 : craftLevelOf(recipe))) return { ok: false, reason: 'level', recipe };
        const check = craftability(recipe, craftCounts(bag, storage), this.knownFor(recipe), count);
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
        let homeFull = false;
        const spent = await this.save.spendItems(plan, {
            record: upgradesTo
                ? async () => {
                      ownedAlready = (await this.remember([recipe.id])).length === 0;
                      return !ownedAlready;
                  }
                : accessory
                ? async () => {
                      // A second craft of the same piece can pass the check
                      // above while this one is in the queue; only the one
                      // that actually adds it pays.
                      ownedAlready = (await this.wardrobe.grant([recipe.output.id])).length === 0;
                      return !ownedAlready;
                  }
                : ware
                ? async () => {
                      homeFull = !(await this.pieceHome.addPieces(recipe.output.id, recipe.output.qty * count));
                      return !homeFull;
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
            if (homeFull) return { ok: false, reason: 'home-full', recipe };
            // The stock moved between the read and the spend (a sale, a
            // deposit): report what is short now.
            return { ok: false, reason: 'short', recipe, craftability: await this.recheck(recipe, count) };
        }
        if (upgradesTo) return { ok: true, recipe, delivery: 'level', count };
        if (accessory) return { ok: true, recipe, delivery: 'wardrobe', count };
        if (ware) return { ok: true, recipe, delivery: 'home', count };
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
        return craftability(recipe, craftCounts(bag, storage), this.knownFor(recipe), count);
    }

    /** What `craftability` should count as known. An upgrade's id joins the known set by being MADE, so it always counts. */
    private knownFor(recipe: CraftRecipeDef): ReadonlySet<string> {
        return upgradeLevelOf(recipe) ? new Set([recipe.id]) : this.known();
    }

    private adopt(records: PmdTownRecords): void {
        this.stored.set(craftingRecordOf(records.crafting).known);
    }
}

/** The upgrade ids a table of this level has behind it. */
function upgradesUpTo(level: CraftTableLevel): string[] {
    return CRAFT_TABLE_UPGRADES.slice(0, level - 1).map(upgrade => upgrade.id);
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
