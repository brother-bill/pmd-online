import { BALANCE } from '../../config/balance.config';
import { bagLimitFor } from '../../config/bag-limits.config';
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
 *
 * **Bag limits (doc 104).** While `BALANCE.bagLimits.enabled` is off, a bag
 * slot holds `stackCapFor` copies. On, it holds `bagLimitFor` of them, and
 * nothing else changes: the next copy opens another slot, and a bag with no
 * free slot is full (`bagSlotDepth` is the only place the two rules differ).
 * A bag may need more slots than it has, because it is older than the limits
 * (`splitDeepPiles`). It keeps every copy and takes nothing new until it fits.
 * Setting out is the one other rule: the town bag puts at most one stack of
 * each item in a run (`setOutExtras`).
 *
 * Storage does not read the bag's rules: `storage-pools.ts` counts for itself.
 */

/** One bag slot: a pile of one item, at most `bagSlotDepth` deep. */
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

/**
 * A full stack of this item: 99 for stackables, 1 otherwise. Trades count in
 * these whatever the bag's limits are; the bag asks `bagSlotDepth`, and
 * storage `storageStackCap` (`storage-pools.ts`).
 */
export function stackCapFor(itemKey: string): number {
    return isStackable(itemKey) ? BALANCE.itemStackCap : 1;
}

/** How many a bag slot holds of this item, or undefined while limits are off or it does not stack. */
export function activeBagLimit(itemKey: string): number | undefined {
    return BALANCE.bagLimits.enabled ? bagLimitFor(itemKey) : undefined;
}

/** How many copies of this item one BAG slot holds: its limit, or a full stack while limits are off. */
export function bagSlotDepth(itemKey: string): number {
    return activeBagLimit(itemKey) ?? stackCapFor(itemKey);
}

/** Bag slots `qty` of this item occupies — the overflow stack costs a slot too. */
export function slotsForQty(itemKey: string, qty: number): number {
    if (qty <= 0) return 0;
    return Math.max(1, Math.ceil(qty / bagSlotDepth(itemKey)));
}

/**
 * The slot layout for a saved row. Sticky copies come FIRST so the bag shows
 * what you cannot spend before what you can, and they never merge with the
 * clean copies of the same item.
 */
export function splitIntoStacks(itemKey: string, qty: number, stickyQty = 0): ItemStack[] {
    const stacks: ItemStack[] = [];
    const cap = bagSlotDepth(itemKey);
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
 * With bag limits on, a bag that already needs more slots than `slotCap`
 * takes nothing, not even onto a partial stack (doc 104 §7).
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
    if (BALANCE.bagLimits.enabled && slotsUsed(next) > slotCap) return { stacks: next, added: 0 };
    const cap = bagSlotDepth(itemKey);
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
    const stackCap = bagSlotDepth(itemId);
    const roomInPartial = clean % stackCap === 0 ? 0 : stackCap - (clean % stackCap);
    const needsNew = Math.max(0, qty - roomInPartial);
    return rowSlotsUsed(rows) + slotsForQty(itemId, needsNew) <= cap;
}

/**
 * What a town bag over its slots sends to storage (doc 104 §7): the copies of
 * each row that leave, so that as many stacks as fit stay. Empty for a bag that
 * fits, and while limits are off.
 *
 * One stack goes at a time, from the item that takes the most slots, its
 * smallest stack first, so what goes is a hoard's extra stacks and every item
 * keeps one for as long as it can. A tie goes to the row further down. Stuck
 * copies stay, and so does any row `mayLeave` refuses.
 */
export function bagOverflow(
    rows: readonly SlotRow[],
    cap: number,
    mayLeave: (itemId: string) => boolean = () => true,
): { itemId: string; qty: number }[] {
    if (!BALANCE.bagLimits.enabled) return [];
    let over = rowSlotsUsed(rows) - cap;
    const piles = rows.map(row => {
        const stacks = splitIntoStacks(row.itemId, row.qty, row.stickyQty);
        const loose = mayLeave(row.itemId) ? stacks.filter(stack => !stack.sticky).map(stack => stack.count) : [];
        return { itemId: row.itemId, slots: stacks.length, loose, qty: 0 };
    });
    for (; over > 0; over--) {
        const [most] = piles.filter(pile => pile.loose.length > 0).reverse().sort((a, b) => b.slots - a.slots);
        if (!most) break;
        most.qty += most.loose.pop() ?? 0;
        most.slots--;
    }
    return piles.filter(pile => pile.qty > 0).map(({ itemId, qty }) => ({ itemId, qty }));
}

/**
 * What a team setting out leaves behind (doc 104 §7, owner 2026-12-25): the
 * loose copies of each row past ONE stack of that item, counting what the run
 * bag already holds (a resumed run's). Empty while limits are off.
 *
 * Only an item with a limit is held to a stack, so held items, TMs and
 * everything else that does not stack all go in, as before. So do stuck
 * copies: they are stuck to the bag, and storage cannot take them.
 */
export function setOutExtras(
    rows: readonly SlotRow[],
    inRun: readonly ItemStack[] = [],
): { itemId: string; qty: number }[] {
    return rows.flatMap(({ itemId, qty, stickyQty = 0 }) => {
        const stack = activeBagLimit(itemId);
        if (stack === undefined) return [];
        const held = inRun.reduce((sum, s) => (s.itemKey === itemId && !s.sticky ? sum + s.count : sum), 0);
        const extra = qty - stickyQty - Math.max(0, stack - held);
        return extra > 0 ? [{ itemId, qty: Math.min(extra, qty - stickyQty) }] : [];
    });
}

/** What `spendStacks` did: the layout after, and how many actually came off. */
export interface StackSpendResult {
    stacks: ItemStack[];
    /** Less than asked for when the loose piles ran out. */
    removed: number;
}

/**
 * Take `count` of an item off a slot layout: the ONE rule for which stack a
 * use, throw, give, sale or drop spends (player report 2026-12-17, owner
 * 2026-12-19). Before it, removal walked the stacks in bag order, so with
 * Oran Berries at ×99 and ×1, eating from the ×1 you had picked took one off
 * the ×99 and left both stacks standing.
 *
 * 1. The stack the player PICKED (`fromIndex`) pays first, when it still is
 *    a loose stack of this item. A stale index (the bag was sorted, or the
 *    stack spent, while the action waited) names nothing and falls through.
 * 2. Then the SMALLEST loose stacks, so the odd ×1 goes before a full ×99.
 *    A tie goes to the later stack, the overflow, which keeps the earlier
 *    layout where it was.
 * 3. Then the partial clean stacks of the item merge (`mergeLooseStacks`).
 *
 * Sticky piles are never spent: they cannot be used, thrown or given, so a
 * Reviver Seed stuck to your paws must not quietly pay for the one you meant
 * to spend. A stack emptied frees its slot.
 *
 * Pure, so a check can run it on a copy (`hasRoomForSwap`) and agree with
 * the real spend.
 */
export function spendStacks(
    stacks: readonly ItemStack[],
    itemKey: string,
    count: number,
    fromIndex?: number,
): StackSpendResult {
    const next = stacks.map(s => ({ ...s }));
    let left = Math.max(0, Math.floor(count));
    let removed = 0;
    const loose = (index: number): boolean => {
        const stack = next[index];
        return !!stack && stack.itemKey === itemKey && !stack.sticky && stack.count > 0;
    };
    const take = (index: number): void => {
        const stack = next[index];
        const n = Math.min(stack.count, left);
        stack.count -= n;
        left -= n;
        removed += n;
    };
    if (fromIndex !== undefined && Number.isInteger(fromIndex) && loose(fromIndex)) {
        take(fromIndex);
    }
    const order = next
        .map((_, index) => index)
        .filter(loose)
        .sort((a, b) => next[a].count - next[b].count || b - a);
    for (const index of order) {
        if (left <= 0) break;
        take(index);
    }
    return { stacks: mergeLooseStacks(next.filter(s => s.count > 0), itemKey), removed };
}

/**
 * Pour the clean stacks of one item together, in bag order, so split
 * partials become one (×98 and ×1 → ×99) and a stack left empty frees its
 * slot. The stacks keep their places: the first one fills to the cap, the
 * next takes the rest. Merging only ever frees slots, so it needs no room.
 * Sticky piles stay apart (see the header), and an item that does not stack
 * has nothing to merge.
 *
 * Every copy survives, whatever layout comes in: a pile deeper than a slot
 * spills into stacks of its own, never cut to the cap.
 */
export function mergeLooseStacks(stacks: readonly ItemStack[], itemKey: string): ItemStack[] {
    const cap = bagSlotDepth(itemKey);
    const isLoose = (s: ItemStack) => s.itemKey === itemKey && !s.sticky;
    if (cap <= 1) return stacks.map(s => ({ ...s }));
    let total = stacks.reduce((sum, s) => (isLoose(s) ? sum + Math.max(0, s.count) : sum), 0);
    const merged: ItemStack[] = [];
    for (const stack of stacks) {
        if (!isLoose(stack)) {
            merged.push({ ...stack });
            continue;
        }
        if (total <= 0) continue;
        const count = Math.min(cap, total);
        total -= count;
        merged.push({ ...stack, count });
    }
    if (total > 0) merged.push(...splitIntoStacks(itemKey, total));
    return merged;
}

/**
 * A layout whose piles may be deeper than a slot (99 Reviver Seeds in one, in a
 * bag parked before the limits), laid out again: every copy of such an item, in
 * as few slots as hold them, where its first pile stood. Loose and stuck copies
 * stay apart, and an item with no pile too deep keeps the stacks it has.
 */
export function splitDeepPiles(stacks: readonly ItemStack[]): ItemStack[] {
    const alike = (a: ItemStack, b: ItemStack) => a.itemKey === b.itemKey && !!a.sticky === !!b.sticky;
    const deep = stacks.filter(stack => stack.count > bagSlotDepth(stack.itemKey));
    return stacks.flatMap((stack, index) => {
        if (!deep.some(pile => alike(pile, stack))) return [{ ...stack }];
        if (stacks.findIndex(other => alike(other, stack)) !== index) return [];
        const total = stacks.reduce((sum, other) => (alike(other, stack) ? sum + other.count : sum), 0);
        return splitIntoStacks(stack.itemKey, total, stack.sticky ? total : 0);
    });
}
