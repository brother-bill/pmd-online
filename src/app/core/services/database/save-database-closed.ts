import { Injectable, signal } from '@angular/core';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * The save database closed under a running tab (ticket #3123).
 *
 * IndexedDB can take a database away from a page that holds it open: another
 * tab opening it at a newer version (Dexie closes on `versionchange`), a
 * delete from another tab or from the browser's site-data settings, or a
 * storage eviction. RxDB's Dexie storage has no way back from that inside
 * the page, so every write from then on throws Dexie's `DatabaseClosedError`
 * (or RxDB's own "RxStorageInstanceDexie is closed"). Before this, each one
 * reached the crash reporter on its own and the player was told nothing,
 * while their progress silently stopped being kept.
 *
 * What it does instead: the first such error marks the save closed
 * (`closedAt`), `CrashReportService` sends that one and drops the rest, the
 * guarded save writes (`DatabaseService.withSaveMutation`) stop starting,
 * and `SaveDatabaseFailureHostService` asks the player, once, to reload.
 * Reloading reopens the database; what was kept is whatever was written
 * before `closedAt`.
 */
@Injectable({ providedIn: 'root' })
export class SaveDatabaseClosedService {
    private readonly _closedAt = signal<number | null>(null);
    /** When the first write found the save closed (epoch ms), or null while it is open. */
    readonly closedAt = this._closedAt.asReadonly();

    /** True once the save is known closed. */
    isClosed(): boolean {
        return this._closedAt() !== null;
    }

    /**
     * Look at an error on its way to the crash reporter. Returns `'first'`
     * for the error that closed the save (still worth one report),
     * `'again'` for every later one (already reported, already on screen),
     * and `'other'` for anything else.
     */
    note(error: unknown, now: number = Date.now()): 'first' | 'again' | 'other' {
        if (!isDatabaseClosedError(error)) return 'other';
        if (this._closedAt() !== null) return 'again';
        this._closedAt.set(now);
        return 'first';
    }
}

/** Dexie's own message for it, and RxDB's for a storage instance it already closed. */
const CLOSED_MESSAGES = ['Database has been closed', 'RxStorageInstanceDexie is closed'];

/**
 * Whether `error` is, or wraps, a closed-database error. Dexie throws one
 * named `DatabaseClosedError`; RxDB may wrap it (`parameters.error`, an
 * `errors` list), and Dexie chains its cause as `inner`. Bounded, so a
 * cyclic error cannot hold the reporter.
 */
export function isDatabaseClosedError(error: unknown, depth = 0): boolean {
    if (depth > 4 || !isRecord(error)) return false;
    if (error['name'] === 'DatabaseClosedError') return true;
    const message = error['message'];
    if (typeof message === 'string' && CLOSED_MESSAGES.some(text => message.includes(text))) return true;
    const parameters = error['parameters'];
    const nested: unknown[] = [
        error['cause'],
        error['inner'],
        isRecord(parameters) ? parameters['error'] : undefined,
        ...(Array.isArray(error['errors']) ? (error['errors'] as unknown[]) : []),
        ...(isRecord(parameters) && Array.isArray(parameters['errors']) ? (parameters['errors'] as unknown[]) : []),
    ];
    return nested.some(inner => isDatabaseClosedError(inner, depth + 1));
}
