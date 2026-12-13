/**
 * Login-time sync resolution (design doc 09 §2), pure for tests.
 *
 * - No server blob → push the local save up.
 * - Fresh local install → restore the server save silently. Only then: a
 *   save with play in it is never replaced without asking.
 * - The server holds the snapshot this device last accepted → in sync.
 * - Local is as new or newer → push (client-authoritative).
 * - Server is newer → offer restore; "keep local" resolves the fork by
 *   pushing (no per-field merging at launch — snapshots are cheap).
 *
 * ## Why `lastSyncedSavedAt` exists, and why the timestamps alone cannot work
 *
 * The two timestamps below are stamped by different things and never meet.
 * `serverSavedAt` comes from `buildSaveBlob()` at PUSH time; `localUpdatedAt`
 * is the profile document's, moved only when a profile FIELD changes. So
 * `serverSavedAt >= localUpdatedAt` holds for as long as the save sits still,
 * and on this comparison alone every boot after a first push resolved to
 * `offer-restore` — including the boot right after the player answered the
 * offer (owner 2026-09-22: "appears every time I refresh … same device").
 * Neither answer broke the loop: restoring writes back the CLOUD profile's
 * own `updatedAt` (older still), and forking pushes a newer `savedAt`.
 *
 * `lastSyncedSavedAt` is the stamp of the snapshot this device last accepted
 * or sent, persisted locally (`last-synced.ts`). Matching it identifies the
 * server blob as one we already agreed with — an identity, not an ordering,
 * which is the thing the clock comparison cannot express. The ordering stays
 * as the fallback for a device that has never synced.
 */
export type SyncAction = 'push' | 'restore-silent' | 'offer-restore' | 'in-sync';

export function decideSyncAction(input: {
    serverSavedAt: string | null;
    localUpdatedAt: string | null;
    localIsFresh: boolean;
    /**
     * `savedAt` of the last snapshot this device accepted from, or sent to,
     * the server — null on a device that has never synced (or whose stamp
     * belongs to a different account).
     */
    lastSyncedSavedAt?: string | null;
}): SyncAction {
    if (!input.serverSavedAt) return 'push';
    if (input.localIsFresh) return 'restore-silent';
    // A save with play in it that carries no date: nothing says the cloud
    // copy is the newer, so it is asked, never restored over it (Discord,
    // owner 2026-12-09: progress that never got sent was replaced).
    if (!input.localUpdatedAt) return 'offer-restore';
    // Checked before the clock comparison, because it is the case the clocks
    // get wrong: the accepted snapshot is always "newer" than the local
    // profile stamp, which is exactly what made the prompt repeat.
    if (input.lastSyncedSavedAt && input.serverSavedAt === input.lastSyncedSavedAt) {
        return 'in-sync';
    }
    return input.serverSavedAt > input.localUpdatedAt ? 'offer-restore' : 'push';
}
