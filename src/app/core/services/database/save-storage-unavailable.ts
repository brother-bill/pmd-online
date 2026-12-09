import { anyError } from './save-database-deleted';

/**
 * The browser gives the page no storage the save can live in: a state of the
 * browser, not a fault in the game (monitoring sweep 2026-12-08).
 *
 * - `no-indexeddb`: there is no IndexedDB at all. Dexie's `MissingAPIError`,
 *   "IndexedDB API missing" (PMD-ONLINE-9Z): a private window or a privacy
 *   setting that removes the API, or a browser without it.
 * - `blocked`: IndexedDB is there and refuses this page, a `SecurityError`
 *   (PMD-ONLINE-9A): Firefox with cookies and site data blocked for the
 *   site, a sandboxed frame.
 * - `quota`: the device or the browser's share of it is full, a
 *   `QuotaExceededError` (PMD-ONLINE-9R).
 *
 * At the open, the save-failed dialog already tells the player, and the
 * report is a degradation (`SAVE_STORAGE_UNAVAILABLE_REPORT`), not an error.
 * On a write after the open only `quota` can happen: that write IS lost, so
 * it is still reported, once a page, as a degradation (`SAVE_QUOTA_REPORT`).
 */
export type SaveStorageUnavailable = 'no-indexeddb' | 'blocked' | 'quota';

/** Dexie's message for `MissingAPIError` when there is no `indexedDB`. */
const MISSING_API_MESSAGE = 'IndexedDB API missing';

/** Whether `error`, or one it wraps, is the browser saying its storage is full. */
export function isQuotaExceededError(error: unknown): boolean {
    return anyError(error, e => e['name'] === 'QuotaExceededError');
}

/** Which of the states above `error` (or one it wraps) is, or null for any other failure. */
export function saveStorageUnavailable(error: unknown): SaveStorageUnavailable | null {
    if (isQuotaExceededError(error)) return 'quota';
    const missing = anyError(error, e => {
        const message = e['message'];
        return e['name'] === 'MissingAPIError' || (typeof message === 'string' && message.includes(MISSING_API_MESSAGE));
    });
    if (missing) return 'no-indexeddb';
    if (anyError(error, e => e['name'] === 'SecurityError')) return 'blocked';
    return null;
}

/** The report of a save that could not open in such a browser: a degradation, with the state as `storage`. */
export const SAVE_STORAGE_UNAVAILABLE_REPORT = {
    where: 'save/storage-unavailable',
    message: 'Save database could not open: the browser gives this page no usable storage',
} as const;

/** The report of a write the full storage refused, once a page: that write was lost. */
export const SAVE_QUOTA_REPORT = {
    where: 'save/quota-exceeded',
    message: 'Save write refused: the browser storage is full',
} as const;
