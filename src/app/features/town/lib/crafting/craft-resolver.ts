import type { CraftRecipeDef } from '../../../../shared/config/craft-recipes.config';

/**
 * Recipes as a craft sees them (doc 53 §3.4): can this player make this
 * recipe now, and which copies does it spend. Pure: no Angular, no RxDB.
 * The service re-reads the bag and storage, asks these two questions, and
 * then writes exactly the plan it was given.
 *
 * Which copies count as "have":
 * - a bag copy unless it is stuck. A sticky copy "can't be used, thrown,
 *   given, dropped or sold" (doc 30 §1.4), and spending it at a bench would
 *   be the loophole that makes the trap free;
 * - every storage copy, locked ones included. Locked copies are
 *   withdraw-only, and spending is a withdrawal.
 *
 * Tools are counted the same way (a stuck Hammer is not usable either), and
 * they are never part of a spend plan.
 */

/** A bag row as the save holds it: `stickyQty` of the `qty` copies are stuck. */
export interface CraftBagRow {
    itemId: string;
    qty: number;
    stickyQty?: number;
}

/** A storage row as the save holds it: `qty` free copies, plus `lockedQty` withdraw-only ones. */
export interface CraftStorageRow {
    itemId: string;
    qty: number;
    lockedQty?: number;
}

function looseInBag(row: CraftBagRow): number {
    const qty = Math.max(0, row.qty);
    return qty - Math.min(Math.max(0, row.stickyQty ?? 0), qty);
}

function freeInStorage(row: CraftStorageRow): number {
    return Math.max(0, row.qty);
}

function lockedInStorage(row: CraftStorageRow): number {
    return Math.max(0, row.lockedQty ?? 0);
}

/** Usable copies of every item across the bag and storage — what `craftability` reads. */
export function craftCounts(
    bag: readonly CraftBagRow[],
    storage: readonly CraftStorageRow[],
): Map<string, number> {
    const counts = new Map<string, number>();
    const add = (itemId: string, qty: number): void => {
        if (qty > 0) counts.set(itemId, (counts.get(itemId) ?? 0) + qty);
    };
    for (const row of bag) add(row.itemId, looseInBag(row));
    for (const row of storage) add(row.itemId, freeInStorage(row) + lockedInStorage(row));
    return counts;
}

/** A recipe's inputs, one entry per item id, in recipe order. */
export function recipeNeeds(recipe: CraftRecipeDef): Map<string, number> {
    const needs = new Map<string, number>();
    for (const input of recipe.inputs) needs.set(input.itemId, (needs.get(input.itemId) ?? 0) + input.qty);
    return needs;
}

export interface MissingInput {
    itemId: string;
    need: number;
    have: number;
}

export interface Craftability {
    /** Known, every tool owned and every input on hand. */
    ok: boolean;
    /** The player has not learned this recipe. */
    unknown: boolean;
    /** Inputs short of what the recipe spends, in recipe order. */
    missingInputs: MissingInput[];
    /** Tools not owned, in recipe order. */
    missingTools: string[];
}

/**
 * Everything standing between the player and this recipe. Each reason is
 * reported, not only the first, so the dialog can show an unknown recipe's
 * shortfall too.
 */
export function craftability(
    recipe: CraftRecipeDef,
    counts: ReadonlyMap<string, number>,
    known: ReadonlySet<string>,
): Craftability {
    const unknown = !known.has(recipe.id);
    const missingInputs: MissingInput[] = [];
    for (const [itemId, need] of recipeNeeds(recipe)) {
        const have = counts.get(itemId) ?? 0;
        if (have < need) missingInputs.push({ itemId, need, have });
    }
    const missingTools = (recipe.tools ?? []).filter(toolId => (counts.get(toolId) ?? 0) < 1);
    return {
        ok: !unknown && missingInputs.length === 0 && missingTools.length === 0,
        unknown,
        missingInputs,
        missingTools,
    };
}

/** One removal: `qty` copies of `itemId` from the bag, storage's free copies, or its locked ones. */
export interface SpendStep {
    itemId: string;
    from: 'bag' | 'storage' | 'storageLocked';
    qty: number;
}

/**
 * Which copies a craft spends, as removals in order: the bag's loose copies
 * first, then storage's free copies, then its locked ones. Every input is
 * covered exactly; tools never appear. `null` when an input is short, so a
 * partial plan can never be written.
 */
export function spendPlan(
    recipe: CraftRecipeDef,
    bag: readonly CraftBagRow[],
    storage: readonly CraftStorageRow[],
): SpendStep[] | null {
    const steps: SpendStep[] = [];
    for (const [itemId, need] of recipeNeeds(recipe)) {
        let left = need;
        const take = (from: SpendStep['from'], available: number): void => {
            const qty = Math.min(left, available);
            if (qty <= 0) return;
            steps.push({ itemId, from, qty });
            left -= qty;
        };
        const bagRow = bag.find(row => row.itemId === itemId);
        const storageRow = storage.find(row => row.itemId === itemId);
        if (bagRow) take('bag', looseInBag(bagRow));
        if (storageRow) {
            take('storage', freeInStorage(storageRow));
            take('storageLocked', lockedInStorage(storageRow));
        }
        if (left > 0) return null;
    }
    return steps;
}
