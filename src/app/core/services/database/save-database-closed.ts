import { Injectable, signal } from '@angular/core';
import type { RxStorage, RxStorageInstance, RxStorageInstanceCreationParams } from 'rxdb';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * The save database closed under a running tab (ticket #3123).
 *
 * IndexedDB can take a database away from a page that holds it open: another
 * connection opening it at a higher IndexedDB version (Dexie closes on
 * `versionchange`), a delete from the browser's site-data settings, or the
 * browser closing it itself. RxDB's Dexie storage has no way back from that
 * on its own, so every write from then on throws Dexie's
 * `DatabaseClosedError` (or RxDB's own "RxStorageInstanceDexie is closed").
 * Before #3123, each one reached the crash reporter on its own and the player
 * was told nothing, while their progress silently stopped being kept.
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
 * What closes it nine times in ten (launch night): iOS. Safari (and
 * every iOS browser, which is Safari underneath) closes a page's IndexedDB
 * connections when the tab goes to the background, the phone locks or memory
 * runs short, and Dexie hears it as `close`. The database itself is still
 * there, so the tab reopens it in place (`save-database-reopen.ts`) once it
 * is visible again, instead of asking for a reload every time the player
 * switches apps.
 *
 * The save is in one of three states (`state`):
 *
 * - `open`: writes go straight through.
 * - `reopening`: the browser closed a connection (Dexie's `close`), or a
 *   read or write met Dexie's `DatabaseClosedError` while the save read
 *   open: Dexie had lost the connection with no `close` the tab heard
 *   (PMD-ONLINE-G, `DatabaseService.reopenAfterFailure`). Writes WAIT (`closedSaveGuard`) rather than fail. Once the tab is
 *   visible the closed connections are opened again, and every collection's
 *   documents are checked against what the tab knew they were
 *   (`SaveReopen.verify`). If they are the same, the waiting writes go
 *   through in the order they were made, each against the revision it
 *   expected (a document changed under it is a conflict, never a blind
 *   overwrite), and the state is `open` again.
 * - `closed`: for good. A `versionchange` (another connection upgrading or
 *   deleting the database), a collection RxDB closed (COL21), a reopen that
 *   failed or found the documents changed, or a call that met a closed
 *   connection again on its retry after a reopen. Or a newer build asked
 *   for the save and the tab let go of it, its waiting writes landed first
 *   (`save-handover.ts`).
 *   No write reaches the storage at all (`closedSaveGuard`; the guarded save
 *   writes, `DatabaseService.withSaveMutation`, do not even start), and
 *   `SaveDatabaseFailureHostService` puts up a prompt whose only way out is
 *   Reload (PMD-ONLINE-5 and -8: the game carried on and the progress was
 *   silently lost). Reloading reopens the database; what was kept is
 *   whatever was written before `closedAt`.
 *
 * What a close the tab reopens from can lose, exactly:
 *
 * - A write whose IndexedDB transaction was running at the moment of the
 *   close. The browser aborts it, and its caller gets the error as any
 *   failed write would. It is not retried. (A call Dexie refused for want
 *   of a connection, `DatabaseClosedError`, started no transaction, and is
 *   made once more after the reopen: `closedSaveGuard`.)
 * - The writes waiting while the save reopens, if the page never gets back
 *   to visible (iOS discards a background tab it needs the memory of), or if
 *   the reopen fails (they are then refused, as every write after a close
 *   was before). They live only in the page's memory until then.
 * - Nothing else: everything written before the close is in the database,
 *   which is what the check confirms before any new write lands.
 *
 * `CrashReportService.reportSaveClosed` reports the close ONCE, as a
 * degradation (`SAVE_CLOSED_REPORT`), and the failures after it go to
 * devtools only. A close the tab reopened from is reported the first time
 * in a page, tagged with how the reopen went (`reopen`), and after that only
 * logged: it happens on every app switch on an iPhone.
 */
export type SaveConnectionState = 'open' | 'reopening' | 'closed';

@Injectable({ providedIn: 'root' })
export class SaveDatabaseClosedService {
    private readonly _closedAt = signal<number | null>(null);
    /** When the save closed (epoch ms), or null while it is open. Set in both `reopening` and `closed`. */
    readonly closedAt = this._closedAt.asReadonly();

    private readonly _state = signal<SaveConnectionState>('open');
    /** See the top of this file. */
    readonly state = this._state.asReadonly();

    /** Writes waiting for the reopen, told how it went. */
    private waiting: ((open: boolean) => void)[] = [];

    /** `DatabaseService`'s way in to a reopen (`setReopener`). */
    private reopener: ((detail: SaveClosedDetail) => boolean) | null = null;

    /**
     * How a call that met a closed connection asks for the save to be
     * reopened (`DatabaseService`, which owns the connections). This service
     * sits below both it and the crash reporter, so the reporter asks here.
     */
    setReopener(reopener: (detail: SaveClosedDetail) => boolean): void {
        this.reopener = reopener;
    }

    /**
     * A read or write failed because Dexie had lost its connection, with no
     * `close` event to say so (PMD-ONLINE-G: `playtime/read`, the tab
     * visible): reopen the save rather than call it lost. True while a
     * reopen is running for it, started now or already, so the caller waits
     * for its verdict (`writable`) instead of closing the save; false when
     * there is none to wait for (closed for good, nothing open, or no
     * reopener), and the failure is the closed save as before.
     */
    reopenAfterFailure(detail: SaveClosedDetail): boolean {
        const state = this._state();
        if (state === 'reopening') return true;
        if (state === 'closed') return false;
        return this.reopener?.(detail) ?? false;
    }

    /**
     * How many times the save has left `open` in this page: a close for
     * good, a reopen starting, or this tab replacing its own database. Never goes down, so a reader that saw one
     * value and later sees another knows the save closed in between, even
     * if a reopen has already put it back (`CrashReportService`'s held
     * transaction aborts).
     */
    private closures = 0;

    /** See `closures`. */
    closeCount(): number {
        return this.closures;
    }

    /** True while the save is not open: reopening or closed for good. */
    isClosed(): boolean {
        return this._closedAt() !== null;
    }

    /** True once the save is closed for good (only a reload reopens it). */
    isLost(): boolean {
        return this._state() === 'closed';
    }

    /**
     * Whether a write may go ahead: true while the save is open, false once
     * it is closed for good, and while it is reopening a promise of which of
     * the two it turned out to be.
     */
    writable(): boolean | Promise<boolean> {
        const state = this._state();
        if (state === 'open') return true;
        if (state === 'closed') return false;
        return new Promise(resolve => this.waiting.push(resolve));
    }

    /**
     * Mark the save closed for good. True the first time, false when it
     * already was. A reopen in progress is abandoned: the writes waiting on
     * it are refused.
     */
    markClosed(now: number = Date.now()): boolean {
        if (this._state() === 'closed') return false;
        if (this._state() === 'open') this.closures++;
        if (this._closedAt() === null) this._closedAt.set(now);
        this._state.set('closed');
        this.release(false);
        return true;
    }

    /** The browser closed a connection and the tab will try to reopen it. True when this starts a reopen. */
    markReopening(now: number = Date.now()): boolean {
        if (this._state() !== 'open') return false;
        this.closures++;
        this._closedAt.set(now);
        this._state.set('reopening');
        return true;
    }

    /** The reopen worked: the save is open again and the waiting writes go ahead. False when it was no longer reopening. */
    markReopened(): boolean {
        if (this._state() !== 'reopening') return false;
        this._closedAt.set(null);
        this._state.set('open');
        this.release(true);
        return true;
    }

    /** Nonzero while this tab replaces its own save database (`beginReplace`). */
    private replacements = 0;

    /**
     * This tab is closing its own save database to open a fresh one in its
     * place (`DatabaseService.recreate`, PMD-ONLINE: SaveNotWrittenError,
     * 88 events from 2026-12-03). Until `endReplace`, a failure of the OLD
     * database (a write in flight when it closed: COL21, "RxStorageInstanceDexie
     * is closed") is that close, this tab's own, and never closes the save
     * (`replacing`, read by `CrashReportService.reportSaveClosed`).
     */
    beginReplace(): void {
        this.replacements += 1;
        // The old connection closes: its aborted transactions are that close.
        this.closures++;
    }

    /** The replace `beginReplace` started is over, opened or not. */
    endReplace(): void {
        this.replacements = Math.max(0, this.replacements - 1);
    }

    /** True between `beginReplace` and `endReplace`. */
    replacing(): boolean {
        return this.replacements > 0;
    }

    /**
     * The old save database is closed and a fresh one is about to open on a
     * new connection: whatever closed the old one (for good, or for a reopen)
     * says nothing about it, so the save is `open` again. Without this a
     * recreate after the save was marked closed refused every write of the
     * fresh database, its own open's included, and the open failed with
     * `SaveNotWrittenError`. Writes still waiting on a reopen belonged to the
     * old database and are refused.
     */
    markReplaced(): void {
        this._closedAt.set(null);
        this._state.set('open');
        this.release(false);
    }

    private release(open: boolean): void {
        const waiting = this.waiting;
        this.waiting = [];
        for (const resolve of waiting) resolve(open);
    }
}

/**
 * How the tab learnt the save had closed. `write` is any call that failed
 * with a closed-save error, a read included (COL21, `isCollectionClosedError`);
 * `collection` is RxDB closing one of the save's collections under the tab
 * (`watchSaveCollections`); `handover` is this tab letting go of the save
 * because a newer build asked for it (`save-handover.ts`).
 */
export type SaveClosedVia = 'write' | 'versionchange' | 'close' | 'collection' | 'handover';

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
    /**
     * For a `close`: how reopening it went. `ok`, or why the save stayed
     * closed (`SaveReopenOutcome`'s `reason`, and the collection it was found
     * in when there is one: `changed:pmdRoster`).
     */
    reopen?: string;
}

/**
 * The one report a closed save sends, whichever way it was found: a
 * degradation (`CrashReportService.captureDegradation`), not an error. The
 * game copes with it by asking for the reload.
 */
export const SAVE_CLOSED_REPORT = { where: 'save/closed', message: 'Save database closed under the tab' } as const;

/**
 * The same close found by a `versionchange`: another connection upgrading or
 * deleting the database, which is nearly always a newer build retiring the
 * old one after its migration (`retire-migrated-database.ts`), so one tab
 * outliving a deploy. Not a fault (772 events by 2026-12-12): sent at `info`,
 * so it is a breadcrumb and a count in the daily summary
 * (`expected-network.ts`), never an event. Its own message, under the same
 * `where`, so the budget can tell it from a close the browser made. A tab
 * that let go when asked (`handover`) is the same one tab, told sooner, and
 * is sent as this too; its `via` tag tells the two apart.
 */
export const SAVE_CLOSED_BY_VERSIONCHANGE_REPORT = {
    where: SAVE_CLOSED_REPORT.where,
    message: 'Save database closed under the tab by a versionchange',
} as const;

/**
 * What a close the tab reopened from sends, once a page, as information
 * (`CrashReportService.reportSaveReopened`). Its own `where`, so the dedupe
 * that keeps it to once a page never swallows a later `SAVE_CLOSED_REPORT`.
 */
export const SAVE_REOPENED_REPORT = { where: 'save/reopened', message: 'Save database reopened after the browser closed it' } as const;

/** What Dexie hands on of IndexedDB's `versionchange`: `newVersion`, null for a delete. */
export interface SaveConnectionEvent {
    newVersion?: number | null;
}

/** What `watchSaveConnection` needs of a Dexie (`Dexie.on`, `Dexie.backendDB`). */
export interface SaveConnectionEvents {
    on(event: 'versionchange', listener: (event?: SaveConnectionEvent) => void): void;
    /** Dexie has opened a connection; `sticky` hears every open, not only the next. */
    on(event: 'ready', listener: () => void, sticky: boolean): void;
    /** The IndexedDB connection Dexie holds now, null while it holds none. */
    backendDB(): unknown;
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
 * - `close`: the browser closed it: iOS with the tab in the background or
 *   the phone locked (PMD-ONLINE-G), site data cleared, storage evicted, its
 *   storage backend lost. A `close` from a connection Dexie has already
 *   replaced (the tab reopened it, and the old one's event came late) is
 *   not passed on. One that comes while Dexie holds no connection at all
 *   is: Dexie drops the connection itself before this is told.
 *
 * `close` is IndexedDB's own event, listened for on each connection Dexie
 * opens, and never Dexie's event of that name. Up to 4.0 Dexie handed on
 * IndexedDB's; since 4.4 (rxdb 17) it fires its own on every `close()`,
 * the tab's too, with no connection in it. Read as the browser's, that
 * failed the first open of every save with a migration to run, and a
 * save the browser really had closed was not noticed at all.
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
    // Fired in the open's own microtasks, so no `close` can come before it.
    // On a Dexie already open it comes a microtask later, when the tab may
    // have closed it again: nothing to listen to then, and a throw here
    // would land in Dexie's open.
    db.on('ready', () => {
        const opened = db.backendDB() as EventTarget | null;
        if (!opened) return;
        opened.addEventListener('close', () => {
            const held = db.backendDB();
            if (held !== null && held !== opened) return;
            closed('close', named);
        });
    }, true);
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
 * (`ensureRxCollectionIsNotClosed`, thrown by `find`, `findOne` and the
 * rest, and since rxdb 17 also `isWriteAllowed`, thrown by `insert`,
 * `upsert` and the other writes, on a collection whose `closed` is set).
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
 * The storage calls that read or write the save, each retried once after a
 * reopen when it met a closed connection (`closedSaveGuard`). Not
 * `changeStream` (an observable, which RxDB re-subscribes on its own), nor
 * `cleanup`, `close` or `remove` (this tab's own housekeeping).
 */
export const RETRIED_CALLS = ['bulkWrite', 'findDocumentsById', 'query', 'count', 'getChangedDocumentsSince', 'getAttachmentData'] as const;

/**
 * `storage`, with every `bulkWrite` held at the gate: refused once the save
 * is closed for good, before it reaches IndexedDB, and kept waiting while it
 * reopens (`SaveDatabaseClosedService.writable`). Every RxDB write, guarded
 * or not, is a `bulkWrite` (the same seam RxDB's own validation wrapper
 * uses), so this is the one place that can say no write is attempted on a
 * closed save.
 *
 * And every read and write (`RETRIED_CALLS`) that fails because Dexie lost
 * its connection (`isReopenableClosedError`) asks `reopen` for the save to
 * be opened again, waits for that at the gate, and is made once more
 * (PMD-ONLINE-G). Dexie refuses such a call before it starts a transaction,
 * so nothing of it was written and the retry is the call itself; a write
 * still carries the revisions it expected, so a document changed meanwhile
 * is a conflict, never an overwrite. A reopen that fails, or a retry that
 * meets a closed connection again, gives the caller the error, and the
 * save is closed for good (`markRetried`: a reopen is asked for once a call).
 *
 * `onInstance` is told about every instance it wraps (the reopen's record of
 * the documents, `SaveReopen.track`), with the instance's reads as they were
 * before the wrap: the reopen's own check reads through those, since a check
 * that waited for the reopen it is part of would never end.
 */
export function closedSaveGuard<Internals, Options>(
    storage: RxStorage<Internals, Options>,
    writable: () => boolean | Promise<boolean>,
    onInstance?: (instance: RxStorageInstance<unknown, Internals, Options>, unguarded: RxStorageInstance<unknown, Internals, Options>) => void,
    reopen?: (detail: SaveClosedDetail) => boolean,
): RxStorage<Internals, Options> {
    return Object.assign({}, storage, {
        async createStorageInstance<RxDocType>(params: RxStorageInstanceCreationParams<RxDocType, Options>) {
            const instance = await storage.createStorageInstance(params);
            const calls = instance as unknown as Record<string, unknown>;
            // The instance with its calls as they were: prototype-chained, so
            // the rest of it (its schema, its name) reads through.
            const unguarded = Object.create(instance) as Record<string, unknown>;
            for (const name of RETRIED_CALLS) {
                const call = calls[name];
                if (typeof call !== 'function') continue;
                const bound = (call as (...args: unknown[]) => Promise<unknown>).bind(instance);
                unguarded[name] = bound;
                calls[name] = (...args: unknown[]) =>
                    bound(...args).catch((error: unknown) =>
                        retryAfterReopen(error, () => bound(...args), writable, reopen, {
                            collection: params.collectionName,
                            at: `storage/${name}`,
                        }),
                    );
            }
            const reached = calls['bulkWrite'] as typeof instance.bulkWrite;
            instance.bulkWrite = (rows, context) => {
                const gate = writable();
                if (gate === true) return reached(rows, context);
                if (gate === false) return Promise.reject(new SaveNotWrittenError());
                return gate.then(open => (open ? reached(rows, context) : Promise.reject(new SaveNotWrittenError())));
            };
            onInstance?.(
                instance as unknown as RxStorageInstance<unknown, Internals, Options>,
                unguarded as unknown as RxStorageInstance<unknown, Internals, Options>,
            );
            return instance;
        },
    });
}

/**
 * `error` from a storage call: when it is a connection Dexie lost and a
 * reopen is running for it, the call made once more after the reopen
 * worked. Otherwise, or when the reopen failed, `error` itself.
 */
async function retryAfterReopen<T>(
    error: unknown,
    again: () => Promise<T>,
    writable: () => boolean | Promise<boolean>,
    reopen: ((detail: SaveClosedDetail) => boolean) | undefined,
    detail: SaveClosedDetail,
): Promise<T> {
    if (!reopen || !isReopenableClosedError(error) || !reopen(detail)) throw error;
    console.warn('[save] a call met a closed connection: reopening the save, then making it again', detail, error);
    if (!(await writable())) throw error;
    try {
        return await again();
    } catch (retryError: unknown) {
        // Reopened and closed again at once: not one to reopen from twice.
        markRetried(retryError);
        throw retryError;
    }
}

/** RxDB's message for a call on a storage instance it has closed itself. */
const RXDB_INSTANCE_CLOSED = 'RxStorageInstanceDexie is closed';

/** Errors a call met again after the reopen it asked for (`markRetried`). */
const RETRIED = new WeakSet<object>();

/**
 * `error` is what a call met on its retry after a reopen. It is never reopened
 * from again (`isReopenableClosedError`): the save is closed for good.
 */
export function markRetried(error: unknown): void {
    if (typeof error === 'object' && error !== null) RETRIED.add(error);
}

/**
 * Whether `error` is Dexie's own `DatabaseClosedError` (or wraps it): Dexie
 * no longer holds a connection to the collection's database, which opening
 * it again can mend (`DatabaseService.reopenAfterFailure`). Not:
 *
 * - `SaveNotWrittenError`: this tab's own refusal, once the save is closed.
 * - RxDB's COL21 and "RxStorageInstanceDexie is closed": RxDB closed the
 *   collection or its instance, and nothing in the page reopens those.
 * - an error already met on a retry (`markRetried`).
 */
export function isReopenableClosedError(error: unknown): boolean {
    const chain = errorChain(error);
    if (chain.some(entry => RETRIED.has(entry) || entry['name'] === 'SaveNotWrittenError' || isCollectionClosedError(entry))) return false;
    if (chain.some(entry => typeof entry['message'] === 'string' && entry['message'].includes(RXDB_INSTANCE_CLOSED))) return false;
    return chain.some(entry => entry['name'] === 'DatabaseClosedError');
}

/** `error` and every error it wraps, as `isDatabaseClosedError` walks them. Bounded, so a cyclic error cannot hold it. */
function errorChain(error: unknown, depth = 0, found: Record<string, unknown>[] = []): Record<string, unknown>[] {
    if (depth > 4 || !isRecord(error) || found.includes(error)) return found;
    found.push(error);
    for (const inner of nestedErrors(error)) errorChain(inner, depth + 1, found);
    return found;
}

/** What `error` wraps: RxDB's `parameters.error` and `errors`, Dexie's `inner` and `failures`, a `cause`. */
function nestedErrors(error: Record<string, unknown>): unknown[] {
    const parameters = error['parameters'];
    return [
        error['cause'],
        error['inner'],
        isRecord(parameters) ? parameters['error'] : undefined,
        ...(Array.isArray(error['errors']) ? (error['errors'] as unknown[]) : []),
        ...(isRecord(parameters) && Array.isArray(parameters['errors']) ? (parameters['errors'] as unknown[]) : []),
        // Dexie's BulkError keeps the failure of each write it carried here.
        ...(Array.isArray(error['failures']) ? (error['failures'] as unknown[]) : []),
    ];
}

/** Dexie's own message for it, and RxDB's for a storage instance it already closed. A closed RxDB collection (COL21) counts too. */
const CLOSED_MESSAGES = ['Database has been closed', RXDB_INSTANCE_CLOSED];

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
    return nestedErrors(error).some(inner => isDatabaseClosedError(inner, depth + 1));
}
