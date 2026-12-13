import { ITEM_REGISTRY, getItemDef } from '../../../../shared/config/item-registry';
import { itemRestoresOneMove } from '../../../../shared/lib/items/item-target';
import type { MoveRestoreSlot } from '../../../../shared/lib/items/item-target';
import { logLine, type LogLine } from '../../../../shared/lib/log-line/log-line';

/**
 * Restoring PP from the move's side (#6373 part 1, owner 2026-12-12).
 *
 * The bag's path asks "which item?" first and "which move?" last. A player
 * whose move just ran dry asks the other way round: "what in my bag fixes
 * THIS move?". This module answers that question, pure and Angular-free, so
 * the ground menu's "Restore ‹move›'s PP" page and its specs read one list.
 *
 * It never chooses for the player. It lists, orders and points the cursor;
 * an item is spent only by a press on its row (doc 06, "Restoring PP").
 */

/** A bag stack, as the run's inventory carries it (`InventoryItem` satisfies it). */
export interface PpRestoreStack {
    itemKey: string;
    count: number;
    sticky?: boolean;
}

/** One row of the restore page: an item that can put PP back into the move. */
export interface PpRestoreOffer {
    itemKey: string;
    /** Clean stacks' total: what the player can spend. The stuck count when `refusal` is set. */
    count: number;
    /** PP put back into one move, or 'all' for an item that refills every move (Max Elixir). */
    amount: number | 'all';
    /** Every stack of this item is stuck to the bag (doc 30 §1.4): listed, and refused with the bag's reason. */
    refusal: LogLine | null;
}

/**
 * The bag's PP items that can help `slot`, one row per item key.
 *
 * A move that is already full has nothing to take, so it gets no offers.
 * Single-move items come first, cheapest first (`sellPrice`, then registry
 * order), so a Leppa Berry is offered before an Elixir; items that refill
 * every move (Max Elixir) come last: spending one on a single dry move is a
 * choice the player can make, never the one the cursor makes for them.
 */
export function ppRestoreOffers(
    inventory: readonly PpRestoreStack[],
    slot: MoveRestoreSlot,
): PpRestoreOffer[] {
    if (!(slot.maxPp > 0) || slot.currentPp >= slot.maxPp) return [];
    const tally = new Map<string, { clean: number; stuck: number }>();
    for (const stack of inventory) {
        if (getItemDef(stack.itemKey)?.effect.kind !== 'restore-pp' || stack.count <= 0) continue;
        const entry = tally.get(stack.itemKey) ?? { clean: 0, stuck: 0 };
        if (stack.sticky) entry.stuck += stack.count;
        else entry.clean += stack.count;
        tally.set(stack.itemKey, entry);
    }
    const offers: PpRestoreOffer[] = [];
    for (const [itemKey, { clean, stuck }] of tally) {
        const def = getItemDef(itemKey);
        if (def?.effect.kind !== 'restore-pp') continue;
        offers.push({
            itemKey,
            count: clean > 0 ? clean : stuck,
            amount: def.effect.amount,
            // The bag's own words for a stuck pile, so the line this row logs
            // is the line choosing the stack in the bag logs.
            refusal: clean > 0 ? null : logLine('story.bag.sticky.blocked', { item: def.name }),
        });
    }
    return offers.sort(compareOffers);
}

const REGISTRY_ORDER = new Map(Object.keys(ITEM_REGISTRY).map((id, index) => [id, index]));

function compareOffers(a: PpRestoreOffer, b: PpRestoreOffer): number {
    const allA = !itemRestoresOneMove(getItemDef(a.itemKey));
    const allB = !itemRestoresOneMove(getItemDef(b.itemKey));
    if (allA !== allB) return allA ? 1 : -1;
    const price = (getItemDef(a.itemKey)?.sellPrice ?? 0) - (getItemDef(b.itemKey)?.sellPrice ?? 0);
    if (price !== 0) return price;
    return (REGISTRY_ORDER.get(a.itemKey) ?? 0) - (REGISTRY_ORDER.get(b.itemKey) ?? 0);
}

/** Does this offer refill every move rather than one? */
export function offerRestoresAll(offer: PpRestoreOffer): boolean {
    return offer.amount === 'all';
}

/**
 * Where the restore page's cursor opens: the first single-move offer the
 * player can spend. An item that refills every move is the default only
 * when nothing else can be spent; with nothing spendable at all, row 0.
 */
export function defaultPpOfferIndex(offers: readonly PpRestoreOffer[]): number {
    const usable = (offer: PpRestoreOffer) => offer.refusal === null;
    const single = offers.findIndex(offer => usable(offer) && !offerRestoresAll(offer));
    if (single >= 0) return single;
    return Math.max(0, offers.findIndex(usable));
}

/** The PP fields `emptiestMoveIndex` reads: a move slot or a restore row. */
export interface PpGauge {
    currentPp: number;
    maxPp: number;
}

/** A slot's PP as a share of its maximum, or null when it has nothing to take (full, or no PP at all). */
function emptiness(slot: PpGauge): number | null {
    if (!(slot.maxPp > 0) || slot.currentPp >= slot.maxPp) return null;
    return Math.max(0, slot.currentPp) / slot.maxPp;
}

/**
 * The slot a single-move PP item most likely wants: the first slot that is
 * not full, with the lowest currentPp / maxPp; the earliest slot wins a tie.
 * With every slot full (or none), row 0, as before.
 */
export function emptiestMoveIndex(rows: readonly PpGauge[]): number {
    let best = -1;
    let bestShare = Infinity;
    rows.forEach((row, index) => {
        const share = emptiness(row);
        if (share !== null && share < bestShare) {
            best = index;
            bestShare = share;
        }
    });
    return Math.max(0, best);
}

/**
 * The party member a PP item most likely wants: the one whose emptiest move
 * is the emptiest. The earliest member (the leader) wins a tie, and a party
 * with nothing to restore keeps the leader on row 0.
 */
export function emptiestMemberIndex(
    members: readonly { moveSlots?: readonly PpGauge[] }[],
): number {
    let best = -1;
    let bestShare = Infinity;
    members.forEach((member, index) => {
        const slots = member.moveSlots ?? [];
        const share = emptiness(slots[emptiestMoveIndex(slots)] ?? { currentPp: 0, maxPp: 0 });
        if (share !== null && share < bestShare) {
            best = index;
            bestShare = share;
        }
    });
    return Math.max(0, best);
}
