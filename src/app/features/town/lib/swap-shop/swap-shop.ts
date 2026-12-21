/**
 * Croagunk's Swap Shop, as rules (doc 88 §2.3, §5, §8 EX-2): which swaps
 * exist, which of them this build can offer, and which copies a swap spends.
 * Pure: no Angular, no save. `SwapShopService` re-reads the bag and storage,
 * asks these questions and writes exactly the plan it was given.
 *
 * Every swap comes from the source table (`EXCLUSIVE_ITEMS_TABLE`), never a
 * list of this file's own, so a recipe is EoS's by construction:
 *
 * - **A named swap** is a row's `swap` source: its two 1★ inputs for a 2★
 *   item, or the 1★ pair and the 2★ item for a 3★ item ("Grass Silk + Grass
 *   Dust → Grass Gem"). Each input is spent once.
 * - **An any-five swap** is a row's `swap-any` source: any `count` (five)
 *   exclusive items buy the row's single 3★ item, whatever their stars or
 *   family. Five copies of one item are five items, since every copy takes
 *   its own bag slot (doc 88 §6).
 *
 * A swap is OFFERED only when this build has a registry row for its output
 * and for every named input (`isExclusiveItem`): a row-less item cannot be
 * held, so a recipe naming one could never be paid, and an output with no
 * row could not be handed over. EX-6 adds rows as it wires kinds, and the
 * offers grow with them without an edit here.
 *
 * Which copies count as held is the craft resolver's rule
 * (`ingredientSpendPlan`): a bag copy unless it is stuck, and every storage
 * copy, locked ones included. EoS lists the toolbox and Kangaskhan's storage
 * together at the counter, and so does this.
 */
import { EXCLUSIVE_ITEMS_TABLE } from '../../../../shared/config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import type { EosExclusiveItem } from '../../../../shared/config/exclusive-items/exclusive-item-source';
import { isExclusiveItem } from '../../../../shared/config/item-registry';
import {
    craftCounts,
    ingredientSpendPlan,
    type CraftBagRow,
    type CraftStorageRow,
    type SpendStep,
} from '../../../../shared/lib/craft-resolver/craft-resolver';
import { exclusiveItemHelps } from '../../../../shared/lib/items/exclusive-item-helps';

/** A swap of named inputs for one item: EoS's 2★ and 3★ recipes. */
export interface NamedSwap {
    readonly kind: 'named';
    /** The bag id of what the swap gives. */
    readonly outputId: string;
    /** The output's source row. */
    readonly output: EosExclusiveItem;
    /** The bag ids it takes, one copy each, in the source's order. */
    readonly inputs: readonly string[];
}

/** A swap of any `count` exclusive items for one item: EoS's single 3★ items. */
export interface AnySwap {
    readonly kind: 'any';
    readonly outputId: string;
    readonly output: EosExclusiveItem;
    /** How many exclusive items it takes (five in every source row). */
    readonly count: number;
}

export type SwapRecipe = NamedSwap | AnySwap;

/**
 * Every swap the source table names, in its order: one per `swap` or
 * `swap-any` source (no row has two). 910 rows give 266 named swaps and 340
 * any-five swaps: EoS's 264 and 340, and the Fairy Gem's and Pixie Globe's
 * named ones (counted in `swap-shop.spec.ts`).
 */
export const SWAP_RECIPES: readonly SwapRecipe[] = EXCLUSIVE_ITEMS_TABLE.flatMap((output): SwapRecipe[] =>
    output.sources.flatMap((source): SwapRecipe[] => {
        const outputId = exclusiveItemId(output.name);
        if (source.kind === 'swap') {
            return [{ kind: 'named', outputId, output, inputs: source.inputs.map(exclusiveItemId) }];
        }
        if (source.kind === 'swap-any') return [{ kind: 'any', outputId, output, count: source.count }];
        return [];
    }),
);

/**
 * Whether this build can offer the swap: a registry row for its output and
 * for each named input. `hasRow` is `isExclusiveItem` in the game; a spec
 * passes its own.
 */
export function isOfferable(recipe: SwapRecipe, hasRow: (itemId: string) => boolean = isExclusiveItem): boolean {
    if (!hasRow(recipe.outputId)) return false;
    return recipe.kind === 'any' || recipe.inputs.every(hasRow);
}

/** The swaps this build offers, in the table's order. */
export function offeredSwaps(hasRow: (itemId: string) => boolean = isExclusiveItem): SwapRecipe[] {
    return SWAP_RECIPES.filter(recipe => isOfferable(recipe, hasRow));
}

/** The offered swap that gives `outputId`, or undefined. */
export function findSwap(
    outputId: string,
    hasRow: (itemId: string) => boolean = isExclusiveItem,
): SwapRecipe | undefined {
    const recipe = SWAP_RECIPES.find(candidate => candidate.outputId === outputId);
    return recipe && isOfferable(recipe, hasRow) ? recipe : undefined;
}

/**
 * Whether the swap's output helps a Pokémon of one of `teamSpecies` (this
 * game's species names), by the one test the bag hook uses
 * (`exclusiveItemHelps`). Doc 88 §5 lists the any-five items for "the
 * families the player's team can use".
 */
export function swapHelpsTeam(recipe: SwapRecipe, teamSpecies: readonly string[]): boolean {
    return teamSpecies.some(species => exclusiveItemHelps(recipe.output, species));
}

/**
 * The usable copies of every exclusive item across the bag and storage, by
 * bag id: what an any-five swap may be paid with. Ordinary items are left
 * out, and so is an item with no registry row (`hasRow`).
 */
export function exclusiveHoldings(
    bag: readonly CraftBagRow[],
    storage: readonly CraftStorageRow[],
    hasRow: (itemId: string) => boolean = isExclusiveItem,
): Map<string, number> {
    const held = new Map<string, number>();
    for (const [itemId, qty] of craftCounts(bag, storage)) {
        if (hasRow(itemId)) held.set(itemId, qty);
    }
    return held;
}

/**
 * Why a swap cannot be paid.
 * - `short` — a named input, or a picked copy, is not held (or only stuck).
 * - `picks` — an any-five swap's picks are not `count` exclusive items: too
 *   few, too many, or one that is not an exclusive item.
 */
export type SwapShortfall = 'short' | 'picks';

export type SwapPlan =
    | { readonly ok: true; readonly steps: readonly SpendStep[] }
    | { readonly ok: false; readonly reason: SwapShortfall; readonly missing: readonly string[] };

/**
 * Which copies the swap spends, as the craft resolver's removals (the bag's
 * loose copies first, then storage's free copies, then its locked ones), or
 * why it cannot be paid.
 *
 * A named swap spends one copy of each input and ignores `picks`. An
 * any-five swap spends exactly the copies `picks` names: `count` bag ids,
 * an id repeated once per copy. `missing` names each id held too few times.
 */
export function swapPlan(
    recipe: SwapRecipe,
    bag: readonly CraftBagRow[],
    storage: readonly CraftStorageRow[],
    picks: readonly string[] = [],
    hasRow: (itemId: string) => boolean = isExclusiveItem,
): SwapPlan {
    const ids = recipe.kind === 'named' ? recipe.inputs : picks;
    if (recipe.kind === 'any') {
        const strangers = picks.filter(id => !hasRow(id));
        if (picks.length !== recipe.count || strangers.length > 0) {
            return { ok: false, reason: 'picks', missing: [...new Set(strangers)] };
        }
    }
    const needs = new Map<string, number>();
    for (const id of ids) needs.set(id, (needs.get(id) ?? 0) + 1);
    const counts = craftCounts(bag, storage);
    const missing = [...needs].filter(([id, need]) => (counts.get(id) ?? 0) < need).map(([id]) => id);
    if (missing.length > 0) return { ok: false, reason: 'short', missing };
    const steps = ingredientSpendPlan(
        [...needs].map(([itemId, qty]) => ({ itemId, qty })),
        bag,
        storage,
    );
    // Every need is covered (checked above, by the same counts), so the plan
    // exists; the guard is for the type and refuses rather than spend part.
    return steps ? { ok: true, steps } : { ok: false, reason: 'short', missing: [...needs.keys()] };
}
