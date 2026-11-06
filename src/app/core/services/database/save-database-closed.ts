import { Injectable, signal } from '@angular/core';
import type { RxStorage, RxStorageInstanceCreationParams } from 'rxdb';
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
 * What it does instead: `CrashReportService.reportSaveClosed` marks the save
 * closed (`closedAt`) on whichever comes first, Dexie saying its connection
 * went (`watchSaveConnection`: `versionchange` or `close`) or a write
 * failing with the error. That is reported ONCE, as a degradation
 * (`SAVE_CLOSED_REPORT`), and the failures after it go to devtools only.
 * From then on no write reaches the storage at all (`closedSaveGuard`; the
 * guarded save writes, `DatabaseService.withSaveMutation`, do not even
 * start), and `SaveDatabaseFailureHostService` puts up a prompt whose only
 * way out is Reload (PMD-ONLINE-5 and -8: the game carried on and the
 * progress was silently lost). Reloading reopens the database; what was
 * kept is whatever was written before `closedAt`.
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

    /** Mark the save closed. True the first time, false when it already was. */
    markClosed(now: number = Date.now()): boolean {
        if (this._closedAt() !== null) return false;
        this._closedAt.set(now);
        return true;
    }
}

/** How the tab learnt the save had closed. */
export type SaveClosedVia = 'write' | 'versionchange' | 'close';

/**
 * The one report a closed save sends, whichever way it was found: a
 * degradation (`CrashReportService.captureDegradation`), not an error. The
 * game copes with it by asking for the reload.
 */
export const SAVE_CLOSED_REPORT = { where: 'save/closed', message: 'Save database closed under the tab' } as const;

/** The two events of a Dexie connection that mean it is going away (`Dexie.on`). */
export interface SaveConnectionEvents {
    on(event: 'versionchange', listener: () => void): void;
    on(event: 'close', listener: () => void): void;
}

/**
 * Listen for the save's IndexedDB connection being taken away from the tab,
 * so the prompt does not wait for the next write to find out. Called from
 * the Dexie storage's `onCreate`, once per collection database.
 *
 * - `versionchange`: another tab is deleting or upgrading this database (a
 *   newer build's migration removes the old version's), and Dexie's own
 *   handler closes the connection to let it.
 * - `close`: the browser closed it (site data cleared, storage evicted).
 *
 * Neither fires for a `close()` this tab makes itself, nor for one already
 * closed; `DatabaseService` still ignores both while no save is open (the
 * open's own migrations, a recreate).
 */
export function watchSaveConnection(db: SaveConnectionEvents, closed: (via: SaveClosedVia) => void): void {
    db.on('versionchange', () => closed('versionchange'));
    db.on('close', () => closed('close'));
}

/** What a write gets once the save is known closed. Dexie's own message, so `isDatabaseClosedError` knows it. */
export class SaveNotWrittenError extends Error {
    constructor() {
        super('Database has been closed: the save closed under the tab, so this write was not attempted');
        this.name = 'SaveNotWrittenError';
    }
}

/**
 * `storage`, with every `bulkWrite` refused once `isClosed()` is true,
 * before it reaches IndexedDB. Every RxDB write, guarded or not, is a
 * `bulkWrite` (the same seam RxDB's own validation wrapper uses), so this is
 * the one place that can say no write is attempted on a closed save.
 */
export function closedSaveGuard<Internals, Options>(
    storage: RxStorage<Internals, Options>,
    isClosed: () => boolean,
): RxStorage<Internals, Options> {
    return Object.assign({}, storage, {
        async createStorageInstance<RxDocType>(params: RxStorageInstanceCreationParams<RxDocType, Options>) {
            const instance = await storage.createStorageInstance(params);
            const bulkWrite = instance.bulkWrite.bind(instance);
            instance.bulkWrite = (rows, context) =>
                isClosed() ? Promise.reject(new SaveNotWrittenError()) : bulkWrite(rows, context);
            return instance;
        },
    });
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
