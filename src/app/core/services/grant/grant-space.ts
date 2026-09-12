import type { SaveService } from '../save/save.service';

/**
 * Where a forced grant could land, read once so the service and the
 * make-room dialog answer "does it fit?" the same way.
 *
 * Note the two caps are counted in different units, which is the whole
 * reason this is a struct and not a boolean: the BAG is capped in distinct
 * stacks (doc 04 `bagSlots`), so an item the player already carries always
 * fits no matter the quantity, while STORAGE is capped in total item count
 * (`storageCap`), so every unit of the grant has to fit.
 */
export interface GrantSpace {
    /** Distinct stacks in the bag right now. */
    bagStacks: number;
    /** The rank tier's stack cap. */
    bagCap: number;
    /** The bag already has a stack of this item — a top-up needs no slot. */
    bagHasStack: boolean;
    /** Usable storage in use (the locked over-cap bin does NOT count). */
    storageUsed: number;
    storageCap: number;
}

/** Read the current bag/storage headroom for one item. */
export async function readGrantSpace(save: SaveService, itemId: string): Promise<GrantSpace> {
    const [bag, bagCap, usage] = await Promise.all([
        save.getBag(),
        save.getBagCap(),
        save.getStorageUsage(),
    ]);
    return {
        bagStacks: bag.length,
        bagCap,
        bagHasStack: bag.some(entry => entry.itemId === itemId),
        storageUsed: usage.used,
        storageCap: usage.cap,
    };
}

/**
 * Where `qty` of the item can go, or null when neither will take it — the
 * dead end the owner hit on 2026-09-12 (full bag + full storage + a reward
 * inside a cutscene you cannot refuse), and the signal that turns into the
 * make-room step.
 *
 * The bag wins ties: it is where a player looks for a prize they were just
 * handed, and it is the only one of the two they can use items out of.
 */
export function grantDestination(space: GrantSpace, qty: number): 'bag' | 'storage' | null {
    if (space.bagHasStack || space.bagStacks < space.bagCap) return 'bag';
    if (space.storageUsed + qty <= space.storageCap) return 'storage';
    return null;
}

/**
 * How many items the player must clear out of STORAGE for the grant to fit
 * there — 0 once it does. Freeing a single BAG stack always works too and
 * is usually the cheaper move, which is why the dialog leads with the bag.
 */
export function storageShortfall(space: GrantSpace, qty: number): number {
    return Math.max(0, space.storageUsed + qty - space.storageCap);
}
