import { BALANCE } from '../../config/balance.config';
import { clampHomeTier } from '../../config/home.config';
import { ITEM_CONFIGS, ItemCategory } from '../../types/dungeon-item-types';
import { isStackable, slotsForQty, stackCapFor } from './item-stacking';

/**
 * The two storage limits (doc 57) — the ONE place that knows which limit an
 * item counts toward and what a row of it costs there. Pure, so the counter
 * a dialog shows, the room a picker offers and the overflow the balancer
 * locks are the same numbers.
 *
 * Both limits are read off the SAME `pmdStorage` rows. Which one a row
 * counts toward is worked out from its item id every time and never stored,
 * so a re-categorised item moves limits with no migration:
 *
 * - `home` — furniture, crafting materials and tools: what you keep at home.
 *   Counted in stacks (`slotsForQty`), so a stack of up to 99 is one and a
 *   non-stackable piece is one. The limit grows with the home tier.
 * - `kangaskhan` — everything else, deposit boxes and evolution items
 *   included. Counted per copy, except the stackable throwables, which count
 *   in stacks like the home pool (22 Gravelerocks are one). The limit is the
 *   team rank's `storageCap`.
 *
 * Only `qty` counts. Locked copies (`lockedQty`) sit over the limit by
 * definition, so they count toward neither. Wardrobe pieces are not item
 * rows at all (they live in `pmdTownRecords.wardrobe`).
 */
export type StoragePool = 'kangaskhan' | 'home';

/** Every pool, in the order a counter lists them. */
export const STORAGE_POOLS: readonly StoragePool[] = ['kangaskhan', 'home'];

/**
 * "Base & garden": what you keep at home. Crafting stock and tools join the
 * furniture there (doc 53 §1.3). It is the storage dialog's tab AND the home
 * pool, so a row can never be filed under one and counted under the other.
 */
export const BASE_CATEGORIES: ReadonlySet<ItemCategory> = new Set<ItemCategory>([
    ItemCategory.Furniture,
    ItemCategory.Material,
    ItemCategory.Tool,
]);

/** A storage row as the limits see it. Only `qty` counts toward a limit. */
export interface StorageRow {
    itemId: string;
    qty: number;
    lockedQty?: number;
}

/** Each pool's limit, in that pool's own unit. */
export type StorageCaps = Readonly<Record<StoragePool, number>>;

/** Which limit an item counts toward. An id the registry does not know is Kangaskhan's. */
export function storagePoolFor(itemId: string): StoragePool {
    const category = ITEM_CONFIGS[itemId]?.category;
    return category !== undefined && BASE_CATEGORIES.has(category) ? 'home' : 'kangaskhan';
}

/**
 * Whether a row of this item costs its stacks rather than its copies: every
 * home item, and Kangaskhan's stackable throwables (Gravelerock, Geo Pebble,
 * Iron Thorn, Silver Spike, Golden Thorn), which come by the handful.
 */
export function countsByStack(itemId: string): boolean {
    if (storagePoolFor(itemId) === 'home') return true;
    return ITEM_CONFIGS[itemId]?.category === ItemCategory.Throwable && isStackable(itemId);
}

/** What `qty` copies of an item cost in its pool. */
export function storageCost(itemId: string, qty: number): number {
    if (qty <= 0) return 0;
    return countsByStack(itemId) ? slotsForQty(itemId, qty) : qty;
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
 * The largest qty of an item that fits in its pool. Counted by stack, the
 * room left in the item's partial stack is free and each free unit of the
 * limit is a full stack more; counted per copy, it is the free units. A pool
 * already over its limit takes nothing, not even into a partial stack — the
 * same rule `bagRoomFor` holds the bag to.
 */
export function storageRoomFor(
    rows: readonly StorageRow[],
    itemId: string,
    caps: StorageCaps,
): number {
    const pool = storagePoolFor(itemId);
    const used = poolUsage(rows, pool);
    const cap = caps[pool];
    if (used > cap) return 0;
    if (!countsByStack(itemId)) return cap - used;
    const stackCap = stackCapFor(itemId);
    const stored = storedQtyByItem(rows).get(itemId) ?? 0;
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
}

/**
 * Plan "deposit whole bag" against both limits: every loose copy, in bag
 * order, into its own pool until that pool is full. A full home pool does
 * not stop berries going to Kangaskhan, and the other way round. A pile the
 * limit cuts through moves as far as it fits, and stuck copies stay put —
 * the rules `planBagDeposit` had for the one limit.
 */
export function planPoolDeposit(
    bag: readonly { itemId: string; qty: number; stickyQty?: number }[],
    rows: readonly StorageRow[],
    caps: StorageCaps,
): PoolDepositPlan {
    const moves: { itemId: string; qty: number }[] = [];
    const leftover: Record<StoragePool, number> = { kangaskhan: 0, home: 0 };
    // Storage as it will be after the moves planned so far.
    const after: StorageRow[] = rows.map(row => ({ itemId: row.itemId, qty: row.qty }));
    let sticky = 0;
    for (const row of bag) {
        const stuck = Math.min(Math.max(0, row.stickyQty ?? 0), row.qty);
        sticky += stuck;
        const loose = row.qty - stuck;
        if (loose <= 0) continue;
        const qty = Math.min(loose, storageRoomFor(after, row.itemId, caps));
        if (qty > 0) {
            moves.push({ itemId: row.itemId, qty });
            after.push({ itemId: row.itemId, qty });
        }
        leftover[storagePoolFor(row.itemId)] += loose - qty;
    }
    return { moves, leftover, sticky };
}
