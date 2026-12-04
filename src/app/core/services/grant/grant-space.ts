import type { SaveService } from '../save/save.service';
import { rowSlotsUsed, rowsFit, type SlotRow } from '../../../shared/lib/items/item-stacking';
import {
    STORAGE_POOLS,
    perPool,
    poolUsage,
    storageFirst,
    storagePoolFor,
    storageRoomFor,
    type StorageCaps,
    type StoragePool,
    type StorageRow,
} from '../../../shared/lib/items/storage-pools';

/**
 * Where incoming items could land, read once so the service and the
 * make-room dialog answer "does it fit?" the same way.
 *
 * The caps are counted in different units, which is the whole reason this
 * is a struct and not a boolean: the BAG is capped in SLOTS (doc 04
 * `bagSlots`, laid out by `item-stacking.ts` — a 99-stack is full, a second
 * scarf is a second slot), while STORAGE has three limits on the same rows
 * (doc 57): Kangaskhan's counts copies (throwables by the stack), and home
 * storage and the materials shelf count stacks. Which one an item lands in is its own
 * (`storagePoolFor`), so a full home never turns a berry away — and the
 * same pool decides which side is tried first (`grantDestination`).
 *
 * Rows rather than counts on both sides because a whole haul is planned at
 * once (`planGrants`): two of the same berry share a partial stack, and a
 * count could not know that. And the planner has to answer exactly as
 * `addToBag` and `storeGranted` do — when it counted ids, a bag with fewer
 * rows than slots was planned as roomy, `addToBag` refused, and the grant
 * went owed with the storeroom standing empty (fishing, 2026-09-23).
 */
export interface GrantSpace {
    /** Every bag row right now; slots are derived (`rowSlotsUsed`). */
    bag: readonly SlotRow[];
    /** The rank tier's slot cap. */
    bagCap: number;
    /** Every storage row; only `qty` counts (the locked over-cap bin does NOT). */
    storage: readonly StorageRow[];
    /** Kangaskhan's limit, home storage's and the materials shelf's, each in its own unit. */
    storageCaps: StorageCaps;
}

/** Bag slots in use — what the make-room panel's counter shows. */
export function bagSlotsUsed(space: GrantSpace): number {
    return rowSlotsUsed(space.bag);
}

/** One storage limit's use, in its own unit — the make-room panel's counter. */
export function storageUsed(space: GrantSpace, pool: StoragePool): number {
    return poolUsage(space.storage, pool);
}

/** Read the current bag/storage headroom. */
export async function readGrantSpace(save: SaveService): Promise<GrantSpace> {
    const [bag, bagCap, storage, storageCaps] = await Promise.all([
        save.getBag(),
        save.getBagCap(),
        save.getStorage(),
        save.getStorageCaps(),
    ]);
    return { bag, bagCap, storage, storageCaps };
}

/**
 * Where `qty` of one item can go, or null when neither side will take it —
 * the dead end the owner hit on 2026-09-12 (full bag + full storage + a
 * reward inside a cutscene you cannot refuse), and the signal that turns
 * into the make-room step. Storage means the item's OWN limit.
 *
 * The order follows the item's pool, so no caller picks it:
 *
 * - `home` (furniture, tools) and `materials` go to storage first (doc 53
 *   §1.5, `storageFirst`). Nothing in a dungeon uses them, and the bag rides
 *   into the run, where a stack of wood takes a slot and pays the collapse
 *   penalty. Home storage is hundreds of stacks (`homeStorageStacksByTier`)
 *   and the materials shelf nearly a thousand (`materialShelfStacks`), so
 *   this is nearly always where they land; a full one spills into the bag.
 * - everything else goes to the bag first: it is where a player looks for
 *   something they were just handed, and the only one of the two they can
 *   use items out of.
 *
 * A shop purchase is not a grant and still lands in the bag.
 */
export function grantDestination(
    space: GrantSpace,
    itemId: string,
    qty: number,
): 'bag' | 'storage' | null {
    const fitsBag = (): boolean => rowsFit(space.bag, itemId, qty, space.bagCap);
    const fitsStorage = (): boolean =>
        qty <= storageRoomFor(space.storage, itemId, space.storageCaps);
    if (storageFirst(itemId)) {
        if (fitsStorage()) return 'storage';
        if (fitsBag()) return 'bag';
        return null;
    }
    if (fitsBag()) return 'bag';
    if (fitsStorage()) return 'storage';
    return null;
}

/** Rows with `qty` more of an item, merged into its row when it has one. */
function withQty<T extends { itemId: string; qty: number }>(
    rows: readonly T[],
    itemId: string,
    qty: number,
): (T | { itemId: string; qty: number })[] {
    return rows.some(row => row.itemId === itemId)
        ? rows.map(row => (row.itemId === itemId ? { ...row, qty: row.qty + qty } : row))
        : [...rows, { itemId, qty }];
}

/** The space left after placing `qty` of an item on one side. */
export function afterPlacing(
    space: GrantSpace,
    itemId: string,
    qty: number,
    destination: 'bag' | 'storage',
): GrantSpace {
    return destination === 'bag'
        ? { ...space, bag: withQty(space.bag, itemId, qty) }
        : { ...space, storage: withQty(space.storage, itemId, qty) };
}

/**
 * Plan a whole haul in arrival order — where each item would land given
 * everything before it already landed.
 *
 * Cumulative on purpose: a run that walks out with twelve spare items used
 * to be told about them one panel at a time, each freed slot swallowed by
 * the next item. The panel shows the plan instead, so the player can see
 * how much room they actually have to make.
 */
export function planGrants(
    space: GrantSpace,
    items: readonly { itemId: string; qty: number }[],
): ('bag' | 'storage' | null)[] {
    let running = space;
    return items.map(item => {
        const destination = grantDestination(running, item.itemId, item.qty);
        if (destination) running = afterPlacing(running, item.itemId, item.qty, destination);
        return destination;
    });
}

/**
 * How much each storage limit must free, in that limit's own unit, for
 * this batch to fit there — 0 for a limit once it does, and for a limit no
 * homeless item counts toward. Counted after everything the plan places,
 * storage included. Freeing BAG stacks works too and is usually cheaper,
 * which is why the panel leads with the bag.
 */
export function storageShortfall(
    space: GrantSpace,
    items: readonly { itemId: string; qty: number }[],
): Record<StoragePool, number> {
    const plan = planGrants(space, items);
    let landed = space;
    const homeless: { itemId: string; qty: number }[] = [];
    items.forEach((item, i) => {
        const destination = plan[i];
        if (destination) landed = afterPlacing(landed, item.itemId, item.qty, destination);
        else homeless.push(item);
    });
    let wanted = landed.storage;
    for (const item of homeless) wanted = withQty(wanted, item.itemId, item.qty);
    const short = perPool(0);
    for (const pool of STORAGE_POOLS) {
        if (!homeless.some(item => storagePoolFor(item.itemId) === pool)) continue;
        short[pool] = Math.max(0, poolUsage(wanted, pool) - space.storageCaps[pool]);
    }
    return short;
}
