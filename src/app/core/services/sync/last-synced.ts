import { slotScopedKey } from '../save-slots/save-slot-pointer';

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
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<LastSyncedStamp>;
        if (typeof parsed?.savedAt !== 'string' || !parsed.savedAt) return null;
        return {
            savedAt: parsed.savedAt,
            contentHash: typeof parsed.contentHash === 'string' ? parsed.contentHash : null,
            ...(typeof parsed.progressHash === 'string' ? { progressHash: parsed.progressHash } : {}),
            ...runKeysOf(parsed.suspendedRuns),
            userId: typeof parsed.userId === 'number' ? parsed.userId : null,
        };
    } catch {
        // Unreadable (private mode, a half-written value, storage disabled) is
        // "we have never synced" — the timestamp fallback then decides, which
        // is the behaviour this whole mechanism is an improvement on.
        return null;
    }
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

export function writeLastSynced(stamp: LastSyncedStamp): void {
    try {
        localStorage.setItem(slotScopedKey(LAST_SYNCED_KEY), JSON.stringify(stamp));
    } catch {
        /* storage full or disabled: the sync still happened, we just re-ask */
    }
}

/**
 * Forget the stamp of the slot in use: its save was erased on this device
 * (Settings → Reset this save), so it has agreed with no cloud snapshot.
 */
export function clearLastSynced(): void {
    try {
        localStorage.removeItem(slotScopedKey(LAST_SYNCED_KEY));
    } catch {
        /* storage disabled: there was nothing readable to forget */
    }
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
