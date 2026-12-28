import { slotScopedKey } from '../save-slots/save-slot-pointer';

/**
 * "The save in this slot was loaded from a file, and no push has stored it
 * yet", with the account it was loaded for.
 *
 * Loading a file is the player's explicit choice of that save
 * (`SyncService.importSaveFile`), so the first push after it goes up as a
 * fork, as "Keep this device's save" does. The page reloads between the two,
 * so the choice is kept in localStorage, per slot, for `last-synced.ts`'s
 * reason: the import wipes every RxDB collection the save lives in.
 *
 * It stands until a push carrying it is stored (a refused or unanswered one
 * leaves the choice unmet), or that account's save here is another one:
 * restored from the cloud, found equal to it, reset or started over. A guest's
 * load leaves no marker, since a guest's save is never pushed.
 */
export const LOADED_FILE_KEY = 'pmd.sync.loadedFile';

/** Is a file loaded for `userId` still waiting for its first stored push? */
export function loadedFileUnsent(userId: number): boolean {
    try {
        const parsed = JSON.parse(localStorage.getItem(slotScopedKey(LOADED_FILE_KEY)) ?? 'null') as { userId?: unknown } | null;
        return parsed?.userId === userId;
    } catch {
        return false;
    }
}

export function noteLoadedFile(userId: number): void {
    try {
        localStorage.setItem(slotScopedKey(LOADED_FILE_KEY), JSON.stringify({ userId }));
    } catch {
        /* storage full or disabled: the file goes up as an ordinary push */
    }
}

/** Forget it, when it is `userId`'s: another account's is still waiting. */
export function clearLoadedFile(userId: number | null): void {
    if (userId === null || !loadedFileUnsent(userId)) return;
    try {
        localStorage.removeItem(slotScopedKey(LOADED_FILE_KEY));
    } catch {
        /* storage disabled: there was nothing readable to forget */
    }
}
