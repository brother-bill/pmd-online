import { rowSlotsUsed, stackCapFor, type SlotRow } from './item-stacking';

/**
 * The arithmetic behind Kangaskhan's quantity picker and the whole-bag
 * deposit (owner playtest 2026-09-27). Pure, so the clamp the dialog shows
 * and the move the save service makes are the same numbers.
 */

/**
 * How many more of an item the bag can take under `cap` slots: the room in
 * its partial CLEAN stack, plus a full stack per free slot. The inverse of
 * `rowsFit` — every qty up to this answer fits, and one more does not — so
 * the picker can never offer a withdrawal `addToBag` then refuses.
 */
export function bagRoomFor(rows: readonly SlotRow[], itemId: string, cap: number): number {
    const used = rowSlotsUsed(rows);
    // A bag already over its cap (reward grants bypass it) takes nothing,
    // not even into a partial stack: `rowsFit` refuses that too.
    if (used > cap) return 0;
    const row = rows.find(r => r.itemId === itemId);
    const clean = row ? Math.max(0, row.qty - (row.stickyQty ?? 0)) : 0;
    const stackCap = stackCapFor(itemId);
    const roomInPartial = clean % stackCap === 0 ? 0 : stackCap - (clean % stackCap);
    return roomInPartial + (cap - used) * stackCap;
}

/**
 * The picker's upper bound: what can move, clamped to where it is going.
 *
 * Floored at ONE while anything can move at all. A destination with no room
 * still gets a picker at 1, so the press is answered by the refusal that
 * says why (the vault-full line) or by the make-room panel a withdrawal
 * offers — rather than by a control that is silently stuck at nothing.
 */
export function pickerMax(movable: number, room: number): number {
    if (movable <= 0) return 0;
    return Math.max(1, Math.min(movable, room));
}

/** Step the picker by `delta`, clamped to 1…`max`. */
export function stepQty(qty: number, delta: number, max: number): number {
    return clampQty(qty + delta, max);
}

/** Hold a picked quantity to 1…`max` (a refresh can shrink `max` under it). */
export function clampQty(qty: number, max: number): number {
    if (max <= 0) return 0;
    return Math.max(1, Math.min(max, Math.floor(qty)));
}

/** What a whole-bag deposit will move, and what it has to leave behind. */
export interface BagDepositPlan {
    moves: { itemId: string; qty: number }[];
    /** Loose copies the vault had no room for. */
    leftover: number;
    /** Stuck copies, which never leave the bag (doc 30 §1.4). */
    sticky: number;
}

/**
 * Plan "deposit whole bag": every loose copy, in bag order, until the vault
 * is full. A pile the cap cuts through moves as far as it fits — the point
 * is to unpack, and leaving a whole pile behind because its last copy did
 * not fit would unpack less. Stuck copies stay put, the same rule
 * `removeFromBag` enforces for a single deposit.
 */
export function planBagDeposit(
    bag: readonly { itemId: string; qty: number; stickyQty?: number }[],
    room: number,
): BagDepositPlan {
    const moves: { itemId: string; qty: number }[] = [];
    let left = Math.max(0, room);
    let leftover = 0;
    let sticky = 0;
    for (const row of bag) {
        const stuck = Math.min(Math.max(0, row.stickyQty ?? 0), row.qty);
        sticky += stuck;
        const loose = row.qty - stuck;
        if (loose <= 0) continue;
        const qty = Math.min(loose, left);
        if (qty > 0) moves.push({ itemId: row.itemId, qty });
        left -= qty;
        leftover += loose - qty;
    }
    return { moves, leftover, sticky };
}
