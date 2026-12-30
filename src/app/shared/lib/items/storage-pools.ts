import { CRAFT_RECIPES } from '../../config/craft-recipes.config';
import { WATERING_CAN_ID, getItemDef } from '../../config/item-registry';
import { BALANCE } from '../../config/balance.config';
import { clampHomeTier } from '../../config/home.config';
import { ItemCategory, itemConfigOf } from '../../types/dungeon-item-types';
import { stackCapFor } from './item-stacking';

/**
 * The four storage limits (doc 57) — the ONE place that knows which limit an
 * item counts toward and what a row of it costs there. Pure, so the counter
 * a dialog shows, the room a picker offers and the overflow the balancer
 * locks are the same numbers.
 *
 * Every limit is read off the SAME `pmdStorage` rows. Which one a row
 * counts toward is worked out from its item id every time and never stored,
 * so a re-categorised item moves limits with no migration. Every limit
 * counts in full stacks (`storageCost`, doc 30 §1.4): a stack of a
 * stackable item, up to 99, is one, and each copy of an item that does not
 * stack is one (owner 2026-12-06: 18 Apples were one bag slot and eighteen
 * of Kangaskhan's). A few items stack here and nowhere else, the vitamins
 * (`storageStackCap`, owner 2026-12-27). The bag's limits (doc 104) are the
 * bag's alone, so nothing here reads its slot rules.
 *
 * - `materials` — the materials shelf (doc 57 §7): crafting materials
 *   (category `material`) and nothing else. Its limit is flat and high
 *   (`BALANCE.materialShelfStacks`; owner 2026-12-04: "it should have a
 *   cap, but a high cap").
 * - `exclusive` — the exclusive items' shelf (doc 57 §10): category
 *   `exclusive` and nothing else, one space a copy, since none of them
 *   stack. Its limit is flat and high too (`BALANCE.exclusiveShelfSpaces`;
 *   owner 2026-12-30).
 * - `home` — furniture and tools: what you keep at home. The limit grows
 *   with the home tier.
 * - `kangaskhan` — everything else, deposit boxes and evolution items
 *   included. The limit is the team rank's `storageCap`.
 *
 * Only `qty` counts. Locked copies (`lockedQty`) sit over the limit by
 * definition, so they count toward neither. Wardrobe pieces are not item
 * rows at all (they live in `pmdTownRecords.wardrobe`).
 */
export type StoragePool = (typeof STORAGE_POOLS)[number];

/** Every pool, in the order a counter lists them. The type is read off this list, so neither can miss one. */
export const STORAGE_POOLS = ['kangaskhan', 'exclusive', 'home', 'materials'] as const;

/** A value per pool, every pool present: the zeroed tallies the planners start from. */
export function perPool<T>(value: T): Record<StoragePool, T> {
    return { kangaskhan: value, exclusive: value, home: value, materials: value };
}

/**
 * What the home chest takes (doc 58 §3.2) and the "All home" view lists:
 * furniture, crafting materials and tools. Two limits hold these — the
 * materials go on their own shelf (`materials`), the rest count toward
 * `home` — but they are one set to the player, the stuff kept at home.
 * UI subsets do not change any pool (doc 53 §1.3).
 */
export const BASE_CATEGORIES: ReadonlySet<ItemCategory> = new Set<ItemCategory>([
    ItemCategory.Furniture,
    ItemCategory.Material,
    ItemCategory.Tool,
]);

/** The limits the home chest takes deposits for: everything in `BASE_CATEGORIES`. */
export const HOME_CHEST_POOLS: readonly StoragePool[] = ['home', 'materials'];

/** UI views over the same rows; `base` is the home chest's All home view. */
export type StorageKind = 'all' | 'base' | 'dungeon' | 'held' | 'exclusive' | 'crafting' | 'materials' | 'furniture';

/** The views Kangaskhan offers, in filter order: her counter's and her Pit restock's. */
export const KANGASKHAN_KINDS: readonly StorageKind[] =
    ['all', 'dungeon', 'held', 'exclusive', 'materials', 'crafting', 'furniture'];

/** The views the home chest offers, in filter order. */
export const HOME_CHEST_KINDS: readonly StorageKind[] = ['base', 'materials', 'crafting', 'furniture'];

/** Each view's name in a filter. Written out, never built from the kind, so the key checks can read them. */
export const STORAGE_KIND_KEYS: Readonly<Record<StorageKind, string>> = {
    all: 'story.storage.filter.all',
    base: 'story.storage.filter.home_all',
    dungeon: 'story.storage.filter.dungeon',
    held: 'story.storage.filter.held',
    exclusive: 'story.storage.filter.exclusive',
    crafting: 'story.storage.filter.crafting',
    materials: 'story.storage.filter.materials',
    furniture: 'story.storage.filter.furniture',
};

const HELD_CATEGORIES: ReadonlySet<ItemCategory> = new Set([
    ItemCategory.Held, ItemCategory.Band, ItemCategory.Scarf,
]);
const CRAFTING_INPUTS: ReadonlySet<string> = new Set(CRAFT_RECIPES.flatMap(recipe => [
    ...recipe.inputs.map(input => input.itemId), ...(recipe.tools ?? []),
]));

/**
 * Materials and tools, plus every actual recipe input, are crafting stock.
 * Cross-category inputs (Reviver Seed) also remain in their dungeon view;
 * the Watering Can is both a tool and garden equipment. These are views,
 * never a move between pools or a second stored copy.
 */
export function matchesStorageKind(itemId: string, kind: StorageKind): boolean {
    const category = itemConfigOf(itemId)?.category;
    switch (kind) {
        case 'all': return true;
        case 'base': return category !== undefined && BASE_CATEGORIES.has(category);
        case 'crafting': return category === ItemCategory.Material || category === ItemCategory.Tool || CRAFTING_INPUTS.has(itemId);
        case 'materials': return category === ItemCategory.Material;
        case 'furniture': return category === ItemCategory.Furniture || itemId === WATERING_CAN_ID;
        case 'held': return category !== undefined && HELD_CATEGORIES.has(category);
        case 'exclusive': return category === ItemCategory.Exclusive;
        case 'dungeon':
            return category === undefined ||
                (!BASE_CATEGORIES.has(category) && !HELD_CATEGORIES.has(category) && category !== ItemCategory.Exclusive);
    }
}

/**
 * The limits a view counts, in counter order, independent of the number of
 * matching rows. The materials and exclusive views are exactly their
 * shelves; crafting stock spans the other three limits (materials, tools,
 * and cross-category inputs such as the Reviver Seed).
 */
export function storagePoolsForKind(kind: StorageKind): readonly StoragePool[] {
    switch (kind) {
        case 'all':
            return STORAGE_POOLS;
        case 'crafting':
            return ['kangaskhan', 'home', 'materials'];
        case 'exclusive':
            return ['exclusive'];
        case 'base':
            return HOME_CHEST_POOLS;
        case 'materials':
            return ['materials'];
        case 'furniture':
            return ['home'];
        case 'dungeon':
        case 'held':
            return ['kangaskhan'];
    }
}

/** A storage row as the limits see it. Only `qty` counts toward a limit. */
export interface StorageRow {
    itemId: string;
    qty: number;
    lockedQty?: number;
}

/**
 * Each limit's counter keys: the short form shown, and the sentence read
 * out. Written out per pool, never built from the pool's name, so the key
 * checks can read them. Every counter of a limit (the storage dialog, the
 * make-room panel, the run results) takes its words from here.
 */
export const STORAGE_COUNTER_KEYS: Readonly<Record<StoragePool, { label: string; aria: string }>> = {
    kangaskhan: { label: 'capacity.kangaskhan', aria: 'capacity.aria.kangaskhan' },
    exclusive: { label: 'capacity.exclusive', aria: 'capacity.aria.exclusive' },
    home: { label: 'capacity.home', aria: 'capacity.aria.home' },
    materials: { label: 'capacity.materials', aria: 'capacity.aria.materials' },
};

/** Each pool's limit, in that pool's own unit. */
export type StorageCaps = Readonly<Record<StoragePool, number>>;

/** Which limit an item counts toward. An id the registry does not know is Kangaskhan's. */
export function storagePoolFor(itemId: string): StoragePool {
    const category = itemConfigOf(itemId)?.category;
    if (category === ItemCategory.Material) return 'materials';
    if (category === ItemCategory.Exclusive) return 'exclusive';
    return category !== undefined && BASE_CATEGORIES.has(category) ? 'home' : 'kangaskhan';
}

/**
 * Whether a grant of this item tries storage before the bag (doc 53 §1.5):
 * everything kept at home — furniture, tools and the materials shelf.
 * Nothing in a dungeon uses them, and the bag rides into the run. An
 * exclusive item has a shelf too, but it works from the bag, so it goes to
 * the bag first like the rest of what Kangaskhan keeps.
 */
export function storageFirst(itemId: string): boolean {
    return HOME_CHEST_POOLS.includes(storagePoolFor(itemId));
}

/** Whether an item stacks in storage and nowhere else (`ItemDef.stacksInStorage`): the vitamins. */
export function stacksOnlyInStorage(itemId: string): boolean {
    return getItemDef(itemId)?.stacksInStorage === true;
}

/**
 * How many copies of an item one STORAGE space holds. The bag and trades have
 * rules of their own (`bagSlotDepth`, `stackCapFor`): 20 Irons are one space
 * here and 20 bag slots once they are taken out.
 */
export function storageStackCap(itemId: string): number {
    return stacksOnlyInStorage(itemId) ? BALANCE.itemStackCap : stackCapFor(itemId);
}

/**
 * What `qty` copies of an item cost in its pool: its stacks of up to 99.
 * 120 Oran Berries are two, three Power Bands are three.
 */
export function storageCost(itemId: string, qty: number): number {
    return qty <= 0 ? 0 : Math.ceil(qty / storageStackCap(itemId));
}

/**
 * Stored copies per item, summed across rows: the stack layout is derived
 * from the total (doc 30 §1.4), so two rows of 30 are one stack, not two.
 */
function storedQtyByItem(rows: readonly StorageRow[]): Map<string, number> {
    const totals = new Map<string, number>();
    for (const row of rows) {
        if (row.qty <= 0) continue;
        totals.set(row.itemId, (totals.get(row.itemId) ?? 0) + row.qty);
    }
    return totals;
}

/** How much of a pool's limit these rows use. Locked copies are not counted. */
export function poolUsage(rows: readonly StorageRow[], pool: StoragePool): number {
    let used = 0;
    for (const [itemId, qty] of storedQtyByItem(rows)) {
        if (storagePoolFor(itemId) === pool) used += storageCost(itemId, qty);
    }
    return used;
}

/**
 * The home pool's limit, in stacks. No home yet (tier -1, or no `pmdHome`
 * row at all) reads the campsite's number, so a player who has not been
 * handed the plot can still keep the furniture a reward gives them.
 */
export function homeStorageCap(tier: number | undefined): number {
    return BALANCE.homeStorageStacksByTier[clampHomeTier(tier ?? 0)];
}

/**
 * The materials shelf's limit, in stacks: one flat, high number for every
 * save (owner 2026-12-04), not a tier ladder — a crafter should never have
 * to choose between wood and a house upgrade.
 */
export function materialShelfCap(): number {
    return BALANCE.materialShelfStacks;
}

/** The exclusive items' shelf's limit, in spaces: one flat number for every save, as the materials shelf's. */
export function exclusiveShelfCap(): number {
    return BALANCE.exclusiveShelfSpaces;
}

/**
 * The largest qty of an item that fits in its pool: the room left in the
 * item's partial stack is free, and each free unit of the limit is a full
 * stack more (one copy, for an item that does not stack). A pool already
 * over its limit takes nothing, not even into a partial stack — the same
 * rule `bagRoomFor` holds the bag to.
 */
export function storageRoomFor(
    rows: readonly StorageRow[],
    itemId: string,
    caps: StorageCaps,
): number {
    const pool = storagePoolFor(itemId);
    return roomBeside(itemId, storedQtyByItem(rows).get(itemId) ?? 0, poolUsage(rows, pool), caps[pool]);
}

/** `storageRoomFor` from the counts: `stored` copies of the item, in a pool using `used` of `cap`. */
function roomBeside(itemId: string, stored: number, used: number, cap: number): number {
    if (used > cap) return 0;
    const stackCap = storageStackCap(itemId);
    const roomInPartial = stored % stackCap === 0 ? 0 : stackCap - (stored % stackCap);
    return roomInPartial + (cap - used) * stackCap;
}

/** What a whole-bag deposit will move, and what it has to leave behind. */
export interface PoolDepositPlan {
    moves: { itemId: string; qty: number }[];
    /** Loose copies each pool had no room for. */
    leftover: Record<StoragePool, number>;
    /** Stuck copies, which never leave the bag (doc 30 §1.4). */
    sticky: number;
    /** Loose copies left in the bag because the player keeps that item there. */
    kept: number;
}

/**
 * Plan "deposit whole bag" against every limit: every loose copy, in bag
 * order, into its own pool until that pool is full. A full home pool does
 * not stop berries going to Kangaskhan, and the other way round. A pile the
 * limit cuts through moves as far as it fits, and stuck copies stay put —
 * the rules `planBagDeposit` had for the one limit. An item in `keep` (the
 * starred ones, owner 2026-12-29) stays whole, and is counted apart from what
 * did not fit.
 */
export function planPoolDeposit(
    bag: readonly { itemId: string; qty: number; stickyQty?: number }[],
    rows: readonly StorageRow[],
    caps: StorageCaps,
    keep: ReadonlySet<string> = new Set(),
): PoolDepositPlan {
    const moves: { itemId: string; qty: number }[] = [];
    const leftover = perPool(0);
    // Storage as it will be after the moves planned so far.
    const after: StorageRow[] = rows.map(row => ({ itemId: row.itemId, qty: row.qty }));
    let sticky = 0;
    let kept = 0;
    for (const row of bag) {
        const stuck = Math.min(Math.max(0, row.stickyQty ?? 0), row.qty);
        sticky += stuck;
        const loose = row.qty - stuck;
        if (loose <= 0) continue;
        if (keep.has(row.itemId)) {
            kept += loose;
            continue;
        }
        const qty = Math.min(loose, storageRoomFor(after, row.itemId, caps));
        if (qty > 0) {
            moves.push({ itemId: row.itemId, qty });
            after.push({ itemId: row.itemId, qty });
        }
        leftover[storagePoolFor(row.itemId)] += loose - qty;
    }
    return { moves, leftover, sticky, kept };
}

/** One limit as a counter reads it. `locked` is copies, not units. */
export interface PoolUsage {
    used: number;
    cap: number;
    locked: number;
}

/** Every limit at once — what `SaveService.getStorageUsage` answers. */
export type StorageUsage = Readonly<Record<StoragePool, PoolUsage>>;

/** Each limit's use, cap and waiting copies over the same rows. */
export function storageUsage(rows: readonly StorageRow[], caps: StorageCaps): StorageUsage {
    const locked = perPool(0);
    for (const row of rows) locked[storagePoolFor(row.itemId)] += Math.max(0, row.lockedQty ?? 0);
    const usage = perPool<PoolUsage>({ used: 0, cap: 0, locked: 0 });
    for (const pool of STORAGE_POOLS) {
        usage[pool] = { used: poolUsage(rows, pool), cap: caps[pool], locked: locked[pool] };
    }
    return usage;
}

/**
 * The fewest of `qty` stored copies that have to go for the row to cost
 * `units` less in its pool: whatever brings the pile down to a whole number
 * of fewer stacks (150 Wood less one stack is 51 copies, leaving 99), which
 * for an item that does not stack is `units` copies. Never more than `qty`.
 */
export function copiesFreeing(itemId: string, qty: number, units: number): number {
    if (qty <= 0 || units <= 0) return 0;
    const perUnit = storageStackCap(itemId);
    const keepUnits = Math.max(0, storageCost(itemId, qty) - units);
    return qty - Math.min(qty, keepUnits * perUnit);
}

/**
 * Settle every row against its own limit (doc 57 §5), by itemId order:
 *
 * - a pool over its limit moves the overflow down into `lockedQty`, the
 *   fewest copies that bring it back to the limit, earliest ids first;
 * - a pool with room moves waiting copies back up into it, as many as
 *   `storageRoomFor` says fit, so a partial stack fills even at the limit.
 *
 * Each pool is balanced on its own: a full home never locks a berry or a
 * plank, and room under Kangaskhan's limit never promotes a chair. Only `qty` and
 * `lockedQty` move, so every row's `qty + lockedQty` is what it was. A
 * second run changes nothing.
 */
export function balanceStorage(
    rows: readonly StorageRow[],
    caps: StorageCaps,
): { itemId: string; qty: number; lockedQty: number }[] {
    const out = rows.map(row => ({
        itemId: row.itemId,
        qty: Math.max(0, row.qty),
        lockedQty: Math.max(0, row.lockedQty ?? 0),
    }));
    const byId = [...out].sort((a, b) => a.itemId.localeCompare(b.itemId));
    for (const pool of STORAGE_POOLS) {
        const mine = byId.filter(row => storagePoolFor(row.itemId) === pool);
        let excess = poolUsage(out, pool) - caps[pool];
        for (const row of mine) {
            if (excess <= 0) break;
            const units = Math.min(excess, storageCost(row.itemId, row.qty));
            const demote = copiesFreeing(row.itemId, row.qty, units);
            if (demote <= 0) continue;
            excess -= units;
            row.qty -= demote;
            row.lockedQty += demote;
        }
        // Counted once and kept up to date: a save can have a thousand rows
        // waiting, and each would otherwise count all of storage again.
        const stored = storedQtyByItem(mine);
        let used = poolUsage(mine, pool);
        for (const row of mine) {
            if (row.lockedQty <= 0) continue;
            const before = stored.get(row.itemId) ?? 0;
            const promote = Math.min(row.lockedQty, roomBeside(row.itemId, before, used, caps[pool]));
            if (promote <= 0) continue;
            row.qty += promote;
            row.lockedQty -= promote;
            stored.set(row.itemId, before + promote);
            used += storageCost(row.itemId, before + promote) - storageCost(row.itemId, before);
        }
    }
    return out;
}
