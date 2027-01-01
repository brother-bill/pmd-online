import { slotScopedKey } from '../save-slots/save-slot-pointer';
import { noteRunsSeen } from './runs-seen';

/**
 * "Which cloud snapshot has this device already agreed with?", persisted.
 *
 * The client had no answer to that: it compared the cloud blob's `savedAt`
 * against the local profile's `updatedAt`, two stamps written by different
 * events, and so re-asked the restore/keep question on every single refresh
 * (owner 2026-09-22). Recording the stamp the player accepted is what turns
 * the next boot's pull into a recognition instead of a comparison.
 *
 * ## localStorage, not RxDB
 *
 * `SaveService.importBlob` wipes and replaces every RxDB collection the save
 * lives in — which is precisely the moment this value is written by the
 * "use the cloud save" branch. A local-only RxDB document would survive that
 * by convention only; localStorage is outside the save entirely, which is the
 * property wanted. It is also shared between this origin's TABS, so the stamp
 * one tab accepts is immediately true for the others (see `reconcile-lease`).
 *
 * The key is NOT scoped by account — a device rarely has two, and a stamp
 * carries the account id it was written under so a stamp from someone else's
 * session is ignored rather than mistaken for this one's (`stampForUser`).
 * The id is recorded as null when `/auth/current-user` has not answered yet;
 * an unreachable server leaves the session standing but the profile unknown,
 * and refusing the stamp then would bring the repeating prompt straight back.
 */
export const LAST_SYNCED_KEY = 'pmd.sync.lastSynced';
// Per save slot (`slotScopedKey`): it describes the save it was written beside.
// Slot 1 keeps this bare key.

export interface LastSyncedStamp {
    /** `savedAt` of the snapshot last accepted from, or sent to, the server. */
    readonly savedAt: string;
    /**
     * `saveContentHash` of the local save as it stood at that moment, or null
     * when it could not be computed. What makes "nothing has changed here
     * since" answerable without a round trip.
     */
    readonly contentHash: string | null;
    /**
     * `progressHash` of the same save (play time left out), or null when it
     * could not be computed or the stamp predates it. What says a conflict's
     * device save holds progress the cloud never received
     * (`SaveConflict.unsentOnDevice`): play time alone is not progress.
     */
    readonly progressHash?: string | null;
    /**
     * The parked runs that snapshot carried (`PmdSaveBlob.suspendedRuns`), by
     * `suspendedRunKey`: the runs the server has been told about. A restore
     * lets the cloud copy's word win for these (`mergeSuspendedRuns`), and
     * keeps every other run on the device. Absent on a stamp from before the
     * field, and when the snapshot carried none.
     */
    readonly suspendedRuns?: readonly string[];
    /** The account it was written under, when that was known. */
    readonly userId: number | null;
}

export function readLastSynced(): LastSyncedStamp | null {
    try {
        const raw = localStorage.getItem(slotScopedKey(LAST_SYNCED_KEY));
        return raw ? stampOf(JSON.parse(raw)) : null;
    } catch {
        // Unreadable (private mode, a half-written value, storage disabled) is
        // "we have never synced": two saves with progress are then asked
        // about (`decideSyncAction`).
        return null;
    }
}

/** A stored value read back as a stamp, or null when it is not one. */
function stampOf(value: unknown): LastSyncedStamp | null {
    const parsed = value as Partial<LastSyncedStamp> | null;
    if (typeof parsed?.savedAt !== 'string' || !parsed.savedAt) return null;
    return {
        savedAt: parsed.savedAt,
        contentHash: typeof parsed.contentHash === 'string' ? parsed.contentHash : null,
        ...(typeof parsed.progressHash === 'string' ? { progressHash: parsed.progressHash } : {}),
        ...runKeysOf(parsed.suspendedRuns),
        userId: typeof parsed.userId === 'number' ? parsed.userId : null,
    };
}

/** A stamp's run keys, when they read as a list of strings; a stamp is never refused for them. */
function runKeysOf(value: unknown): { suspendedRuns?: readonly string[] } {
    if (!Array.isArray(value) || value.length === 0) return {};
    const keys = (value as unknown[]).filter((key): key is string => typeof key === 'string');
    return keys.length > 0 ? { suspendedRuns: keys } : {};
}

/** The runs a stamp says the server has been told about (`suspendedRuns`); empty with no stamp. */
export function acceptedRunKeys(stamp: LastSyncedStamp | null): ReadonlySet<string> {
    return new Set(stamp?.suspendedRuns ?? []);
}

/** Record what this device agreed on. Any push still unconfirmed is settled by it (`UNCONFIRMED_KEY`). */
export function writeLastSynced(stamp: LastSyncedStamp): void {
    clearUnconfirmed();
    noteRunsSeen(stamp.userId, stamp.suspendedRuns ?? []);
    try {
        localStorage.setItem(slotScopedKey(LAST_SYNCED_KEY), JSON.stringify(stamp));
    } catch {
        /* storage full or disabled: the sync still happened, we just re-ask */
    }
}

/**
 * The save on this device was mended, not played: the progress the stamp
 * names is `progressHash` now. Everything else about it stands, and so does
 * any push still unconfirmed (nothing was agreed with the server here).
 */
export function restampProgress(progressHash: string): void {
    const stamp = readLastSynced();
    if (!stamp) return;
    try {
        localStorage.setItem(slotScopedKey(LAST_SYNCED_KEY), JSON.stringify({ ...stamp, progressHash }));
    } catch {
        /* storage full or disabled: the mended save then reads as played */
    }
}

/**
 * Forget the stamp of the slot in use: its save was erased on this device
 * (Settings → Reset this save), so it has agreed with no cloud snapshot.
 */
export function clearLastSynced(): void {
    clearUnconfirmed();
    try {
        localStorage.removeItem(slotScopedKey(LAST_SYNCED_KEY));
    } catch {
        /* storage disabled: there was nothing readable to forget */
    }
}

/**
 * The pushes this device sent and has not heard back about, per slot.
 *
 * A PUT can land and its answer be lost: a tab closed right after its last
 * push, a dropped connection. The server then holds a `savedAt` the stamp
 * above does not name, which `decideSyncAction` reads as another device's
 * save, and the player would be asked to choose between their save and
 * itself. So every PUT is noted here as it leaves, and a pull that finds one
 * of them stored takes it as this device's own (`takeUnconfirmed`).
 *
 * Emptied whenever the stamp is written or forgotten: from then on the save
 * on this device is accounted for, or is another save.
 */
export const UNCONFIRMED_KEY = 'pmd.sync.unconfirmed';

/** More than a dead link leaves behind: each one needs an answered pull before it (`SAVE_SYNC.agreementMs`). */
const UNCONFIRMED_MAX = 8;

function readUnconfirmed(): LastSyncedStamp[] {
    try {
        const parsed = JSON.parse(localStorage.getItem(slotScopedKey(UNCONFIRMED_KEY)) ?? '[]') as unknown;
        return Array.isArray(parsed) ? parsed.map(stampOf).filter(stamp => stamp !== null) : [];
    } catch {
        return [];
    }
}

function clearUnconfirmed(): void {
    try {
        localStorage.removeItem(slotScopedKey(UNCONFIRMED_KEY));
    } catch {
        /* storage disabled: there was nothing readable to forget */
    }
}

/** A push is leaving: `stamp` names it, until an answer about it is recorded. */
export function noteUnconfirmed(stamp: LastSyncedStamp): void {
    noteRunsSeen(stamp.userId, stamp.suspendedRuns ?? []);
    try {
        const pushes = [...readUnconfirmed(), stamp].slice(-UNCONFIRMED_MAX);
        localStorage.setItem(slotScopedKey(UNCONFIRMED_KEY), JSON.stringify(pushes));
    } catch {
        /* storage full or disabled: a lost answer is then a question */
    }
}

/**
 * The server holds the snapshot stamped `savedAt`. If it is a push of
 * `userId`'s this device never heard back about, it becomes the snapshot
 * last synced.
 */
export function takeUnconfirmed(savedAt: string, userId: number): void {
    const landed = readUnconfirmed().find(stamp => stamp.savedAt === savedAt && stamp.userId === userId);
    if (landed) writeLastSynced(landed);
}

/**
 * The stamp, but only if it can speak for `userId` — a stamp written under a
 * different account says nothing about this one's cloud save, and acting on
 * it would skip the prompt that stops one account's save being pushed over
 * another's. Either side being unknown is not evidence of a mismatch.
 */
export function stampForUser(
    stamp: LastSyncedStamp | null,
    userId: number | null,
): LastSyncedStamp | null {
    if (!stamp) return null;
    if (stamp.userId !== null && userId !== null && stamp.userId !== userId) return null;
    return stamp;
}
