import { bagSlotDepth, limitRoomBeside, rowSlotsUsed, type SlotRow } from './item-stacking';

/**
 * The arithmetic behind Kangaskhan's quantity picker and the whole-bag
 * deposit (owner playtest 2026-09-27; the whole-bag plan is `planPoolDeposit`
 * in `storage-pools.ts` since doc 57). Pure, so the clamp the dialog shows
 * and the move the save service makes are the same numbers.
 */

/**
 * How many more of an item the bag can take under `cap` slots: the room in
 * its partial CLEAN stack, plus a full stack per free slot, and never past the
 * item's own limit when bag limits are on (doc 103). The inverse of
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
    const stackCap = bagSlotDepth(itemId);
    const roomInPartial = clean % stackCap === 0 ? 0 : stackCap - (clean % stackCap);
    // A limited item's slot has no depth, and no free slots times Infinity is NaN
    const roomInNew = cap > used ? (cap - used) * stackCap : 0;
    return Math.min(roomInPartial + roomInNew, limitRoomBeside(itemId, row?.qty ?? 0));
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
