/**
 * The gate's one per-device preference (doc 69 §4 [N]): the rail's
 * "Places with notices" filter, remembered on this device like the UI
 * scale, never in the save. Every read and write is guarded, so a private
 * window or blocked storage just starts with the filter off.
 */
const NOTICES_ONLY_KEY = 'pmd:gate-notices-only';

export function readGateNoticesOnly(storage: Pick<Storage, 'getItem'> | null = safeStorage()): boolean {
    try {
        return storage?.getItem(NOTICES_ONLY_KEY) === '1';
    } catch {
        return false;
    }
}

export function writeGateNoticesOnly(value: boolean, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
    try {
        storage?.setItem(NOTICES_ONLY_KEY, value ? '1' : '0');
    } catch {
        /* not remembered; the filter still applies for this open */
    }
}

function safeStorage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}
