/**
 * Login-time sync resolution (design doc 09 §2), pure for tests.
 *
 * - No server blob → push the local save up.
 * - Fresh local install → restore the server save silently. Only then: a
 *   save with play in it is never replaced without asking.
 * - The server holds the snapshot this device last agreed with → in sync
 *   (and what was played here since is pushed over it).
 * - The server holds any other snapshot → another device stored it: offer
 *   restore, whatever the clocks say. "Keep local" resolves the fork by
 *   pushing (no per-field merging at launch — snapshots are cheap).
 * - This device never synced → offer restore when both saves have real
 *   progress; otherwise the newer one by the clocks (push, or offer).
 *
 * ## Why `lastSyncedSavedAt` decides, and the timestamps do not
 *
 * The two timestamps below are stamped by different things and never meet.
 * `serverSavedAt` comes from `buildSaveBlob()` at PUSH time; `localUpdatedAt`
 * is the profile document's, moved only when a profile FIELD changes. Both
 * readings of that comparison have cost a player:
 *
 * - "server newer" held for as long as the save sat still, so every boot
 *   after a first push asked again, including the boot right after the
 *   player answered (owner 2026-09-22: "appears every time I refresh …
 *   same device").
 * - "local newer" held as soon as a device left for days was played again
 *   before its reconcile, so its old save was pushed over the one another
 *   device had stored since, with no question (user 2321, 2026-12-21: a
 *   minute at the pond, and 177 Pokémon became 121). The server takes such a push: it
 *   refuses only an older `savedAt`, and a push stamps now.
 *
 * `lastSyncedSavedAt` is the stamp of the snapshot this device last accepted
 * or sent, persisted locally (`last-synced.ts`). Comparing it with the
 * server's is an identity, not an ordering: the same snapshot is one we
 * already agreed with, and a different one is somebody else's. The ordering
 * is left only for a device that has never synced, and only where one of the
 * two saves has no real progress to lose.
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
    /** Do the local and the server's save both have real progress (`hasRealProgress`)? */
    bothHaveProgress?: boolean;
}): SyncAction {
    if (!input.serverSavedAt) return 'push';
    if (input.localIsFresh) return 'restore-silent';
    // A save with play in it that carries no date: nothing says the cloud
    // copy is the newer, so it is asked, never restored over it (Discord,
    // owner 2026-12-09: progress that never got sent was replaced).
    if (!input.localUpdatedAt) return 'offer-restore';
    if (input.lastSyncedSavedAt) {
        return input.serverSavedAt === input.lastSyncedSavedAt ? 'in-sync' : 'offer-restore';
    }
    if (input.bothHaveProgress) return 'offer-restore';
    return input.serverSavedAt > input.localUpdatedAt ? 'offer-restore' : 'push';
}
