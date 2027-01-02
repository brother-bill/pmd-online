import type { RxCollectionCreator, RxDatabase, RxDocumentData, RxStorage } from 'rxdb';
import { timeoutSignal } from '../../../shared/lib/util/timeout-signal';
import { BALANCE } from '../../../shared/config/balance.config';
import { forgetFailedReads } from './failed-save-read';
import { foldRetiredCollections, type FoldOrphan, type FoldStep, type SaveFold } from './save-fold';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import {
    INTERNAL_CONTEXT_MIGRATION_STATUS,
    OPEN_COLLECTIONS,
    addRxPlugin,
    createRevision,
    createRxDatabase,
    getPrimaryKeyOfInternalDocument,
    getSingleDocument,
    now,
    writeSingle,
} from 'rxdb';

/**
 * Opening the save database — everything a boot does before `ready`, and the
 * three things 2026-09-28 taught about it.
 *
 * 1. **A failed migration must not stay failed.** RxDB records each
 *    collection's migration in a status document keyed by the TARGET version
 *    (`pmdTownRecords-v-6`), and `migratePromise()` races the fresh run
 *    against whatever that document already says. #436 shipped v6 without
 *    strategy 6, every returning save wrote `status: ERROR` there, and #444's
 *    strategy could never run: the next boot read the old ERROR before its
 *    own attempt got anywhere and threw DM4 again. Worse, the throw makes
 *    `createRxCollection` close the collection's storage while that attempt
 *    is still writing into it, so the attempt fails with "RxStorageInstanceDexie
 *    is closed" and writes a NEW ERROR — the failure feeds itself on every
 *    reload, forever (`database.migration-recovery.spec.ts` reproduces the
 *    loop). `resetFailedMigrations` puts such a document back to RUNNING
 *    before the collections open, so every boot retries from scratch and an
 *    error it reports is this boot's own.
 * 2. **Migrations run one collection at a time, and we await each.**
 *    Collections are added with `autoMigrate: false` and migrated in order
 *    here, so a failure names the exact collection, and nothing is still
 *    migrating in the background when a failed database is closed (which is
 *    how a storage gets closed under a running migration in the first place).
 * 3. **One tab opens the database at a time.** The whole open — create,
 *    reset, add, migrate, fold — runs inside the `lock` (a Web Lock in the app).
 *    A second tab of the same build waits and then finds nothing to migrate,
 *    instead of racing the first through RxDB's per-collection leader
 *    election. A tab still running an OLDER build holds no lock once its save
 *    is open. It is asked to let go before the first migration
 *    (`beforeMigrations`, `save-handover.ts`), and told by the delete of the
 *    version it held after it (`retire-migrated-database.ts`).
 */

// `migrationNeeded`/`migratePromise` below are this plugin's. RxDB ignores a
// second registration of the same plugin, so it is safe at module level.
addRxPlugin(RxDBMigrationSchemaPlugin);

/** Runs `work` while holding the named exclusive lock. */
export type SaveDatabaseLock = <T>(name: string, work: () => Promise<T>) => Promise<T>;

/**
 * How long a tab waits for another tab's open before giving up and showing
 * the recovery screen. A real open-and-migrate is well under a second; a lock
 * still held after this long belongs to a tab that is stuck, and a player
 * looking at a dead title screen is the outcome this whole module exists to
 * prevent.
 */
export const SAVE_DATABASE_LOCK_TIMEOUT_MS = 60_000;

/**
 * The Web Locks API, where the browser has it; otherwise the work runs
 * unlocked (RxDB's own per-collection leader election is still underneath).
 */
export const webLock: SaveDatabaseLock = async (name, work) => {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    if (!locks) return work();
    // `timeoutSignal`, not `AbortSignal.timeout`: iOS 15's WebKit has Web
    // Locks but not that, and the throw was the save-failed screen.
    const signal = timeoutSignal(SAVE_DATABASE_LOCK_TIMEOUT_MS);
    try {
        return await locks.request(name, { mode: 'exclusive', signal }, () => work());
    } catch (error) {
        // Only the WAIT can time out; the signal is ignored once the lock is held.
        if ((error instanceof DOMException && error.name === 'TimeoutError') || (signal.aborted && error === signal.reason)) {
            throw new SaveDatabaseOpenError(LOCK_TIMEOUT_CODE, null, 'another tab held the save open', error);
        }
        throw error;
    }
};

export const LOCK_TIMEOUT_CODE = 'LOCK_TIMEOUT';

/**
 * How long one collection's migration may take before the open gives up.
 *
 * Not for slow migrations — a thousand-Pokémon roster migrates in seconds.
 * For the one that never ends, holding the open lock with no dialog: the dead
 * Play button again. What can hold one:
 *
 * - The leader election. RxDB runs a migration only in the tab that leads
 *   that collection AT ITS NEW VERSION, so a tab on an older build is never
 *   in it. On rxdb 16 a tab that failed the same migration kept its
 *   leadership until it was closed; rxdb 17 lets go.
 * - The delete of the old version's database, waiting for a suspended tab
 *   (rxdb 17; reproduced in Chromium and WebKit, 2026-12-31). It has its
 *   own, much shorter bound now (`retireMigratedStorage`).
 * - A suspended tab holding a write transaction open on a database the
 *   migration reads. Nothing gets past that safely, and this bound is what
 *   ends the wait.
 *
 * A file the browser cannot open or read on disk does not wait for this: it
 * is opened once more, and then ends the open as the disk's own failure
 * (`OpenSaveDatabaseOptions.disk`).
 */
export const SAVE_MIGRATION_TIMEOUT_MS = 45_000;

export const MIGRATION_TIMEOUT_CODE = 'MIGRATION_TIMEOUT';

/**
 * The open went through, but the browser deleted the storage under it on
 * the way (`save-database-deleted.ts`), so it is not a save to play on. An
 * open that FAILED of a deletion keeps the browser's own code instead.
 */
export const STORAGE_DELETED_CODE = 'STORAGE_DELETED';

/**
 * A retired collection could not be folded into its target (doc 74 §5,
 * `save-fold.ts`); the error's `collection` is the retired name. Its rows are
 * still in the retired storage, which the fold removes only after they have
 * landed, so the next open folds it again from the start.
 */
export const FOLD_FAILED_CODE = 'FOLD_FAILED';

/** Codes whose likeliest cause is another tab of the game; the dialog says so. */
export const OTHER_TAB_CODES: readonly string[] = [LOCK_TIMEOUT_CODE, MIGRATION_TIMEOUT_CODE];

/** `work`, or `onTimeout()`'s error once `ms` have passed without it settling. */
function bounded<T>(work: Promise<T>, ms: number, onTimeout: () => Error): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expiry = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(onTimeout()), ms);
    });
    return Promise.race([work, expiry]).finally(() => clearTimeout(timer));
}

/**
 * Why the save database would not open, in the two facts support needs:
 * RxDB's error code (`DM4`, `DB6`, …; `LOCK_TIMEOUT` for the wait above) and
 * the collection it happened in (null when it was not collection-specific).
 */
export class SaveDatabaseOpenError extends Error {
    constructor(
        readonly code: string,
        readonly collection: string | null,
        readonly detail: string,
        /** The error as RxDB threw it. */
        readonly source?: unknown,
        /**
         * True when the browser's storage itself never came up, so nothing
         * the game does (a reload, a restore) can open a save here. The
         * dialog then sends the player to the browser instead.
         */
        readonly storageFailed = false,
        /**
         * True when the browser deleted the save while it was opening (the
         * player cleared the site's data, `save-database-deleted.ts`). A
         * reload opens a fresh save, and the dialog says so.
         */
        readonly storageDeleted = false,
    ) {
        // `cause`, so the tracker sends the browser's or Dexie's error, with
        // its own stack, beside this one: without it PMD-ONLINE-4N arrived as
        // a code and the stack of the catch.
        super(`Save database failed to open: ${code}${collection ? ` in ${collection}` : ''} — ${detail}`, source === undefined ? undefined : { cause: source });
        this.name = 'SaveDatabaseOpenError';
    }
}

/** RxDB's error code, else the error's name — never empty. */
function errorCode(error: unknown): string {
    const code = (error as { code?: unknown } | null)?.code;
    if (typeof code === 'string' && code) return code;
    if (error instanceof Error && error.name) return error.name;
    return 'UNKNOWN';
}

/** The innermost message: DM4 carries the migration's own error as plain JSON. */
function errorDetail(error: unknown): string {
    const inner = (error as { parameters?: { error?: { message?: unknown } } } | null)?.parameters?.error;
    if (typeof inner?.message === 'string') return inner.message;
    if (error instanceof Error) return error.message;
    return String(error);
}

export function toSaveDatabaseOpenError(
    error: unknown,
    collection: string | null,
    storageFailed = false,
): SaveDatabaseOpenError {
    if (error instanceof SaveDatabaseOpenError) return error;
    const named = (error as { parameters?: { collection?: unknown } } | null)?.parameters?.collection;
    return new SaveDatabaseOpenError(
        errorCode(error),
        typeof named === 'string' ? named : collection,
        errorDetail(error),
        error,
        storageFailed,
    );
}

/** The shape RxDB stores a migration's status in (`RxMigrationStatus`). */
interface MigrationStatusDoc {
    id: string;
    key: string;
    context: string;
    data: {
        collectionName: string;
        status: 'RUNNING' | 'DONE' | 'ERROR';
        error?: unknown;
        count: { total: number; handled: number; percent: number };
    };
}

/** A status document this boot found in ERROR and put back to RUNNING. */
export interface ResetMigration {
    collection: string;
    version: number;
    /** What the failed run recorded — the error that used to be replayed. */
    error: unknown;
}

/**
 * Put every migration left in ERROR back to a fresh RUNNING state, for the
 * versions this build is about to open. Rewritten rather than deleted: RxDB
 * inserts a missing status doc with no `previous`, and an insert over a
 * DELETED doc is a 409 its status writer retries forever.
 */
export async function resetFailedMigrations(
    database: RxDatabase,
    creators: Record<string, RxCollectionCreator>,
): Promise<ResetMigration[]> {
    const reset: ResetMigration[] = [];
    for (const [collection, creator] of Object.entries(creators)) {
        const version = creator.schema.version;
        if (version === 0) continue;
        const id = getPrimaryKeyOfInternalDocument(
            [collection, 'v', version].join('-'),
            INTERNAL_CONTEXT_MIGRATION_STATUS,
        );
        const previous = (await getSingleDocument(database.internalStore, id)) as
            | RxDocumentData<MigrationStatusDoc>
            | undefined;
        if (previous?.data.status !== 'ERROR') continue;
        const document: RxDocumentData<MigrationStatusDoc> = {
            ...previous,
            data: {
                collectionName: collection,
                status: 'RUNNING',
                count: { total: 0, handled: 0, percent: 0 },
            },
            _meta: { ...previous._meta, lwt: now() },
            _rev: createRevision(database.token, previous),
        };
        await writeSingle(database.internalStore, { previous, document }, 'pmd-reset-failed-migration');
        reset.push({ collection, version, error: previous.data.error });
    }
    return reset;
}

export interface OpenSaveDatabaseOptions {
    name: string;
    storage: RxStorage<unknown, unknown>;
    collections: Record<string, RxCollectionCreator>;
    /** Defaults to `webLock`. */
    lock?: SaveDatabaseLock;
    /** Defaults to RxDB's own default (true): tabs share the database. */
    multiInstance?: boolean;
    /** Told about every stale ERROR cleared, before the retry runs. */
    onMigrationReset?: (reset: ResetMigration) => void;
    /**
     * Awaited once before the first migration, with the version each
     * collection about to migrate is going to; not called when none is. Where
     * the other tabs are asked to let go of the save (`save-handover.ts`).
     * Must not reject.
     */
    beforeMigrations?: (versions: Record<string, number>) => Promise<unknown>;
    /**
     * Bounds each collection's migration, and the folds as a whole.
     * Defaults to `SAVE_MIGRATION_TIMEOUT_MS`.
     */
    migrationTimeoutMs?: number;
    /**
     * The save's files on disk while the migrations run
     * (`save-migration-disk.ts`): told when they start and when they are
     * over, whichever way. `failed` rejects as soon as the disk makes the
     * migration of `collection` impossible. `refusal` is asked when one ran
     * out of time: the failure the disk explains it with, or null when it
     * refused nothing and another tab is the likeliest cause.
     */
    disk?: {
        start(): void;
        stop(): void;
        failed(collection: string): Promise<never>;
        refusal(collection: string): SaveDatabaseOpenError | null;
    };
    /**
     * Retired collections to fold into live ones (doc 74 §5), one at a time
     * in this order, after every collection is open and migrated. Each
     * `into` must be one of `collections`; no `from` may be.
     */
    folds?: readonly SaveFold[];
    /** Told once about each retired row the fold filed as an orphan (doc 74 §5.4). */
    onFoldOrphan?: (orphan: FoldOrphan) => void;
    /**
     * Awaited last, still inside the lock, before the database is handed
     * over: whether it can be read (`DatabaseService.checkReadable`). A throw
     * fails the open, which closes the database.
     */
    checkReadable?: () => Promise<void>;
    /** TEST-ONLY seam: awaited at each step of each fold; a throw is a crash there. */
    onFoldStep?: (step: FoldStep, from: string) => void | Promise<void>;
    /** TEST-ONLY: rows per read and write in a fold (`FOLD_BATCH_SIZE`). */
    foldBatchSize?: number;
    /** TEST-ONLY: how long closing a database that failed to open may take (`closeSaveDatabase`). */
    closeTimeoutMs?: number;
}

/** The lock every tab of this build queues on to open `name`. */
export function openLockName(name: string): string {
    return `${name}:open`;
}

/**
 * Open (creating, resetting, migrating, folding) the save database. Resolves
 * with a database whose every collection is at this build's version and
 * whose every retired collection in `folds` has been folded; rejects with a
 * `SaveDatabaseOpenError` after closing whatever it opened (`closeOrRelease`),
 * so the name is free for a retry or a `removeRxDatabase`.
 */
export async function openSaveDatabase(options: OpenSaveDatabaseOptions): Promise<RxDatabase> {
    const lock = options.lock ?? webLock;
    return lock(openLockName(options.name), async () => {
        let database: RxDatabase | null = null;
        let current: string | null = null;
        try {
            database = await createRxDatabase({
                name: options.name,
                storage: options.storage,
                multiInstance: options.multiInstance,
                /**
                 * The roster query counts a FILTERED set to page it (doc 28
                 * §7): "how many Pokémon match" is what the page count and the
                 * cap meter are made of. RxDB otherwise throws QU14 on any
                 * `.count()` whose selector no index satisfies, and none of
                 * these collections carries an index beyond its primary key.
                 *
                 * A "slow" count here is a scan of at most `BALANCE.rosterCap`
                 * (1000) local documents — the guard exists for server-scale
                 * collections, and indexing `registered`/`level`/`species`
                 * would cost a schema migration to buy back microseconds.
                 */
                allowSlowCount: true,
            });
            for (const reset of await resetFailedMigrations(database, options.collections)) {
                options.onMigrationReset?.(reset);
            }
            const manual = Object.fromEntries(
                Object.entries(options.collections).map(([name, creator]) => [
                    name,
                    { ...creator, autoMigrate: false },
                ]),
            );
            await database.addCollections(manual);
            for (const collection of Object.values(database.collections)) forgetFailedReads(collection);
            const migrating: string[] = [];
            for (const name of Object.keys(options.collections)) {
                current = name;
                if (await database.collections[name].migrationNeeded()) migrating.push(name);
            }
            current = null;
            if (migrating.length > 0) {
                await options.beforeMigrations?.(
                    Object.fromEntries(migrating.map(name => [name, options.collections[name].schema.version])),
                );
            }
            if (migrating.length > 0) options.disk?.start();
            try {
                for (const name of migrating) {
                    current = name;
                    const migration = database.collections[name].migratePromise(10);
                    await bounded(
                        options.disk ? Promise.race([migration, options.disk.failed(name)]) : migration,
                        options.migrationTimeoutMs ?? SAVE_MIGRATION_TIMEOUT_MS,
                        () =>
                            options.disk?.refusal(name) ??
                            new SaveDatabaseOpenError(
                                MIGRATION_TIMEOUT_CODE,
                                name,
                                'the migration did not finish; another tab may be holding it',
                            ),
                    );
                }
            } finally {
                options.disk?.stop();
            }
            current = null;
            if (options.folds?.length) await runFolds(database, options.folds, options);
            await options.checkReadable?.();
            return database;
        } catch (error) {
            const storageFailed = database ? await closeOrRelease(database, options.closeTimeoutMs) : false;
            throw toSaveDatabaseOpenError(error, current, storageFailed);
        }
    });
}

/**
 * Every fold, bounded as a whole by the migration timeout. Any throw, a
 * timeout included, is `FOLD_FAILED` naming the retired collection it was on;
 * a successful fold reports nothing (doc 74 §5.2: one event per returning
 * player would spend the tracker's quota).
 *
 * A fold that timed out is told to stop, so if it was only slow rather than
 * stuck it removes nothing after the database has been closed under it.
 */
async function runFolds(
    database: RxDatabase,
    folds: readonly SaveFold[],
    options: OpenSaveDatabaseOptions,
): Promise<void> {
    let folding: string | null = folds[0]?.from ?? null;
    let stopped = false;
    const ms = options.migrationTimeoutMs ?? SAVE_MIGRATION_TIMEOUT_MS;
    try {
        await bounded(
            foldRetiredCollections(database, folds, {
                onOrphan: options.onFoldOrphan,
                onStep: options.onFoldStep,
                batchSize: options.foldBatchSize,
                onFolding: from => {
                    folding = from;
                },
                aborted: () => stopped,
            }),
            ms,
            () => new Error(`the fold did not finish within ${ms}ms`),
        );
    } catch (error) {
        stopped = true;
        throw new SaveDatabaseOpenError(
            FOLD_FAILED_CODE,
            folding,
            error instanceof Error ? error.message : String(error),
            error,
        );
    }
}

/**
 * Close a database that failed to open — or, when its storage never came up,
 * release its name without closing it. Resolves true in that second case.
 *
 * RxDB's `close()` does its teardown in a detached async block and resolves
 * its promise only at the end of it. When the storage itself failed (no
 * IndexedDB: a private window, a blocked or corrupt profile), closing the
 * internal store rejects inside that block, so the rejection is unhandled and
 * the promise `close()` returned NEVER settles. Awaiting it would hang the
 * failure path, and a failure that is never reported is the dead Play button
 * this module exists to remove. Such a database holds nothing open to close.
 *
 * It does still hold its NAME: RxDB frees that only at the end of the same
 * `close()`, through the `onClosed` callback it handed the database. Skipping
 * the close therefore left `pmd_online_db` registered for the life of the
 * page, and the recovery dialog's restore, which opens the database again,
 * died on DB8 ("name already used") instead of reporting the storage error
 * (2026-10-12). So the callback is called here, by hand.
 *
 * `storageToken` always settles (RxDB catches into `startupErrors`), and its
 * write is the first thing any storage is asked to do, so a non-empty
 * `startupErrors` means exactly "this storage never worked".
 */
async function closeOrRelease(database: RxDatabase, closeTimeoutMs?: number): Promise<boolean> {
    await database.storageToken;
    if (database.startupErrors.length > 0) {
        (database as unknown as { onClosed?: () => void }).onClosed?.();
        return true;
    }
    await closeSaveDatabase(database, closeTimeoutMs);
    return false;
}

/**
 * Close a database the game will not play on, waiting at most `ms`.
 * Resolves true when the close finished, false when it was given up.
 *
 * Once the browser has deleted the storage under it (`save-database-deleted.ts`)
 * a close may never settle: `close()` waits for RxDB's idle queue, whose
 * writes may never answer, and any rejection in its detached teardown is
 * unhandled and leaves its promise pending (see `closeOrRelease`). The open
 * awaited it twice, and with the site's data cleared mid-open under a loaded
 * runner the failed-open dialog never came (deploy run 48169425582). So it
 * is bounded, and a close given up releases the database's name by hand, as
 * `closeOrRelease` does, so a restore can open the name again. Its teardown
 * goes on behind and calls the same callback if it ends.
 *
 * A close given up also frees its collections' places under rxdb 17's cap of
 * 13 open collections (`OPEN_COLLECTIONS`, doc 74 §1). The database's close
 * runs its `onClose` handlers before it closes a single collection, and a
 * migration still running registers its cancel there, which waits for the
 * running batch. So a migration stuck mid-batch holds the close, and with it
 * all ten places: the restore's open would need ten more and fail with COL23.
 * rxdb 16 did not wait there and had room for 16.
 */
export async function closeSaveDatabase(
    database: Pick<RxDatabase, 'close'>,
    ms: number = BALANCE.saveDeletedMidOpen.closeTimeoutMs,
): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const givenUp = new Promise<false>(resolve => {
        timer = setTimeout(() => resolve(false), ms);
    });
    const closed = database.close().then(
        () => true as const,
        () => true as const,
    );
    try {
        const done = await Promise.race([closed, givenUp]);
        if (!done) {
            for (const collection of OPEN_COLLECTIONS) {
                if ((collection as { database?: unknown }).database === database) OPEN_COLLECTIONS.delete(collection);
            }
            (database as unknown as { onClosed?: () => void }).onClosed?.();
        }
        return done;
    } finally {
        clearTimeout(timer);
    }
}
