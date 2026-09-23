import { BALANCE } from '../../config/balance.config';
import { getItemDef } from '../../config/item-registry';

/**
 * Bag stacking rules (doc 30 §1.4) — the ONE place that knows how a pile of
 * items becomes bag slots. Never re-derive `Math.ceil(qty / 99)` anywhere
 * else: the run store, the home bag's slot cap, Kangaskhan storage and the
 * bag UI all read the layout from here so they cannot disagree about how
 * full a bag is.
 *
 * The model, in one line: **persistence stores a multiset, the slot layout
 * is derived.** A saved row is `{itemId, qty, stickyQty}` — how many you own
 * and how many of those are stuck to your paws — and `splitIntoStacks()`
 * turns that into the stacks the player actually sees. Nothing has to store
 * a stack layout, so nothing can store an INVALID one: an over-cap stack is
 * unrepresentable rather than merely unwritten, which is what keeps the
 * locked-bin normaliser (save.service) honest for free.
 *
 * Two items share a slot only when they agree on BOTH axes: same id, and
 * same stickiness. A sticky Oran Berry is a different pile from a clean one
 * — merging them would let a Cleanse Orb's worth of value ride along with a
 * stack you could otherwise spend.
 */

/** One bag/storage slot: a pile of one item, at most `stackCapFor` deep. */
export interface ItemStack {
    itemKey: string;
    count: number;
    /** Sticky (Sticky Trap): unusable, unthrowable, undroppable until cleansed. */
    sticky?: boolean;
}

/**
 * Whether copies of this item share a slot. Authored per item in
 * `item-registry.ts`; absent means NO — held items, TMs, mega stones,
 * evolution items and furniture each cost their own slot, which is the PMD
 * rule and the reason a bag of scarves is expensive.
 */
export function isStackable(itemKey: string): boolean {
    return getItemDef(itemKey)?.stackable === true;
}

/** How many of this item one slot holds: 99 for stackables, 1 otherwise. */
export function stackCapFor(itemKey: string): number {
    return isStackable(itemKey) ? BALANCE.itemStackCap : 1;
}

/** Slots `qty` of this item occupies — the overflow stack costs a slot too. */
export function slotsForQty(itemKey: string, qty: number): number {
    if (qty <= 0) return 0;
    return Math.ceil(qty / stackCapFor(itemKey));
}

/**
 * The slot layout for a saved row. Sticky copies come FIRST so the bag shows
 * what you cannot spend before what you can, and they never merge with the
 * clean copies of the same item.
 */
export function splitIntoStacks(itemKey: string, qty: number, stickyQty = 0): ItemStack[] {
    const stacks: ItemStack[] = [];
    const cap = stackCapFor(itemKey);
    const sticky = Math.max(0, Math.min(Math.floor(stickyQty), Math.floor(qty)));
    const clean = Math.max(0, Math.floor(qty)) - sticky;
    for (let left = sticky; left > 0; left -= cap) {
        stacks.push({ itemKey, count: Math.min(cap, left), sticky: true });
    }
    for (let left = clean; left > 0; left -= cap) {
        stacks.push({ itemKey, count: Math.min(cap, left) });
    }
    return stacks;
}

/** Total slots a whole bag occupies. */
export function slotsUsed(stacks: readonly ItemStack[]): number {
    return stacks.reduce((sum, s) => sum + slotsForQty(s.itemKey, s.count), 0);
}

/**
 * Fold a slot layout back into saved rows — the inverse of
 * `splitIntoStacks`, used when a run's bag comes home. Deterministic order
 * (first appearance) so a save round-trip is stable.
 */
export function collapseStacks(
    stacks: readonly ItemStack[],
): { itemId: string; qty: number; stickyQty: number }[] {
    const rows = new Map<string, { itemId: string; qty: number; stickyQty: number }>();
    for (const stack of stacks) {
        if (stack.count <= 0) continue;
        const row = rows.get(stack.itemKey) ?? { itemId: stack.itemKey, qty: 0, stickyQty: 0 };
        row.qty += stack.count;
        if (stack.sticky) row.stickyQty += stack.count;
        rows.set(stack.itemKey, row);
    }
    return [...rows.values()];
}

/** What `addStacked` did: how many landed, and the layout after. */
export interface StackAddResult {
    stacks: ItemStack[];
    /** Items that fit. Less than requested means the slot cap bit. */
    added: number;
}

/**
 * Add `count` of an item to a slot layout under a slot cap.
 *
 * Order matters and is the pressure: partial CLEAN stacks of the same item
 * top up first (free), and only then does a new stack open — which costs a
 * slot, and fails when there is none. Sticky stacks are never topped up: a
 * fresh pickup is not stuck, and merging it into a sticky pile would glue it
 * down by accident.
 *
 * `added` short of `count` is the caller's signal to run the full-bag
 * swap/leave prompt rather than silently eating the remainder.
 */
export function addStacked(
    stacks: readonly ItemStack[],
    itemKey: string,
    count: number,
    slotCap: number,
): StackAddResult {
    const next = stacks.map(s => ({ ...s }));
    if (count <= 0) return { stacks: next, added: 0 };
    const cap = stackCapFor(itemKey);
    let left = Math.floor(count);
    let added = 0;

    for (const stack of next) {
        if (left <= 0) break;
        if (stack.itemKey !== itemKey || stack.sticky) continue;
        const room = cap - stack.count;
        if (room <= 0) continue;
        const take = Math.min(room, left);
        stack.count += take;
        left -= take;
        added += take;
    }

    while (left > 0 && slotsUsed(next) < slotCap) {
        const take = Math.min(cap, left);
        next.push({ itemKey, count: take });
        left -= take;
        added += take;
    }

    return { stacks: next, added };
}

/** A saved bag row as the slot rules see it — `stickyQty` absent is none stuck. */
export interface SlotRow {
    itemId: string;
    qty: number;
    stickyQty?: number;
}

/**
 * Bag slots a set of saved rows occupies. NOT `rows.length`: 120 Oran
 * Berries are two slots, three Power Bands are three, and a sticky pile
 * never shares a slot with its clean twin.
 */
export function rowSlotsUsed(rows: readonly SlotRow[]): number {
    return rows.reduce(
        (sum, row) => sum + slotsUsed(splitIntoStacks(row.itemId, row.qty, row.stickyQty ?? 0)),
        0,
    );
}

/**
 * Whether `qty` more of an item fits in a bag of these rows under `cap`
 * slots: a partial CLEAN stack absorbs some for free, and whatever is left
 * needs new slots. Sticky copies are excluded from the topping-up — a
 * delivery does not merge into a pile you can't spend.
 *
 * The one answer to "does it fit?" — `SaveService.addToBag` refuses on it
 * and the grant planner (`grant-space.ts`) routes on it, so the planner can
 * never pick the bag for an item the bag then turns away. (It used to count
 * distinct rows, and a bag with a 99-stack or two of one scarf routed a
 * fished piece to a bag that refused it — owed, with storage empty.)
 */
export function rowsFit(
    rows: readonly SlotRow[],
    itemId: string,
    qty: number,
    cap: number,
): boolean {
    const row = rows.find(r => r.itemId === itemId);
    const clean = row ? Math.max(0, row.qty - (row.stickyQty ?? 0)) : 0;
    const stackCap = stackCapFor(itemId);
    const roomInPartial = clean % stackCap === 0 ? 0 : stackCap - (clean % stackCap);
    const needsNew = Math.max(0, qty - roomInPartial);
    return rowSlotsUsed(rows) + Math.ceil(needsNew / stackCap) <= cap;
}
