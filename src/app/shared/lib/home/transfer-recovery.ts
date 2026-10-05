import type {
    PmdFurnitureTransfer,
    PmdFurnitureTransferOutcome,
} from '../../../core/services/database/database.service';

/**
 * What to do about a furniture transfer nobody finished (doc 22 §5.4).
 *
 * A transfer moves one piece between the player's things and the home, and
 * that is two writes in two RxDB collections. The editor compensates when
 * the second write REFUSES, but a process that dies between them — or a
 * compensating write that itself fails — leaves the save in a state neither
 * side agreed to. Historically that meant an extra copy: the piece placed in
 * the room AND still counted in the storeroom.
 *
 * The ledger row (`pmdFurnitureTransfers`) records both facts needed to tell
 * the halves apart afterwards, so this is a READ, not a guess:
 *
 * - `instanceId` in the layout → the home write landed.
 * - owned count vs `expectOwned` → the inventory write landed.
 *
 * Guessing is what costs the player something. Assume "it completed" and an
 * interrupted place duplicates the piece; assume "it never started" and an
 * interrupted pick-up destroys it. Four combinations, one answer each, and
 * the answer always restores the same invariant: ONE copy of the piece, on
 * exactly one side of the transfer.
 *
 * Pure on purpose — the decision is the part worth testing exhaustively, and
 * it is separable from the writes that carry it out.
 */

/** The state of the world a resumed transfer is read against. */
export interface TransferWorldState {
    /** Is this transfer's placement in the home layout right now? */
    placed: boolean;
    /**
     * Copies owned across bag + storage right now, locked over-cap copies
     * included — the same count the editor's palette shows, because that is
     * the number `expectOwned` was captured from.
     */
    owned: number;
}

/**
 * - `settle`  — nothing to repair; the row is closed as it stands.
 * - `debit`   — take one copy out of the player's things.
 * - `credit`  — hand one copy back (storeroom, cap-aware).
 * - `unplace` — remove the stale placement from the home layout.
 */
export interface TransferRepair {
    action: 'settle' | 'debit' | 'credit' | 'unplace';
    outcome: PmdFurnitureTransferOutcome;
}

type OpenTransfer = Pick<PmdFurnitureTransfer, 'direction' | 'expectOwned'>;

export function decideTransferRepair(
    row: OpenTransfer,
    state: TransferWorldState,
): TransferRepair {
    // Placing: the home write leads, the debit follows.
    if (row.direction === 'to-home') {
        if (state.placed) {
            // The duplicate this whole mechanism exists for: the piece is in
            // the room and still on the shelf. Finish the transfer forward.
            return state.owned > row.expectOwned
                ? { action: 'debit', outcome: 'debited' }
                : { action: 'settle', outcome: 'completed' };
        }
        // No placement. Either nothing landed (the common interruption, since
        // the home write is first), or the debit landed and the layout was
        // rolled back afterwards — which loses the piece. The row carries no
        // geometry to re-place it with, so the piece goes back on the shelf.
        return state.owned > row.expectOwned
            ? { action: 'settle', outcome: 'rolled-back' }
            : { action: 'credit', outcome: 'credited' };
    }

    // Picking up: the credit leads, the home write follows.
    if (state.placed) {
        // Handed back and still standing in the room — the same duplicate,
        // arrived at from the other side.
        return state.owned >= row.expectOwned
            ? { action: 'unplace', outcome: 'unplaced' }
            : { action: 'settle', outcome: 'rolled-back' };
    }
    // Gone from the room. Either it reached the player's things (done) or it
    // reached nowhere at all, which is the one case that destroys a piece.
    return state.owned >= row.expectOwned
        ? { action: 'settle', outcome: 'completed' }
        : { action: 'credit', outcome: 'credited' };
}

/**
 * Count one furniture id across a bag and a storeroom the way the editor's
 * catalogue does: locked over-cap copies are OWNED, they are just not
 * withdrawn yet, and leaving them out would read a full storeroom as a
 * missing credit and hand the player a second piece.
 */
export function ownedCopies(
    itemId: string,
    stacks: { itemId: string; qty?: number; lockedQty?: number }[],
): number {
    return stacks
        .filter(stack => stack.itemId === itemId)
        .reduce((total, stack) => total + (stack.qty ?? 0) + (stack.lockedQty ?? 0), 0);
}

/**
 * Rooms as the SAVE holds them, not as the editor models them: `pmdHome.rooms`
 * is a free-form array by design (a nested schema would cost a version bump
 * per furniture field), so both readers below pick their way through it
 * rather than trusting a shape.
 */
type LooseRooms = readonly unknown[] | undefined;

/** One string field of every placement in these rooms. */
function placedField(rooms: LooseRooms, field: 'instanceId' | 'furnitureId'): Set<string> {
    const ids = new Set<string>();
    for (const room of rooms ?? []) {
        const placed = (room as Record<string, unknown> | null)?.['placed'];
        if (!Array.isArray(placed)) continue;
        for (const item of placed) {
            const id = (item as Record<string, unknown> | null)?.[field];
            if (typeof id === 'string') ids.add(id);
        }
    }
    return ids;
}

function placedInstanceIds(rooms: LooseRooms): Set<string> {
    return placedField(rooms, 'instanceId');
}

/**
 * Which placement a layout write moves, read out of the write itself.
 *
 * The transfer's two sides are asked for by the editor as "here is the whole
 * new layout", so the piece that is moving is the difference between the old
 * layout and the new one. Taking it from the diff rather than from an extra
 * argument is what makes every layout write journalled by construction: a
 * call site cannot forget to name the instance, and a write that moves no
 * piece (a swatch, a garden roll) identifies itself as not-a-transfer.
 *
 * Only a single-piece difference counts. A multi-piece write is a layout
 * rewrite — tier growth, a restore — and not a transfer this can repair.
 */
export function movedInstance(before: LooseRooms, after: LooseRooms): {
    added?: string;
    removed?: string;
} {
    const was = placedInstanceIds(before);
    const now = placedInstanceIds(after);
    const added = [...now].filter(id => !was.has(id));
    const removed = [...was].filter(id => !now.has(id));
    return {
        ...(added.length === 1 && removed.length === 0 ? { added: added[0] } : {}),
        ...(removed.length === 1 && added.length === 0 ? { removed: removed[0] } : {}),
    };
}

/** Is `instanceId` placed anywhere in these rooms? */
export function isPlaced(rooms: LooseRooms, instanceId: string): boolean {
    return placedInstanceIds(rooms).has(instanceId);
}

/**
 * Is a piece of this FURNITURE id placed anywhere in these rooms? A placed
 * piece is still owned — it left the bag for the room — which is what the
 * workshop shelf asks of the Crafting Table (doc 53 §2.3).
 */
export function isFurniturePlaced(rooms: LooseRooms, furnitureId: string): boolean {
    return placedField(rooms, 'furnitureId').has(furnitureId);
}
