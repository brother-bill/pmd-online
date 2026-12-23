import { BALANCE } from '../../config/balance.config';
import type { CraftIngredient, CraftRecipeDef } from '../../config/craft-recipes.config';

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

/** A recipe's inputs for `count` crafts, one entry per item id, in recipe order. */
export function recipeNeeds(recipe: CraftRecipeDef, count = 1): Map<string, number> {
    const needs = new Map<string, number>();
    for (const input of recipe.inputs) needs.set(input.itemId, (needs.get(input.itemId) ?? 0) + input.qty * count);
    return needs;
}

/** A craft count as a whole number of at least one. */
function wholeCount(count: number | undefined): number {
    return Math.max(1, Math.floor(count ?? 1));
}

/**
 * Why the most a player can craft at once is what it is. `owed`: not even
 * one output fits, so one craft is offered and its output will be owed.
 */
export type CraftLimit = 'materials' | 'room' | 'stack' | 'once' | 'owed';

export interface CraftCountLimit {
    /** How many crafts the quantity picker offers; 0 when not even one is on hand. */
    max: number;
    limitedBy: CraftLimit;
}

/**
 * How many of a recipe can be crafted in one go (doc 53 §15): no more than
 * the inputs cover, no more than one full stack of the output
 * (`BALANCE.itemStackCap`), and no more than `fits` says the bag and storage
 * can take. A Wardrobe piece is made once. Room never stops the FIRST craft:
 * an output with nowhere to go is owed and waits in town, as before, so a
 * full bag costs nothing but the wait.
 */
export function craftCountLimit(
    recipe: CraftRecipeDef,
    counts: ReadonlyMap<string, number>,
    fits: (outputQty: number) => boolean,
): CraftCountLimit {
    if (recipe.output.kind === 'accessory' || recipe.output.kind === 'level') return { max: Math.min(1, affordable(recipe, counts)), limitedBy: 'once' };
    const byMaterials = affordable(recipe, counts);
    const byStack = Math.max(1, Math.floor(BALANCE.itemStackCap / recipe.output.qty));
    const max = Math.min(byMaterials, byStack);
    const limitedBy: CraftLimit = byMaterials <= byStack ? 'materials' : 'stack';
    if (max < 1) return { max, limitedBy };
    if (!fits(recipe.output.qty)) return { max: 1, limitedBy: 'owed' };
    if (max === 1) return { max, limitedBy };
    let room = 1;
    while (room < max && fits((room + 1) * recipe.output.qty)) room++;
    if (room < max) return { max: room, limitedBy: 'room' };
    return { max, limitedBy };
}

/** Whole crafts the inputs on hand cover. Infinity for a recipe with no inputs. */
function affordable(recipe: CraftRecipeDef, counts: ReadonlyMap<string, number>): number {
    let most = Infinity;
    for (const [itemId, need] of recipeNeeds(recipe)) most = Math.min(most, Math.floor((counts.get(itemId) ?? 0) / need));
    return most;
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
 * Everything standing between the player and `count` crafts of this recipe
 * (one by default). Each reason is reported, not only the first, so the
 * dialog can show an unknown recipe's shortfall too.
 */
export function craftability(
    recipe: CraftRecipeDef,
    counts: ReadonlyMap<string, number>,
    known: ReadonlySet<string>,
    count = 1,
): Craftability {
    const unknown = !known.has(recipe.id);
    const missingInputs: MissingInput[] = [];
    for (const [itemId, need] of recipeNeeds(recipe, wholeCount(count))) {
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
 * Which copies `count` crafts spend, as removals in order: the bag's loose
 * copies first, then storage's free copies, then its locked ones. Every input
 * is covered exactly; tools never appear. `null` when an input is short, so a
 * partial plan can never be written.
 */
export function spendPlan(
    recipe: CraftRecipeDef,
    bag: readonly CraftBagRow[],
    storage: readonly CraftStorageRow[],
    count = 1,
): SpendStep[] | null {
    return needsSpendPlan(recipeNeeds(recipe, wholeCount(count)), bag, storage);
}

/**
 * The same plan for materials a craft does not spend: what Electivire
 * charges to teach a TM's move (`features/town/lib/tm-tutor.ts`). One rule
 * for which copies are spent, so a stuck copy is never a payment either.
 */
export function ingredientSpendPlan(
    inputs: readonly CraftIngredient[],
    bag: readonly CraftBagRow[],
    storage: readonly CraftStorageRow[],
): SpendStep[] | null {
    const needs = new Map<string, number>();
    for (const input of inputs) needs.set(input.itemId, (needs.get(input.itemId) ?? 0) + input.qty);
    return needsSpendPlan(needs, bag, storage);
}

function needsSpendPlan(
    needs: ReadonlyMap<string, number>,
    bag: readonly CraftBagRow[],
    storage: readonly CraftStorageRow[],
): SpendStep[] | null {
    const steps: SpendStep[] = [];
    for (const [itemId, need] of needs) {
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
