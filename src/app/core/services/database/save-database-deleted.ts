import { Injectable, signal } from '@angular/core';
import { isRecord } from '../../../shared/lib/util/is-record';
import type { SaveClosedDetail, SaveClosedVia } from './save-database-closed';

/**
 * The browser deleted the save while the game was OPENING it
 * (PMD-ONLINE-14 and -15, launch night 2026-12-02: "UnknownError: Database
 * deleted by request of the user"). The player cleared the site's data, or
 * a privacy setting or a cleaner did it for them, and it landed during the
 * open.
 *
 * Measured in Chromium on 2026-12-02 (`e2e/tests/save-deleted-mid-open.spec.ts`).
 * Clearing the origin's IndexedDB force-closes every connection the open
 * holds. Dexie hears `close` on each, the transactions in flight abort, and
 * a pending `indexedDB.open` fails. What reached the tracker before this
 * change:
 *
 * - RxDB's and Dexie's own promises that nobody awaits rejected, and each
 *   went to the reporter as `unhandled`. Those were -14, the raw
 *   `UnknownError`, or a bare Dexie `AbortError` ("The transaction was
 *   aborted") when the error came from a transaction rather than an open.
 * - The open failed, and `DatabaseService` sent that failure as an error.
 *   That was -15.
 *
 * Neither is a fault in the game. The save the player asked to delete is
 * gone, and a reload opens a fresh one. So now:
 *
 * - A deletion is recognized two ways. Either Dexie's `close` event (or a
 *   `versionchange` that deletes) arrives while an open is in progress, or
 *   the error says so itself (`isSaveStorageDeletedError`, the browser's
 *   own wording).
 * - While the open is in progress or has failed this way, the raw errors
 *   go to devtools only (`CrashReportService.interceptDeduplicated`).
 * - The open fails if it has not already, because the open does not trust
 *   a save whose storage was taken away under it. It is reported once, as
 *   a degradation (`SAVE_DELETED_REPORT`), and `openFailure` carries
 *   `storageDeleted`. The save-failed-to-open dialog then says what happened.
 *   Its Reload opens a fresh save.
 * - A deletion message that arrives while a save IS open is the closed save
 *   of `save-database-closed.ts` (`change: 'delete'`). Every write is
 *   refused from then on and the reload prompt goes up, exactly as before.
 */

/** The browser's words for it: Chrome's, and Chromium's force-close reason (headless shell, 2026-12-02). */
const DELETED_MESSAGES = ['Database deleted by request of the user', 'Force close delete origin'];

/** Names an IndexedDB failure arrives under, as a DOMException or as Dexie's wrapper. */
const INDEXED_DB_ERROR_NAMES = [
    'AbortError',
    'UnknownError',
    'InvalidStateError',
    'TransactionInactiveError',
    'DatabaseClosedError',
    'OpenFailedError',
];

/** The errors nested in `error`: RxDB's `parameters`, Dexie's `inner`, a `cause`, an `errors` list. */
function nestedErrors(error: Record<string, unknown>): unknown[] {
    const parameters = error['parameters'];
    return [
        error['cause'],
        error['inner'],
        isRecord(parameters) ? parameters['error'] : undefined,
        ...(Array.isArray(error['errors']) ? (error['errors'] as unknown[]) : []),
        ...(isRecord(parameters) && Array.isArray(parameters['errors']) ? (parameters['errors'] as unknown[]) : []),
        // Dexie's BulkError (a bulkPut whose transaction the browser aborted) keeps its causes here.
        ...(Array.isArray(error['failures']) ? (error['failures'] as unknown[]) : []),
    ];
}

/** Whether `error`, or one it wraps, matches `test`. Bounded, so a cyclic error cannot hold the reporter. */
export function anyError(error: unknown, test: (error: Record<string, unknown>) => boolean, depth = 0): boolean {
    if (depth > 4 || !isRecord(error)) return false;
    if (test(error)) return true;
    return nestedErrors(error).some(inner => anyError(inner, test, depth + 1));
}

/** Whether `error` is, or wraps, the browser saying it deleted the database. */
export function isSaveStorageDeletedError(error: unknown): boolean {
    return anyError(error, e => {
        const message = e['message'];
        return typeof message === 'string' && DELETED_MESSAGES.some(text => message.includes(text));
    });
}

/** Whether `error` is, or wraps, an IndexedDB failure of any kind: what a deletion makes of every request in flight. */
export function isIndexedDbError(error: unknown): boolean {
    return anyError(error, e => typeof e['name'] === 'string' && INDEXED_DB_ERROR_NAMES.includes(e['name']));
}

/** Dexie 4's message for an `AbortError` built with nothing to wrap (`defaultTexts.Abort`). */
const DEXIE_BARE_ABORT_MESSAGE = 'Transaction aborted';

/**
 * Whether `error` is, or wraps, Dexie's `AbortError` with no inner error:
 * `new exceptions.Abort()` from `Transaction.abort`, or the `onabort` of a
 * transaction whose `idbtrans.error` was null. The browser aborts a
 * transaction that way when it takes the connection away (unload, freeze, a
 * `versionchange`), not when a request fails: that one carries the request's
 * error as `inner`. Sentry's "AbortError: Transaction aborted",
 * `where=unhandled` (447 events), was this (`CrashReportService`, which
 * holds it back to see whether the save closed under it).
 */
export function isBareTransactionAbort(error: unknown): boolean {
    return anyError(
        error,
        e => e['name'] === 'AbortError' && e['message'] === DEXIE_BARE_ABORT_MESSAGE && 'inner' in e && e['inner'] === null,
    );
}

/** The one report a save deleted while opening sends: a degradation, not an error. */
export const SAVE_DELETED_REPORT = { where: 'save/deleted', message: 'Save database deleted while opening' } as const;

/** Where the save's open is, as `DatabaseService` sets it. */
export type SaveOpenState = 'opening' | 'open' | 'failed';

/** How the open learned its storage was deleted. */
export interface SaveDeletion {
    via: SaveClosedVia | 'error';
    detail: SaveClosedDetail;
}

/**
 * Where the save's open is, and whether the browser deleted the storage
 * under it. `DatabaseService` writes it. `CrashReportService` reads it to
 * hold back the raw errors a deletion throws while the open reports it.
 */
@Injectable({ providedIn: 'root' })
export class SaveDatabaseDeletedService {
    private state: SaveOpenState = 'opening';
    private readonly _deletion = signal<SaveDeletion | null>(null);
    /** The deletion seen during the current (or last failed) open, or null. */
    readonly deletion = this._deletion.asReadonly();
    private heard = SaveDatabaseDeletedService.heardSignal();
    /** Told once how the current open ended (`onceOpened`). */
    private waiting: ((reported: boolean) => void)[] = [];
    /** From `beginOpen` to `endOpen`: `state` reads `opening` on a page that opens no save too. */
    private running = false;
    private full = false;

    /** An open starts: whatever the last one saw is forgotten. */
    beginOpen(): void {
        this.state = 'opening';
        this.running = true;
        this.full = false;
        this._deletion.set(null);
        this.heard = SaveDatabaseDeletedService.heardSignal();
    }

    /**
     * Resolves when the current open hears its storage deleted, and never
     * if it does not. `DatabaseService` gives that open a short grace from
     * then on, because its queries may never answer.
     */
    whenDeleted(): Promise<void> {
        return this.heard.promise;
    }

    private static heardSignal(): { promise: Promise<void>; resolve: () => void } {
        let resolve!: () => void;
        const promise = new Promise<void>(done => (resolve = done));
        return { promise, resolve };
    }

    /** The open ended, either way; `storageFull` when it failed, and reports, as full storage. */
    endOpen(outcome: 'open' | 'failed', storageFull = false): void {
        this.state = outcome;
        this.running = false;
        this.full = outcome === 'failed' && storageFull;
        const waiting = this.waiting;
        this.waiting = [];
        for (const answer of waiting) answer(this.full);
    }

    /**
     * Calls `answer` with whether the open failed as full storage, which it
     * reports itself: at once when no open is running, else when it ends.
     */
    onceOpened(answer: (storageFull: boolean) => void): void {
        if (this.running) this.waiting.push(answer);
        else answer(this.full);
    }

    openState(): SaveOpenState {
        return this.state;
    }

    /** Record the deletion; the first one seen is the one kept. Ignored once a save is open. */
    markDeleted(deletion: SaveDeletion): void {
        if (this.state === 'open' || this._deletion() !== null) return;
        this._deletion.set(deletion);
        this.heard.resolve();
    }

    /**
     * Whether `error` is the noise of a deletion during an open that is
     * reported as one degradation. True for the browser's own deletion
     * message (which it also records), and for any IndexedDB error once a
     * deletion is known. Never true while a save is open: there the
     * closed-save path decides.
     */
    absorbs(error: unknown): boolean {
        if (this.state === 'open') return false;
        if (isSaveStorageDeletedError(error)) {
            this.markDeleted({ via: 'error', detail: { change: 'delete' } });
            return true;
        }
        return this._deletion() !== null && isIndexedDbError(error);
    }
}
