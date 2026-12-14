import { SaveStampSchema, type SaveSlotId, type SaveStamp } from '@singularity/pmd-contracts';
import { activeSaveSlot, slotScopedKey } from '../save-slots/save-slot-pointer';

/**
 * The slot's lineage stamp, the client's half (parent #5690; contract:
 * `SaveStampSchema` in pmd-contracts' save-signature).
 *
 * api-time signs a statement about a save it holds ("account A's slot N, at
 * revision R, had these figures") and hands it back with its save answers
 * (`SaveResponse.verifiedBase`) and inside an exported file
 * (`POST /pmd/save/export`). The device keeps the latest one per slot and
 * copies it into every save it builds as `verifiedBase`, unchanged, so a save
 * played on since still names the verified state it grew from.
 *
 * - **Written** from a save answer about this account and slot (PUT, GET,
 *   export; `stampFromAnswer`), and on every import into the slot: a cloud
 *   restore takes the stamp the server sent with it, and a loaded file keeps
 *   its own (`stampForSlot`). An import whose save carries none leaves the
 *   slot unstamped.
 * - **Kept** through local play: nothing else writes it.
 * - **Cleared** when the slot's database is thrown away (a reset, "start a
 *   new save", the recovery screen's recreate), since the save it described
 *   is gone with it.
 * - **Per slot**: one key per slot (`slotScopedKey`), and a stamp naming
 *   another slot is never written or read here, so slot 2's stamp is never
 *   copied into slot 1's save. The contract reads such a copy as a
 *   signature mismatch for slot 1.
 *
 * The game never verifies a stamp: that is api-time's and the admin tools'.
 *
 * ## localStorage, not RxDB
 *
 * For `save-revision.ts`'s reason: the stamp is written at the moment a save
 * is adopted, which is when every RxDB collection is wiped and refilled. And
 * a stamp is a fact about the slot's lineage, not part of the save's content:
 * `saveContentJson` leaves it out, so a new stamp alone never reads as a
 * changed save.
 */
export const VERIFIED_BASE_KEY = 'pmd.sync.verifiedBase';

/** Where `slot`'s stamp lives: slot 1 the bare key, as every slot-scoped note. */
export function verifiedBaseKey(slot: SaveSlotId = activeSaveSlot()): string {
    return slotScopedKey(VERIFIED_BASE_KEY, slot);
}

/** `stamp` when it is a well-formed stamp of `slot`, else null. */
export function stampForSlot(stamp: unknown, slot: SaveSlotId): SaveStamp | null {
    if (stamp === undefined || stamp === null) return null;
    const parsed = SaveStampSchema.safeParse(stamp);
    return parsed.success && parsed.data.slot === slot ? parsed.data : null;
}

/**
 * The stamp a save answer carries (`verifiedBase` beside the blob, or inside
 * the save of an export), when it is about `accountId`'s `slot`; null for
 * none, a malformed one, or one about another account or slot.
 */
export function stampFromAnswer(stamp: unknown, accountId: number, slot: SaveSlotId): SaveStamp | null {
    const read = stampForSlot(stamp, slot);
    return read && read.accountId === accountId ? read : null;
}

/** `slot`'s stamp, or null when it has none (or what is stored is not one of its). */
export function readVerifiedBase(slot: SaveSlotId = activeSaveSlot()): SaveStamp | null {
    try {
        const raw = localStorage.getItem(verifiedBaseKey(slot));
        return raw ? stampForSlot(JSON.parse(raw), slot) : null;
    } catch {
        return null;
    }
}

/**
 * Record `stamp` as `slot`'s; null clears it. A stamp of another slot is
 * refused (nothing changes), never stored under this one.
 */
export function writeVerifiedBase(stamp: SaveStamp | null, slot: SaveSlotId = activeSaveSlot()): void {
    try {
        if (stamp === null) {
            localStorage.removeItem(verifiedBaseKey(slot));
            return;
        }
        if (stampForSlot(stamp, slot) === null) return;
        localStorage.setItem(verifiedBaseKey(slot), JSON.stringify(stamp));
    } catch {
        /* storage full or disabled: the save goes up unstamped, and the next answer stamps it */
    }
}

/** Forget `slot`'s stamp: its save was thrown away. */
export function clearVerifiedBase(slot: SaveSlotId = activeSaveSlot()): void {
    writeVerifiedBase(null, slot);
}
