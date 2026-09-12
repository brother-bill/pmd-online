import type { SaveService } from '../save/save.service';

/**
 * Where incoming items could land, read once so the service and the
 * make-room dialog answer "does it fit?" the same way.
 *
 * The two caps are counted in different units, which is the whole reason
 * this is a struct and not a boolean: the BAG is capped in distinct stacks
 * (doc 04 `bagSlots`), so an item the player already carries always fits no
 * matter the quantity, while STORAGE is capped in total item count
 * (`storageCap`), so every unit has to fit.
 *
 * `bagItemIds` rather than a stack COUNT because a whole haul is planned at
 * once (`planGrants`): two of the same berry take one slot between them, and
 * a count could not know that.
 */
export interface GrantSpace {
    /** Every distinct stack in the bag right now. */
    bagItemIds: string[];
    /** The rank tier's stack cap. */
    bagCap: number;
    /** Usable storage in use (the locked over-cap bin does NOT count). */
    storageUsed: number;
    storageCap: number;
}

/** Read the current bag/storage headroom. */
export async function readGrantSpace(save: SaveService): Promise<GrantSpace> {
    const [bag, bagCap, usage] = await Promise.all([
        save.getBag(),
        save.getBagCap(),
        save.getStorageUsage(),
    ]);
    return {
        bagItemIds: bag.map(entry => entry.itemId),
        bagCap,
        storageUsed: usage.used,
        storageCap: usage.cap,
    };
}

/**
 * Where `qty` of one item can go, or null when neither side will take it —
 * the dead end the owner hit on 2026-09-12 (full bag + full storage + a
 * reward inside a cutscene you cannot refuse), and the signal that turns
 * into the make-room step.
 *
 * The bag wins ties: it is where a player looks for something they were
 * just handed, and it is the only one of the two they can use items out of.
 */
export function grantDestination(
    space: GrantSpace,
    itemId: string,
    qty: number,
): 'bag' | 'storage' | null {
    if (space.bagItemIds.includes(itemId) || space.bagItemIds.length < space.bagCap) return 'bag';
    if (space.storageUsed + qty <= space.storageCap) return 'storage';
    return null;
}

/** The space left after placing `qty` of an item on one side. */
export function afterPlacing(
    space: GrantSpace,
    itemId: string,
    qty: number,
    destination: 'bag' | 'storage',
): GrantSpace {
    if (destination === 'bag') {
        return space.bagItemIds.includes(itemId)
            ? space
            : { ...space, bagItemIds: [...space.bagItemIds, itemId] };
    }
    return { ...space, storageUsed: space.storageUsed + qty };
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
 * How many items must leave STORAGE for this batch to fit there — 0 once it
 * does. Freeing BAG stacks works too and is usually cheaper, which is why
 * the panel leads with the bag.
 */
export function storageShortfall(
    space: GrantSpace,
    items: readonly { itemId: string; qty: number }[],
): number {
    const homeless = planGrants(space, items)
        .map((destination, i) => (destination === null ? items[i].qty : 0))
        .reduce((sum, qty) => sum + qty, 0);
    return homeless === 0 ? 0 : Math.max(0, space.storageUsed + homeless - space.storageCap);
}
