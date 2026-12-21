import { ITEM_REGISTRY, getItemDef, type ItemCategoryId } from '../../config/item-registry';

/**
 * The bag's Sort command (doc 85 §9 Q1, owner 2026-12-06: Explorers of Sky's
 * sort): every stack by its category, in this order, then by the item's
 * place in the registry. `Record` rather than a list so a new
 * `ItemCategoryId` is a type error here until it is given a place.
 */
export const BAG_SORT_CATEGORY_RANK: Readonly<Record<ItemCategoryId, number>> = {
    food: 0,
    berry: 1,
    seed: 2,
    drink: 3,
    orb: 4,
    throwable: 5,
    held: 6,
    tm: 7,
    key: 8,
    box: 9,
    material: 10,
    tool: 11,
    furniture: 12,
    // Explorers of Sky's bag never held one; last, where it is easy to find.
    egg: 13,
    // Never used, only carried (doc 88 §3): after everything that is, the
    // Egg included, so a sort keeps the bag's working rows on top.
    exclusive: 14,
};

/** The categories in sort order, the table above read back as a list. */
export const BAG_SORT_CATEGORY_ORDER: readonly ItemCategoryId[] = (
    Object.keys(BAG_SORT_CATEGORY_RANK) as ItemCategoryId[]
).sort((a, b) => BAG_SORT_CATEGORY_RANK[a] - BAG_SORT_CATEGORY_RANK[b]);

let registryIndex: ReadonlyMap<string, number> | null = null;

/** Each item id's place in `ITEM_REGISTRY` (its insertion order), built once. */
function registryOrder(): ReadonlyMap<string, number> {
    registryIndex ??= new Map(Object.keys(ITEM_REGISTRY).map((id, index) => [id, index]));
    return registryIndex;
}

/**
 * Where one item id sorts: [category rank, registry index]. An id the
 * registry does not know goes after every known one (it cannot be placed,
 * and it must not vanish), keeping its place among the other unknowns.
 */
function sortKey(itemId: string): readonly [number, number] {
    const def = getItemDef(itemId);
    const index = registryOrder().get(itemId);
    if (!def || index === undefined) return [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER];
    return [BAG_SORT_CATEGORY_RANK[def.category] ?? Number.MAX_SAFE_INTEGER, index];
}

/**
 * The bag in Sort order: a NEW array of the SAME row objects, so nothing a
 * row carries (count, the sticky flag, a saved row's sticky count) can
 * change, and no row is merged, split, added or dropped (doc 57 §3: the
 * slots used are the same before and after). Stable: two stacks of one item
 * (an overflow stack, a stuck pile beside a clean one) keep the order they
 * were in, and a bag already in order comes back in the same order.
 *
 * Generic over the row shape because the run bag (`InventoryItem`, keyed
 * `itemKey`) and the saved bag (`BagRow`, keyed `itemId`) are two shapes.
 */
export function sortBagRows<T>(rows: readonly T[], itemIdOf: (row: T) => string): T[] {
    return rows
        .map((row, at) => ({ row, at, key: sortKey(itemIdOf(row)) }))
        .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.at - b.at)
        .map(entry => entry.row);
}

/** True when Sort would leave the bag exactly as it is. */
export function isBagSorted<T>(rows: readonly T[], itemIdOf: (row: T) => string): boolean {
    const sorted = sortBagRows(rows, itemIdOf);
    return sorted.every((row, at) => row === rows[at]);
}
