import { SAVE_LIMITS } from '@singularity/pmd-contracts';
import type { PmdSaveBlob, SaveSlotId } from '@singularity/pmd-contracts';
import { isRecord } from '../../../shared/lib/util/is-record';
import type { PmdPendingGrant } from '../database/local-row-types';
import { activeSaveSlot, slotScopedKey } from '../save-slots/save-slot-pointer';
import type { LastSyncedStamp } from './last-synced';

/**
 * Whose save is this? The account the local save belongs to, persisted.
 *
 * Before this, nothing on the device said. A sign-out left the save where it
 * was, and account B signing in on the same browser found account A's save
 * with A's sync stamp ignored (`stampForUser`), so the decision fell back to
 * the clocks: B with no cloud save had A's save PUT as theirs, and B with an
 * older cloud save had it overwritten by A's, silently (review of #1388,
 * item 1).
 *
 * The owner is recorded at the first reconcile that gets the server's answer
 * for a signed-in account (`SyncService.runResolve`). A save that has never
 * been through one (a guest's) has no owner, and is never pushed as any
 * account's (`SyncService.mayPushAs`).
 *
 * ## One local save per account, plus the guest's (owner 2026-12-13)
 *
 * The device plays one save per slot, and keeps the others beside it:
 *
 * - each account's save, kept under its id when another account signs in or
 *   the account signs out on purpose (`KEPT_SAVE_KEY_PREFIX`), and loaded
 *   again the next time that account signs in here;
 * - the guest's save, kept on its own (`GUEST_SAVE_KEY`) while an account is
 *   signed in, never merged into one and never overwritten silently, and
 *   loaded again when the player signs out. An account with no save here or
 *   in the cloud is offered it once (`GUEST_OFFERED_KEY`).
 *
 * ## localStorage, not RxDB
 *
 * `last-synced.ts`'s reason: a restore wipes and refills every collection the
 * save lives in, and the owner is written around exactly those moments. It is
 * scoped per save slot (`slotScopedKey`), because each slot is its own save.
 */
export const SAVE_OWNER_KEY = 'pmd.sync.owner';

/**
 * An account's save, kept on this device while another save is played here:
 * another account signed in (`SyncService.resolveNotMine`), or the account
 * signed out on purpose (`SyncService.leaveAccountSave`). One per account and
 * slot: `pmd.sync.parked.<userId>`, slot-scoped (the key keeps the name it
 * had when these were called parked saves, so copies kept before still come
 * back). It is loaded again the next time that account signs in here, so
 * whatever it had played and not yet pushed is never lost to the player who
 * came after it, and never shown to them.
 */
export const KEPT_SAVE_KEY_PREFIX = 'pmd.sync.parked.';
/** The name the kept-save prefix had before (the stored key is the same). */
export const PARKED_SAVE_KEY_PREFIX = KEPT_SAVE_KEY_PREFIX;

/** What is kept: the save, and the two sync notes that described it. */
export interface ParkedSave {
    /** The account the save belongs to. */
    readonly userId: number;
    /** When it was kept (ISO). */
    readonly parkedAt: string;
    /** The save as `SyncService.buildSaveBlob` assembled it. Validated again on the way back. */
    readonly blob: unknown;
    /** Its `last-synced` stamp, when the stamp was its own. */
    readonly stamp: LastSyncedStamp | null;
    /** The revision it had adopted (`save-revision.ts`), when it had one. */
    readonly revision: number | null;
    /** Its grant ledger (`OwedForCopy.ledger`). Absent on a copy kept by a build from before it. */
    readonly grants?: readonly PmdPendingGrant[];
}

/** A kept save's ledger as read back: the rows that read as rows. */
function grantsOf(value: unknown): { grants?: readonly PmdPendingGrant[] } {
    if (!Array.isArray(value)) return {};
    return { grants: value.filter((row): row is PmdPendingGrant => isRecord(row)
        && typeof row['id'] === 'string' && typeof row['itemId'] === 'string' && typeof row['createdAt'] === 'string'
        && typeof row['qty'] === 'number' && row['qty'] >= 1
        && (row['status'] === 'queued' || row['status'] === 'delivering' || row['status'] === 'settled')) };
}

function storage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}

function isAccountId(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value);
}

/** What `restoringFor` holds for a restore of the guest's save (`PendingRestore.userId` null). */
const GUEST_RESTORE = 'guest';

/**
 * The owner record as stored: `{ userId }`, and while a restore into the
 * local database is under way, `restoringFor` beside it (`PendingRestore`):
 * an account id, or `'guest'` for the guest's save coming back. One key, so
 * the owner moving to the restored account and the marker going away are one
 * write (`writeSaveOwner`, `clearSaveOwner`) and cannot come apart.
 */
interface OwnerRecord {
    readonly userId: number | null;
    readonly restoringFor?: number | typeof GUEST_RESTORE;
}

function readOwnerRecord(slot: SaveSlotId): OwnerRecord | null {
    try {
        const raw = storage()?.getItem(slotScopedKey(SAVE_OWNER_KEY, slot));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { userId?: unknown; restoringFor?: unknown };
        if (typeof parsed !== 'object' || parsed === null) return null;
        return {
            userId: isAccountId(parsed.userId) ? parsed.userId : null,
            ...(isAccountId(parsed.restoringFor) || parsed.restoringFor === GUEST_RESTORE
                ? { restoringFor: parsed.restoringFor }
                : {}),
        };
    } catch {
        return null;
    }
}

/**
 * The recorded owner, or null (never recorded, unreadable). While a restore
 * is pending (`readPendingRestore`) this is the owner from BEFORE it began,
 * and the local database is no longer known to be theirs: read the pending
 * marker first.
 */
export function readSaveOwner(slot: SaveSlotId = activeSaveSlot()): number | null {
    return readOwnerRecord(slot)?.userId ?? null;
}

/**
 * The slot in use holds nobody's save any more: it was erased on this device
 * (Settings → Reset this save), or the guest's save came back or started over
 * there. An account's kept save is not this save, and stays kept. Also ends a
 * pending restore: the same write.
 */
export function clearSaveOwner(): void {
    try {
        storage()?.removeItem(slotScopedKey(SAVE_OWNER_KEY));
    } catch {
        /* storage disabled: there was no owner on record to forget */
    }
}

/** The save is `userId`'s. Also ends a pending restore: the same write. */
export function writeSaveOwner(userId: number): void {
    try {
        storage()?.setItem(slotScopedKey(SAVE_OWNER_KEY), JSON.stringify({ userId }));
    } catch {
        /* storage full or disabled: the next reconcile records it again */
    }
}

/**
 * A restore into the local database began for `userId` and has not finished
 * (review of #1392). `SaveService.importBlob` is not rollback-atomic, and the
 * tab can close, crash or switch sessions while it runs, so until the owner
 * moves to `userId` the database holds the old owner's save, the new one, or
 * a mixture of both, and nobody can say which. `userId` is null for the
 * guest's save coming back (`SyncService.leaveAccountSave`). `from` is the
 * owner before it began (null for a save nobody had claimed), whose save was
 * kept first.
 *
 * In that state the local database is never parked (it would overwrite the
 * old owner's real parked copy with what may be another account's data) and
 * never pushed: the next reconcile finishes the restore instead
 * (`SyncService.resumeRestore`).
 */
export interface PendingRestore {
    readonly userId: number | null;
    readonly from: number | null;
}

export function readPendingRestore(slot: SaveSlotId = activeSaveSlot()): PendingRestore | null {
    const record = readOwnerRecord(slot);
    if (record?.restoringFor === undefined) return null;
    return { userId: record.restoringFor === GUEST_RESTORE ? null : record.restoringFor, from: record.userId };
}

/** The account the save on this device is known to belong to; null for a guest's, or while a restore is unfinished. */
export function settledSaveOwner(): number | null {
    return readPendingRestore() ? null : readSaveOwner();
}

/**
 * Mark a restore for `userId` as begun, BEFORE its import, keeping `from` as
 * the recorded owner beside it. True only when the marker reads back: the
 * caller must not overwrite the database on the strength of a marker the
 * browser refused (storage full).
 */
export function writeRestorePending(userId: number | null, from: number | null): boolean {
    const store = storage();
    if (!store) return false;
    const key = slotScopedKey(SAVE_OWNER_KEY);
    const raw = JSON.stringify({ userId: from, restoringFor: userId ?? GUEST_RESTORE } satisfies OwnerRecord);
    try {
        store.setItem(key, raw);
        return store.getItem(key) === raw;
    } catch {
        return false;
    }
}

function parkedKey(userId: number): string {
    return slotScopedKey(`${KEPT_SAVE_KEY_PREFIX}${userId}`);
}

/** `userId`'s kept save on this device, or null. */
export function readParkedSave(userId: number): ParkedSave | null {
    try {
        const raw = storage()?.getItem(parkedKey(userId));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<ParkedSave>;
        if (typeof parsed !== 'object' || parsed === null || parsed.userId !== userId || !parsed.blob) return null;
        const stamp = parsed.stamp;
        return {
            userId,
            parkedAt: typeof parsed.parkedAt === 'string' ? parsed.parkedAt : '',
            blob: parsed.blob,
            stamp: stamp && typeof stamp.savedAt === 'string' ? stamp : null,
            revision: typeof parsed.revision === 'number' && Number.isInteger(parsed.revision) ? parsed.revision : null,
            ...grantsOf(parsed.grants),
        };
    } catch {
        return null;
    }
}

/**
 * The longest kept save written, in characters of its stored JSON: what
 * the cloud accepts as a whole save body (`SAVE_LIMITS.maxBodyBytes`). A
 * save past it could never be pushed to its account anyway, and localStorage
 * holds about 5M characters an origin, so one runaway save must not take the
 * room every other kept save, the owner marker and the sync stamps need.
 */
export const PARKED_SAVE_MAX_CHARS = SAVE_LIMITS.maxBodyBytes;

/**
 * Keep an account's save. True only when it was written AND reads back
 * identical (the story browser's backup rule): a quota error must never be
 * mistaken for a save kept safe, because the caller is about to replace the
 * original. A save over `PARKED_SAVE_MAX_CHARS` is refused before anything is
 * written.
 *
 * A refused write leaves the copy that was there before (if any) as it was:
 * it may be the only one of that account's save left on this device.
 */
export function writeParkedSave(parked: ParkedSave): boolean {
    return writeVerified(parkedKey(parked.userId), JSON.stringify(parked));
}

/**
 * Write `raw` under `key`, true only when it reads back identical and is no
 * longer than `PARKED_SAVE_MAX_CHARS`. A refused write leaves what was there
 * before as it was.
 */
function writeVerified(key: string, raw: string): boolean {
    const store = storage();
    if (!store) return false;
    if (raw.length > PARKED_SAVE_MAX_CHARS) return false;
    let before: string | null = null;
    try {
        before = store.getItem(key);
        store.setItem(key, raw);
        if (store.getItem(key) === raw) return true;
    } catch {
        /* fall through: nothing usable was written */
    }
    try {
        if (before === null) store.removeItem(key);
        else if (store.getItem(key) !== before) store.setItem(key, before);
    } catch {
        /* a failed setItem leaves the old value in place */
    }
    return false;
}

export function removeParkedSave(userId: number): void {
    try {
        storage()?.removeItem(parkedKey(userId));
    } catch {
        /* it is replaced the next time this account's save is kept */
    }
}

/**
 * The guest's save, kept on this device while an account is signed in
 * (`SyncService.resolveNotMine`): the save played with nobody signed in, which
 * no account owns. One per slot, slot-scoped. It comes back when the player
 * signs out on purpose (`SyncService.leaveAccountSave`), and an account with
 * no save of its own is offered it once (`GUEST_OFFERED_KEY`). It is never
 * merged into an account, and never overwritten by another guest save while
 * it still reads as one (`SyncService.keepGuestSave`).
 */
export const GUEST_SAVE_KEY = 'pmd.sync.parked.guest';

/** The guest's kept save: the save itself. It carries no sync stamp: no cloud copy is the guest's. */
export interface GuestSave {
    /** When it was kept (ISO). */
    readonly keptAt: string;
    /** The save as `SyncService.buildSaveBlob` assembled it. Validated again on the way back. */
    readonly blob: unknown;
    /** As `ParkedSave.grants`. */
    readonly grants?: readonly PmdPendingGrant[];
}

/** The guest's kept save in the slot in use, or null. */
export function readGuestSave(): GuestSave | null {
    try {
        const raw = storage()?.getItem(slotScopedKey(GUEST_SAVE_KEY));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<GuestSave> | null;
        if (typeof parsed !== 'object' || parsed === null || !parsed.blob) return null;
        return { keptAt: typeof parsed.keptAt === 'string' ? parsed.keptAt : '', blob: parsed.blob, ...grantsOf(parsed.grants) };
    } catch {
        return null;
    }
}

/** Keep the guest's save, replacing the copy there. True only when it reads back (`writeParkedSave`'s rule). */
export function writeGuestSave(save: GuestSave): boolean {
    return writeVerified(slotScopedKey(GUEST_SAVE_KEY), JSON.stringify(save));
}

export function removeGuestSave(): void {
    try {
        storage()?.removeItem(slotScopedKey(GUEST_SAVE_KEY));
    } catch {
        /* storage disabled: there was no copy to remove */
    }
}

/**
 * The guest's save has been offered to an account once ("Move your guest
 * save into this account?", `SyncService.foreignSave` with `guest`), and the
 * player answered. Slot-scoped. An account that comes after with no save of
 * its own starts a new one without being asked again. Cleared when the guest
 * save it was about is gone: moved into an account, or replaced by a new
 * guest game (`SyncService.startGuestGame`, Settings → Reset this save).
 */
export const GUEST_OFFERED_KEY = 'pmd.sync.guestOffered';

export function readGuestOffered(): boolean {
    try {
        const store = storage();
        return store !== null && store.getItem(slotScopedKey(GUEST_OFFERED_KEY)) !== null;
    } catch {
        return false;
    }
}

export function writeGuestOffered(): void {
    try {
        storage()?.setItem(slotScopedKey(GUEST_OFFERED_KEY), new Date().toISOString());
    } catch {
        /* storage full or disabled: the offer is made again next time */
    }
}

export function clearGuestOffered(): void {
    try {
        storage()?.removeItem(slotScopedKey(GUEST_OFFERED_KEY));
    } catch {
        /* storage disabled: there was no answer on record */
    }
}

/**
 * This device's own save, put aside when another save replaced it here
 * (`SyncService.setAsideLocalSave`): the cloud save restored over a new game
 * (`fresh-over-mature`), the player's "Use the cloud save" in the "Which save
 * do you want?" dialog, or a save the Guild replaced (`adopted`). One per
 * save slot, slot-scoped like the owner. Settings → Save slots downloads it
 * as a save file (`SaveFileService.downloadSetAside`), which Load save file
 * takes back.
 *
 * Not another account's save: that is a `ParkedSave`, which comes back by
 * itself when its account signs in here again. Nor the guest's: that is a
 * `GuestSave`, which comes back when the player signs out.
 */
export const SET_ASIDE_SAVE_KEY = 'pmd.sync.setAside';

/** Why a device save was put aside. */
export type SetAsideReason = 'fresh-over-mature' | 'chose-cloud' | 'adopted';

export interface SetAsideSave {
    /** When it was put aside (ISO, the server's clock where known). */
    readonly setAsideAt: string;
    readonly reason: SetAsideReason;
    /** The save as `SyncService.buildSaveBlob` assembled it. Validated again before any use. */
    readonly blob: unknown;
}

const SET_ASIDE_REASONS: ReadonlySet<string> = new Set<SetAsideReason>(['fresh-over-mature', 'chose-cloud', 'adopted']);

/** The save put aside in the slot in use, or null. */
export function readSetAsideSave(): SetAsideSave | null {
    try {
        const raw = storage()?.getItem(slotScopedKey(SET_ASIDE_SAVE_KEY));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<SetAsideSave> | null;
        if (typeof parsed !== 'object' || parsed === null || !parsed.blob) return null;
        return {
            setAsideAt: typeof parsed.setAsideAt === 'string' ? parsed.setAsideAt : '',
            reason: typeof parsed.reason === 'string' && SET_ASIDE_REASONS.has(parsed.reason) ? parsed.reason : 'adopted',
            blob: parsed.blob,
        };
    } catch {
        return null;
    }
}

/**
 * Put a save aside in the slot in use, replacing the one there. True only
 * when it reads back identical (`writeParkedSave`'s rule): the caller is
 * about to replace the original, and may tell the player it was kept.
 */
export function writeSetAsideSave(save: SetAsideSave): boolean {
    return writeVerified(slotScopedKey(SET_ASIDE_SAVE_KEY), JSON.stringify(save));
}

/**
 * How many registered Pokémon in `blob` would stay behind if the save became
 * `accountId`'s (player report 2026-12-12, "Leader of the party disappeared
 * after pit of 104 trials"; owner 2026-12-16).
 *
 * A seal (`registered`) lives on the Guild Register under the account that
 * sealed it, and the register only ever seals for a signed-in account, so
 * every sealed row in a save belongs to SOME account. Moving the save to
 * another account moves the rows but not the seals: the account it came
 * from keeps them, and only the owner can move them over by hand. So every
 * sealed roster row counts, unless the save's lineage stamp
 * (`verifiedBase`, the server's own word on whose save it is) names
 * `accountId` itself.
 *
 * `stampedOnly` counts nothing for a save with no stamp. A file the player
 * picks may well be their own account's, written before stamps existed
 * (#5690), so the file load warns only when a stamp names another account.
 * The adopt offers need no such care: what they offer is, by the owner
 * record, not this account's save.
 */
export function registeredLeftBehind(blob: PmdSaveBlob, accountId: number, stampedOnly = false): number {
    const from = blob.verifiedBase?.accountId;
    if (from === accountId || (from === undefined && stampedOnly)) return 0;
    return blob.roster.filter(entry => entry.registered === true).length;
}
