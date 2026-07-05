/**
 * Login-time sync resolution (design doc 09 §2), pure for tests.
 *
 * - No server blob → push the local save up.
 * - Fresh local install → restore the server save silently.
 * - Local is as new or newer → push (client-authoritative).
 * - Server is newer → offer restore; "keep local" resolves the fork by
 *   pushing (no per-field merging at launch — snapshots are cheap).
 */
export type SyncAction = 'push' | 'restore-silent' | 'offer-restore';

export function decideSyncAction(input: {
    serverSavedAt: string | null;
    localUpdatedAt: string | null;
    localIsFresh: boolean;
}): SyncAction {
    if (!input.serverSavedAt) return 'push';
    if (input.localIsFresh) return 'restore-silent';
    if (!input.localUpdatedAt) return 'restore-silent';
    return input.serverSavedAt > input.localUpdatedAt ? 'offer-restore' : 'push';
}
