import { SAVE_ERRORS, SaveResponseSchema, type PmdSaveBlob, type SaveSlotId } from '@singularity/pmd-contracts';
import { activeSaveSlot, slotScopedKey } from '../save-slots/save-slot-pointer';

/**
 * The save revision handshake, the client's half (#2669; contract:
 * `SaveRevisionSchema` in pmd-contracts' save-schema).
 *
 * api-time keeps a revision counter per save, and moves it when the save is
 * replaced behind this device's back — an admin restore, a fix, a reset to
 * nothing. Every response says which revision it reflects. The device keeps
 * the revision it last ADOPTED, sends it with every PUT as `basedOnRevision`,
 * and the rule is the server's: a PUT based on a revision below the server's
 * is refused 409 `save.superseded`, and the device adopts the server copy
 * instead of pushing its stale one back over it.
 *
 * Absent means 0 on both sides, so a save nobody replaced (and an api-time
 * that predates the field) behaves exactly as before.
 *
 * ## Per save slot (ticket 5290)
 *
 * The counter is the account's, one for every slot, and the player's own
 * reset of ONE slot (`POST /pmd/save/reset`) moves it too. So each answer
 * also says `slotRevision`: the revision at which ITS slot was last replaced
 * (absent = `revision`). The device keeps one base per slot (`slotScopedKey`:
 * slot 1 the bare key it always had), records the slot revision of answers
 * about that slot, and sends that slot's base with its pushes. A reset of
 * slot 1 then refuses a stale push of slot 1 on every device and tab, and
 * refuses nothing on slot 2.
 *
 * ## localStorage, not RxDB
 *
 * For `last-synced.ts`'s reason: adopting a save wipes and refills every RxDB
 * collection, which is the moment this value is written. It carries the
 * account it was written under, so another account's revision is read as 0
 * rather than mistaken for this one's.
 */
export const SAVE_REVISION_KEY = 'pmd.sync.revision';

/**
 * One line to say after the page reloads (`transfer.*` keys, for the notice
 * banner). Adopting a reset throws the local save away and reloads, and the
 * banner is gone with the page — so the line is parked here and the next
 * `SyncService` raises it.
 */
export const SAVE_REVISION_NOTICE_KEY = 'pmd.sync.revisionNotice';

/** A server copy at a newer revision: the blob to adopt, or null for "start over". */
export interface ServerSave {
    readonly blob: PmdSaveBlob | null;
    /** The revision this slot's server copy is at (`responseRevision`). */
    readonly revision: number;
    /**
     * Did the answer carry `slotRevision`? Only an api-time that resets one
     * slot at a time sends it, and only from such a server is a null blob on
     * a slot other than 1 a reset of that slot rather than a slot never pushed.
     */
    readonly perSlot?: boolean;
}

/**
 * What this device recorded for a slot: the revision it last adopted, the
 * account it was adopted under, and whether it was adopted by throwing the
 * slot's save away (`reset`: a player's reset, or an admin's). Another tab
 * of the same slot reads `reset` from the `storage` event, because the
 * database it was playing has just been deleted under it.
 */
export interface AdoptedRevision {
    readonly revision: number;
    readonly userId: number | null;
    readonly reset: boolean;
}

/**
 * The revision `userId` last adopted for `slot`, or null when this device
 * has never recorded one for that account and slot (a build from before the
 * handshake, a fresh profile, another account's record, slot 2 on a build
 * from before the per-slot record). The caller decides what null means: the
 * contract's default is 0.
 */
export function readAdoptedRevision(userId: number | null, slot: SaveSlotId = activeSaveSlot()): number | null {
    const record = readAdoptedRecord(slot);
    if (!record) return null;
    if (record.userId !== null && userId !== null && record.userId !== userId) return null;
    return record.revision;
}

/** `slot`'s whole record, whoever it was written under; null when there is none or it is unreadable. */
export function readAdoptedRecord(slot: SaveSlotId = activeSaveSlot()): AdoptedRevision | null {
    try {
        return parseAdoptedRecord(localStorage.getItem(adoptedRevisionKey(slot)));
    } catch {
        return null;
    }
}

/** A stored record read back (a `storage` event's `newValue` too); null when it is not one. */
export function parseAdoptedRecord(raw: string | null): AdoptedRevision | null {
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as { revision?: unknown; userId?: unknown; reset?: unknown } | null;
        const revision = parsed?.revision;
        if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < 0) return null;
        return {
            revision,
            userId: typeof parsed?.userId === 'number' ? parsed.userId : null,
            reset: parsed?.reset === true,
        };
    } catch {
        return null;
    }
}

export function writeAdoptedRevision(
    revision: number,
    userId: number | null,
    options: { slot?: SaveSlotId; reset?: boolean } = {},
): void {
    try {
        const record = options.reset ? { revision, userId, reset: true } : { revision, userId };
        localStorage.setItem(adoptedRevisionKey(options.slot), JSON.stringify(record));
    } catch {
        /* storage full or disabled: the next PUT is refused and adopts again */
    }
}

/** Where `slot`'s record lives: slot 1 the bare key every device already has. */
export function adoptedRevisionKey(slot: SaveSlotId = activeSaveSlot()): string {
    return slotScopedKey(SAVE_REVISION_KEY, slot);
}

/** The two revisions an answer may carry; the rest of it is read elsewhere. */
const REVISIONS = SaveResponseSchema.pick({ revision: true, slotRevision: true });

/**
 * The revision a save response reflects for its slot: `slotRevision`, absent
 * = `revision`, absent = 0. The base a push of that slot is compared with.
 */
export function responseRevision(body: unknown): number {
    const parsed = REVISIONS.safeParse(body ?? {});
    if (!parsed.success) return 0;
    return parsed.data.slotRevision ?? parsed.data.revision ?? 0;
}

/** Did the response say its slot's revision (`slotRevision`), so it speaks for one slot? */
export function responseIsPerSlot(body: unknown): boolean {
    const parsed = REVISIONS.safeParse(body ?? {});
    return parsed.success && parsed.data.slotRevision !== undefined;
}


/**
 * Is this 409 the revision refusal, rather than the `savedAt` one that asks
 * the player? Read from `code` or `message`, as every keyed api-time refusal is.
 */
export function isSuperseded(body: unknown): boolean {
    if (typeof body !== 'object' || body === null) return false;
    const fields = body as Record<string, unknown>;
    return fields['code'] === SAVE_ERRORS.superseded || fields['message'] === SAVE_ERRORS.superseded;
}

export function parkRevisionNotice(key: string): void {
    try {
        localStorage.setItem(SAVE_REVISION_NOTICE_KEY, key);
    } catch {
        /* the reset still happened; it just goes unannounced */
    }
}

/** The parked line, taken (so it is said once). */
export function takeRevisionNotice(): string | null {
    try {
        const key = localStorage.getItem(SAVE_REVISION_NOTICE_KEY);
        if (key) localStorage.removeItem(SAVE_REVISION_NOTICE_KEY);
        return key;
    } catch {
        return null;
    }
}
