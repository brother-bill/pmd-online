import { RUN_LOADOUT_LIMITS, type RunItemRow, type RunLoadout } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { splitIntoStacks, type ItemStack } from './item-stacking';

/**
 * A run bag on the wire (#6247): the `{ itemId, qty }` rows pmd-contracts'
 * `RunLoadoutSchema` takes, one per bag slot, in bag order. The loadout a
 * run grant carries at entry and the bag and loot of a Rest and leave are
 * all this one shape.
 *
 * Read off the run store's stacks as they are. A pile deeper than 99 is one
 * slot in the bag (doc 103 §8) and several rows here, because the server
 * expects 99 to a row at most.
 * A stack the wire cannot carry is left out rather than sent: one with no
 * item or no copies, or an id longer than the contract's bound. A bag longer
 * than the contract's row bound keeps its first rows. Both would otherwise
 * make the whole request a 400, and the request is the run grant: a bag that
 * cannot be described must never cost the entry its grant.
 */
export function runItemRows(stacks: readonly Pick<ItemStack, 'itemKey' | 'count'>[]): RunLoadout {
    const rows: RunItemRow[] = [];
    for (const stack of stacks) {
        if (!wireItemId(stack.itemKey)) continue;
        let left = Math.min(Math.floor(stack.count), RUN_LOADOUT_LIMITS.rowQtyMax);
        for (; left >= 1 && rows.length < RUN_LOADOUT_LIMITS.rows; left -= BALANCE.itemStackCap) {
            rows.push({ itemId: stack.itemKey, qty: Math.min(left, BALANCE.itemStackCap) });
        }
    }
    return rows;
}

/**
 * What `bag` holds beyond `carriedIn`, laid out in slots (`splitIntoStacks`):
 * a Rest and leave's loot, the items the run picked up since its entry. An
 * item the run used up or dropped is not "negative loot"; it is simply not
 * in the bag. Ordered by first appearance in `bag`.
 */
export function runItemRowsBeyond(bag: RunLoadout, carriedIn: RunLoadout): RunLoadout {
    const carried = totals(carriedIn);
    const stacks: ItemStack[] = [];
    for (const [itemId, qty] of totals(bag)) {
        const gained = qty - (carried.get(itemId) ?? 0);
        if (gained > 0) stacks.push(...splitIntoStacks(itemId, gained));
    }
    return runItemRows(stacks);
}

function totals(rows: RunLoadout): Map<string, number> {
    const byItem = new Map<string, number>();
    for (const row of rows) byItem.set(row.itemId, (byItem.get(row.itemId) ?? 0) + row.qty);
    return byItem;
}

function wireItemId(itemId: unknown): itemId is string {
    return typeof itemId === 'string' && itemId.length > 0 && itemId.length <= RUN_LOADOUT_LIMITS.itemIdChars;
}
