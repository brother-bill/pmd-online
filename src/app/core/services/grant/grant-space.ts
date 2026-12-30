import { BALANCE } from '../../../shared/config/balance.config';
import { isEggItem } from '../../../shared/config/item-registry';
import { bagRoomFor } from '../../../shared/lib/items/storage-quantity';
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
 * scarf is a second slot), while STORAGE has four limits on the same rows
 * (doc 57), each counted in stacks: Kangaskhan's, home storage's, the
 * materials shelf's and the exclusive items' shelf's. Which one an item lands in is its own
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
    /** Every storage limit, each in its own unit. */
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

/** The four reads `readGrantSpace` makes; `SaveService` satisfies it. */
export interface GrantSpaceSource {
    getBag(): Promise<readonly SlotRow[]>;
    getBagCap(): Promise<number>;
    getStorage(): Promise<readonly StorageRow[]>;
    getStorageCaps(): Promise<StorageCaps>;
}

/** Read the current bag/storage headroom. */
export async function readGrantSpace(save: GrantSpaceSource): Promise<GrantSpace> {
    const [bag, bagCap, storage, storageCaps] = await Promise.all([
        save.getBag(),
        save.getBagCap(),
        save.getStorage(),
        save.getStorageCaps(),
    ]);
    return { bag, bagCap, storage, storageCaps };
}

/** How one delivery divides: copies in each place, and copies neither side has room for. */
export interface GrantSplit {
    toBag: number;
    toStorage: number;
    owed: number;
}

/** Where a delivery ended: null while a copy is still owed, storage when any copy went there. */
export function landedAt(split: GrantSplit): 'bag' | 'storage' | null {
    if (split.owed > 0) return null;
    return split.toStorage > 0 ? 'storage' : 'bag';
}

/**
 * How `qty` of one item divides between the bag and storage. Storage means the
 * item's OWN limit.
 *
 * The order follows the item's pool, so no grant picks it:
 *
 * - `home` (furniture, tools) and `materials` go to storage first (doc 53
 *   §1.5, `storageFirst`). Nothing in a dungeon uses them, and the bag rides
 *   into the run, where a stack of wood takes a slot and pays the collapse
 *   penalty. Home storage is hundreds of stacks (`homeStorageStacksByTier`)
 *   and the materials shelf nearly a thousand (`materialShelfStacks`), so
 *   this is nearly always where they land; a full one spills into the bag.
 * - everything else goes to the bag first: it is where a player looks for
 *   something they were just handed, and the only one of the two they can
 *   use items out of. Exclusive items are here, shelf or not: they work from
 *   the bag.
 *
 * `first` is for what is not a grant: a purchase, or a run's own bag coming
 * home, goes to the bag first whatever the item is.
 *
 * With bag limits on (doc 104 §7) the first place takes what it has room for
 * and the other takes the rest. Off, a delivery goes whole to one place or
 * nowhere.
 */
export function splitGrant(
    space: GrantSpace,
    itemId: string,
    qty: number,
    first: 'bag' | 'storage' = storageFirst(itemId) ? 'storage' : 'bag',
): GrantSplit {
    const split: GrantSplit = { toBag: 0, toStorage: 0, owed: qty };
    const places = first === 'bag' ? (['bag', 'storage'] as const) : (['storage', 'bag'] as const);
    for (const place of places) {
        const taken = placeTakes(space, itemId, split.owed, place);
        if (place === 'bag') split.toBag += taken;
        else split.toStorage += taken;
        split.owed -= taken;
    }
    return split;
}

/** How many of `qty` one side takes; with limits off, all of them or none. */
function placeTakes(space: GrantSpace, itemId: string, qty: number, place: 'bag' | 'storage'): number {
    if (qty <= 0) return 0;
    if (!BALANCE.bagLimits.enabled) {
        const fits = place === 'bag'
            ? rowsFit(space.bag, itemId, qty, space.bagCap)
            : qty <= storageRoomFor(space.storage, itemId, space.storageCaps);
        return fits ? qty : 0;
    }
    if (place === 'bag') return Math.min(qty, bagRoomFor(space.bag, itemId, space.bagCap));
    // The Egg's place in storage is its own tab, which is never full (doc 91 §3.4)
    if (isEggItem(itemId)) return qty;
    return Math.min(qty, storageRoomFor(space.storage, itemId, space.storageCaps));
}

/**
 * Where `qty` of one item can go, or null when some of it has no place: the
 * dead end the owner hit on 2026-09-12 (full bag + full storage + a reward
 * inside a cutscene you cannot refuse), and the signal that turns into the
 * make-room step. `splitGrant` has the amounts and the order.
 */
export function grantDestination(
    space: GrantSpace,
    itemId: string,
    qty: number,
): 'bag' | 'storage' | null {
    return landedAt(splitGrant(space, itemId, qty));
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

/** The space left after a delivery landed as `split` says. */
export function afterSplit(space: GrantSpace, itemId: string, split: GrantSplit): GrantSpace {
    const bagged = split.toBag > 0 ? afterPlacing(space, itemId, split.toBag, 'bag') : space;
    return split.toStorage > 0 ? afterPlacing(bagged, itemId, split.toStorage, 'storage') : bagged;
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
    return planSplits(space, items).splits.map(landedAt);
}

/** `planGrants` with the amounts, and the space once everything placed has landed. */
function planSplits(
    space: GrantSpace,
    items: readonly { itemId: string; qty: number }[],
): { splits: GrantSplit[]; landed: GrantSpace } {
    let landed = space;
    const splits = items.map(item => {
        const split = splitGrant(landed, item.itemId, item.qty);
        landed = afterSplit(landed, item.itemId, split);
        return split;
    });
    return { splits, landed };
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
    const { splits, landed } = planSplits(space, items);
    const homeless = items
        .map((item, i) => ({ itemId: item.itemId, qty: splits[i].owed }))
        .filter(item => item.qty > 0);
    let wanted = landed.storage;
    for (const item of homeless) wanted = withQty(wanted, item.itemId, item.qty);
    const short = perPool(0);
    for (const pool of STORAGE_POOLS) {
        if (!homeless.some(item => storagePoolFor(item.itemId) === pool)) continue;
        short[pool] = Math.max(0, poolUsage(wanted, pool) - space.storageCaps[pool]);
    }
    return short;
}
