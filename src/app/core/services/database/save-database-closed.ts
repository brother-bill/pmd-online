import { Injectable, signal } from '@angular/core';
import type { RxStorage, RxStorageInstanceCreationParams } from 'rxdb';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * The save database closed under a running tab (ticket #3123).
 *
 * IndexedDB can take a database away from a page that holds it open: another
 * connection opening it at a higher IndexedDB version (Dexie closes on
 * `versionchange`), a delete from the browser's site-data settings, or the
 * browser closing it itself (eviction, a storage backend that went away).
 * RxDB's Dexie storage has no way back from that inside the page, so every
 * write from then on throws Dexie's `DatabaseClosedError` (or RxDB's own
 * "RxStorageInstanceDexie is closed"). Before this, each one reached the
 * crash reporter on its own and the player was told nothing, while their
 * progress silently stopped being kept.
 *
 * What does NOT close it (PMD-ONLINE-G, launch day 2026-12-01): a second tab
 * of the game, of the same build or of a newer one with the same schemas.
 * Every collection is its own IndexedDB database named
 * `rxdb-dexie-<db>--<schema version>--<name>` and always opened at the same
 * IndexedDB version (RxDB's Dexie storage declares `version(1)`), so a build
 * with the same schemas opens exactly what this tab holds, at the version it
 * holds it. `e2e/tests/save-closed-two-tabs.spec.ts` holds that in a browser.
 *
 * What DOES, since ticket #5276: a newer build that bumps one of the
 * schemas. It opens a NEW database under the new version's name, migrates
 * into it, and then deletes the old one (`retire-migrated-database.ts`),
 * which is a `versionchange` here. Before that it only cleared the old
 * database's table, and this tab heard only from RxDB, which closed the
 * collection under it with no prompt
 * (`e2e/tests/save-schema-bump-two-tabs.spec.ts`).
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

/**
 * How the tab learnt the save had closed. `write` is any call that failed
 * with a closed-save error, a read included (COL21, `isCollectionClosedError`);
 * `collection` is RxDB closing one of the save's collections under the tab
 * (`watchSaveCollections`).
 */
export type SaveClosedVia = 'write' | 'versionchange' | 'close' | 'collection';

/**
 * What else the tab could tell about the close, sent as the report's tags
 * beside `via` (PMD-ONLINE-G arrived with only the trigger and the release
 * to go on). Each is absent when that path cannot know it.
 */
export interface SaveClosedDetail {
    /** The collection whose connection went: the last part of its Dexie database's name. */
    collection?: string;
    /**
     * For a `versionchange`: whether the other connection is upgrading the
     * database (`upgrade`, a higher version) or deleting it (`delete`, no
     * version: a newer build of the game that migrated this collection, the
     * browser's site-data settings, or devtools).
     */
    change?: 'upgrade' | 'delete';
    /** For a failed write: where the write came from (its `where`). */
    at?: string;
}

/**
 * The one report a closed save sends, whichever way it was found: a
 * degradation (`CrashReportService.captureDegradation`), not an error. The
 * game copes with it by asking for the reload.
 */
export const SAVE_CLOSED_REPORT = { where: 'save/closed', message: 'Save database closed under the tab' } as const;

/** The two events of a Dexie connection that mean it is going away (`Dexie.on`). */
export interface SaveConnectionEvents {
    /** Dexie hands on IndexedDB's own event: `newVersion` is null for a delete. */
    on(event: 'versionchange', listener: (event?: { newVersion?: number | null }) => void): void;
    on(event: 'close', listener: () => void): void;
}

/** `rxdb-dexie-pmd_online_db--9--pmdTownRecords` → `pmdTownRecords`; undefined for any other name. */
export function saveCollectionOf(dexieName: string | undefined): string | undefined {
    if (!dexieName?.startsWith('rxdb-dexie-')) return undefined;
    const parts = dexieName.split('--');
    return parts.length >= 3 ? parts[parts.length - 1] : undefined;
}

/**
 * Listen for the save's IndexedDB connection being taken away from the tab,
 * so the prompt does not wait for the next write to find out. Called from
 * the Dexie storage's `onCreate`, once per collection database.
 *
 * - `versionchange`: another connection is upgrading this database to a
 *   higher IndexedDB version or deleting it, and Dexie's own handler closes
 *   the connection to let it. A delete is a newer build that migrated this
 *   collection (see the top of this file), the browser's site-data settings
 *   or devtools. No build of the game upgrades one: that is Dexie patching
 *   a schema it found short of its declared indexes (it bumps the version
 *   to add them).
 * - `close`: the browser closed it (site data cleared, storage evicted, its
 *   storage backend lost).
 *
 * Neither fires for a `close()` this tab makes itself, nor for one already
 * closed; `DatabaseService` still ignores both while no save is open (the
 * open's own migrations, a recreate).
 */
export function watchSaveConnection(
    db: SaveConnectionEvents,
    dexieName: string | undefined,
    closed: (via: SaveClosedVia, detail: SaveClosedDetail) => void,
): void {
    const collection = saveCollectionOf(dexieName);
    const named: SaveClosedDetail = collection ? { collection } : {};
    db.on('versionchange', event => {
        const newVersion = event?.newVersion;
        const change = newVersion === null ? 'delete' : typeof newVersion === 'number' ? 'upgrade' : undefined;
        closed('versionchange', change ? { ...named, change } : named);
    });
    db.on('close', () => closed('close', named));
}

/** The slice of an `RxCollection` `watchSaveCollections` reads. */
export interface WatchedSaveCollection {
    readonly name: string;
    /** RxDB runs these after it closed the collection because its meta document was deleted. */
    readonly onRemove: (() => void | Promise<void>)[];
}

/**
 * Listen for RxDB closing one of the save's collections under the tab
 * (PMD-ONLINE-1J, launch day 2026-12-02: COL21 from `getTownRecords`).
 *
 * This is NOT the Dexie connection going (`watchSaveConnection`, which stays
 * open here). Each collection listens to the database's internal store for
 * the DELETE of its own meta document (`<name>-<schema version>`), and on
 * one closes itself and runs `onRemove` (rxdb's `rx-collection.js`,
 * `listenToRemoveSub`). With `multiInstance` (the default, kept) that store's
 * changes reach every tab of the origin, so the delete can come from another
 * tab: a newer build migrating the collection to its next schema version
 * (`rx-migration-remove-collection-meta`), or a recovery screen's
 * `removeRxDatabase`. From then on every call on the collection, read or
 * write, throws COL21 before it reaches the storage, and nothing in the page
 * can reopen it short of a reload.
 *
 * `onRemove` does not run for a `close()` this tab makes itself (a recreate
 * closes first, which drops the listener), so it is only ever the other
 * tab's doing.
 */
export function watchSaveCollections<T extends { [K in keyof T]: WatchedSaveCollection }>(
    collections: T,
    closed: (via: SaveClosedVia, detail: SaveClosedDetail) => void,
): void {
    for (const collection of Object.values(collections) as WatchedSaveCollection[]) {
        collection.onRemove.push(() => closed('collection', { collection: collection.name }));
    }
}

/**
 * RxDB's COL21: "The RxCollection is closed or removed already, either from
 * this JavaScript realm or from another, like a browser tab"
 * (`ensureRxCollectionIsNotClosed`, rxdb 16, thrown by `find`, `findOne`,
 * `insert`, `upsert` and the rest on a collection whose `closed` is set).
 * Read by its code, which the production build keeps (only the dev-mode
 * plugin adds the sentence).
 */
export function isCollectionClosedError(error: unknown): boolean {
    if (!isRecord(error)) return false;
    if (error['code'] === 'COL21') return true;
    const message = error['message'];
    return typeof message === 'string' && message.includes('RxError (COL21)');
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

/** Dexie's own message for it, and RxDB's for a storage instance it already closed. A closed RxDB collection (COL21) counts too. */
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
    if (isCollectionClosedError(error)) return true;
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
