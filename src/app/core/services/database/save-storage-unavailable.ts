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
 * - `disk`: IndexedDB is there and lets the page in, but the browser fails
 *   inside itself opening the save's file: an `UnknownError`. WebKit's is
 *   "Unable to open database file on disk" (PMD-ONLINE-G4, Mobile Safari on
 *   iOS 18.7 from 2026-12-18, mostly before the build had even stamped its
 *   release). Any other `UnknownError` the open fails on is the same state
 *   (Chrome's "Internal error opening backing store"). The browser's deletion
 *   of the save is an `UnknownError` too, and stays its own report
 *   (`save-database-deleted.ts`, checked first by the open).
 *
 * At the open, the save-failed dialog already tells the player, and the
 * report is a degradation (`SAVE_STORAGE_UNAVAILABLE_REPORT`), not an error.
 * On a write after the open only `quota` can happen: that write IS lost, so
 * it is still reported, once a page, as a degradation (`SAVE_QUOTA_REPORT`).
 * One refused during the open is the open's to report when it fails of it.
 *
 * WebKit's `disk` error also arrives uncaught (`where=unhandled`, RxDB's and
 * Dexie's own promises that nobody awaits), which is how PMD-ONLINE-G4
 * reached the tracker as a raw error. `CrashReportService` takes those off
 * the error path by the message (`isStorageDiskError`): while the save is
 * opening or its open failed, the open reports it, and with a save open
 * (another database, a reopen) it is one degradation a page
 * (`SAVE_DISK_REPORT`).
 */
export type SaveStorageUnavailable = 'no-indexeddb' | 'blocked' | 'quota' | 'disk';

/** Dexie's message for `MissingAPIError` when there is no `indexedDB`. */
const MISSING_API_MESSAGE = 'IndexedDB API missing';

/**
 * WebKit's words for an IndexedDB open it could not do on disk
 * (`SQLiteIDBBackingStore`, PMD-ONLINE-G4). Matched as a substring: Dexie's
 * `OpenFailedError` over it reads "UnknownError Unable to open database
 * file on disk".
 */
const DISK_MESSAGES = ['Unable to open database file on disk'];

/** Whether `error`, or one it wraps, is WebKit saying it could not open an IndexedDB file on disk. */
export function isStorageDiskError(error: unknown): boolean {
    return anyError(error, e => {
        const message = e['message'];
        return typeof message === 'string' && DISK_MESSAGES.some(text => message.includes(text));
    });
}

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
    if (isStorageDiskError(error) || anyError(error, e => e['name'] === 'UnknownError')) return 'disk';
    return null;
}

/** The report of a save that could not open in such a browser: a degradation, with the state as `storage`. */
export const SAVE_STORAGE_UNAVAILABLE_REPORT = {
    where: 'save/storage-unavailable',
    message: 'Save database could not open: the browser gives this page no usable storage',
} as const;

/**
 * The report of WebKit's `disk` error met uncaught with a save open (a
 * reopen, another database), once a page: the save's open reports its own.
 */
export const SAVE_DISK_REPORT = {
    where: 'save/storage-disk',
    message: 'IndexedDB could not open its file on disk',
} as const;

/** The report of a write the full storage refused, once a page: that write was lost. */
export const SAVE_QUOTA_REPORT = {
    where: 'save/quota-exceeded',
    message: 'Save write refused: the browser storage is full',
} as const;
