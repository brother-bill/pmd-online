/**
 * Telling a tab still on the previous build that a newer one moved its save.
 *
 * Each collection is its own IndexedDB database, named after the schema
 * version it holds (`dexieDatabaseName`). A deploy that bumps a schema opens
 * a NEW database under the new version's name and migrates into it, and
 * RxDB ends the migration with the old storage's `remove()`, which in rxdb
 * 16's Dexie storage cleared the old database's table and closed this tab's
 * connection, and never deleted the database. (rxdb 17's deletes it, and
 * waits for the other tabs: `retireMigratedStorage` bounds that.) A tab still running the
 * previous build holds its own connection to that old database and got no
 * `versionchange`, so no prompt and no save-closed report (ticket #5276,
 * after PMD-ONLINE-G).
 *
 * So the build that migrates deletes the old database in that same
 * `remove()`, right after the clear (`retireMigratedStorage`). A delete is a
 * `versionchange` on every other connection to it, which every build since
 * #2111 already answers (`watchSaveConnection`): the old tab marks its save
 * closed, refuses every write after it and puts up the Reload prompt, and
 * its report arrives as `via: versionchange`, `change: delete`. Nothing new
 * is needed in the old build, which is the point: it is the one already in
 * the player's tab. Deleting loses nothing: the documents are copied and
 * the table cleared by then.
 *
 * Why inside `remove()`: it is the one moment the documents are known
 * copied and the table cleared, before RxDB's own clean-up goes on. Nothing
 * closes the old tab's connection on the way (RxDB's Dexie storage keeps
 * its connection ref count under the wrong key, so neither the migration's
 * `remove()` here nor RxDB closing the old tab's collection ever closes a
 * Dexie connection), so the old tab is still listening when it arrives.
 * Without any delete, all the old tab got (measured 2026-12-02 with the
 * delete taken out) was RxDB closing that collection under it when the
 * migration deleted the old version's collection document: no prompt, no
 * report, and every later read or write of that collection a `TypeError`
 * on a collection RxDB no longer lists ("Cannot read properties of
 * undefined (reading 'findOne')"), while the tab played on.
 *
 * The same ref count is why the delete also reaches THIS tab's own
 * connection to the old database, which `remove()` left open: Dexie closes
 * it, as it does the old tab's, and `DatabaseService` must not take that
 * `versionchange` for the save closing or being deleted under the open
 * (`retiringDatabases`). Read as a deletion mid-open, it failed the open,
 * and `ready` never came (found 2026-12-02 with #2117's mid-open deletion
 * handling merged beside this).
 *
 * What the old tab loses at that moment: whatever it wrote into the
 * migrated collection after the migration's last sync, up to its
 * `versionchange`. RxDB's migration is a replication that keeps taking the
 * other tab's writes until it is in sync, so that is milliseconds of
 * writes, where before it was every later change to that collection, each
 * failing on its own while the tab looked fine.
 * Collections the deploy did not bump stay one database for both builds and
 * lose nothing. As with any reload, what the tab held only in memory goes
 * with its Reload. `e2e/tests/save-schema-bump-two-tabs.spec.ts` holds it in
 * a browser.
 */

import type { RxStorage, RxStorageInstanceCreationParams } from 'rxdb';

/** The IndexedDB database RxDB's Dexie storage keeps one version of one collection in (`getDexieDbWithTables`). */
export function dexieDatabaseName(database: string, version: number, collection: string): string {
    return `rxdb-dexie-${database}--${version}--${collection}`;
}

/** How a retired database's delete went. */
export type RetireOutcome = 'deleted' | 'blocked' | 'failed' | 'timeout';

/**
 * Past this the open stops waiting for the answer and carries on. The
 * browser answers a delete in milliseconds: `blocked` once the other
 * connections have been sent their `versionchange`, `success` once none is
 * left.
 */
export const RETIRE_DATABASE_TIMEOUT_MS = 5_000;

/**
 * How long a migration waits for the other tabs to close the version it
 * moved out of. A tab that is running does it in milliseconds; one that has
 * not by now is suspended or very busy, and is told all the same when it
 * runs. Short, because a page closed inside this wait leaves its delete
 * queued with the migration unfinished, and Chromium then keeps the next
 * page from opening the old version until the suspended tab is back.
 */
export const REMOVE_WAIT_MS = 1_000;

/** The same wait once one database has already waited it out: the tab that held that one holds the rest. */
export const RETIRE_AGAIN_TIMEOUT_MS = 250;

/** The storage a migration keeps its own progress in (rxdb's `migrateStorage`), removed when it ends. */
const MIGRATION_BOOKKEEPING = 'rx-migration-state-meta-';

/**
 * True once `work` has finished, false when `ms` passed first; `work` then
 * goes on behind. Rejects as `work` does, unless the time was already up.
 */
function finishedWithin(work: Promise<unknown>, ms: number): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<boolean>(resolve => {
        timer = setTimeout(() => resolve(false), ms);
    });
    return Promise.race([work.then(() => true), late]).finally(() => clearTimeout(timer));
}

/**
 * Delete `name`, resolving once every other connection to it has been told
 * (`success`, or `blocked` when one did not let go: the delete then stays
 * queued and runs when it does). Never rejects.
 *
 * Bounded: every answer settles it, and the timer settles it if none
 * comes, so a migration that retires a database waits at most
 * `timeoutMs` for it. The `versionchange` it sends reaches this tab's own
 * connection to `name` too; the caller must expect it (`DatabaseService`'s
 * `retiringDatabases`).
 */
export function deleteRetiredDatabase(
    factory: Pick<IDBFactory, 'deleteDatabase'>,
    name: string,
    timeoutMs = RETIRE_DATABASE_TIMEOUT_MS,
): Promise<RetireOutcome> {
    return new Promise<RetireOutcome>(resolve => {
        const timer = setTimeout(() => resolve('timeout'), timeoutMs);
        const settle = (outcome: RetireOutcome) => {
            clearTimeout(timer);
            resolve(outcome);
        };
        try {
            const request = factory.deleteDatabase(name);
            request.onsuccess = () => settle('deleted');
            request.onblocked = () => settle('blocked');
            request.onerror = () => settle('failed');
        } catch {
            settle('failed');
        }
    });
}

/**
 * `storage`, whose instances of a collection at a version LOWER than this
 * build's (`currentVersions`: collection name → schema version) delete their
 * IndexedDB database once their own `remove()` has finished, and whose
 * `remove()` waits at most `timeoutMs` for the other tabs (`outlived`). The only such
 * instance this build ever makes is the old storage a migration reads from,
 * and the only `remove()` on it is the migration's own cleanup, so nothing
 * else is ever deleted: not the current versions (a recreate removes those
 * through the same storage), and not RxDB's internal store or its
 * migration bookkeeping, which no build tracks by name.
 *
 * `retire` gets the Dexie database's name and must not reject. It is
 * awaited, so the delete has reached every other connection before the
 * migration goes on.
 *
 * `removed` hears of every database a `remove()` took away, of whatever
 * version: since rxdb 17 that is the IndexedDB database itself, for a
 * migration's bookkeeping (`rx-migration-state-meta-*`) and a folded
 * collection too.
 *
 * `outlived` hears of each one another tab still held when the wait ended.
 * Its delete stays queued, and `removed` has been told of it too.
 *
 * **Why the wait is bounded (MIGRATION_TIMEOUT, reproduced 2026-12-31).**
 * rxdb 17's `remove()` is a Dexie `delete()`, which answers only once every
 * other connection to the database has closed. A tab that is running closes
 * its own on the `versionchange`, in milliseconds. A tab whose process is
 * suspended (iOS, in the background) runs nothing, so the delete, and the
 * migration awaiting it, waited for as long as that tab existed: the open
 * gave up after 45 seconds, and so did every reload. The rows were in the
 * new version's database all along.
 *
 * Going on is safe because `remove()` is only ever called once the
 * documents have landed (RxDB's migration and the fold both remove last),
 * and nothing opens the old name again: the migration goes on to delete the
 * old version's collection document. When the suspended tab runs again it
 * hears the `versionchange` that was waiting for it, closes its save for
 * good like any old tab, and the delete goes through.
 */
export function retireMigratedStorage<Internals, Options>(
    storage: RxStorage<Internals, Options>,
    currentVersions: Readonly<Record<string, number>>,
    retire: (dexieName: string) => Promise<unknown>,
    removed: (dexieName: string) => void = () => undefined,
    outlived: (dexieName: string) => void = () => undefined,
    timeoutMs = REMOVE_WAIT_MS,
): RxStorage<Internals, Options> {
    // One tab is held up once, not once for every collection a deploy bumped.
    let waitMs = timeoutMs;
    return Object.assign({}, storage, {
        async createStorageInstance<RxDocType>(params: RxStorageInstanceCreationParams<RxDocType, Options>) {
            const instance = await storage.createStorageInstance(params);
            const current = Object.hasOwn(currentVersions, params.collectionName) ? currentVersions[params.collectionName] : undefined;
            const version = params.schema.version;
            const name = dexieDatabaseName(params.databaseName, version, params.collectionName);
            const remove = instance.remove.bind(instance);
            const retired = current !== undefined && version < current;
            instance.remove = async () => {
                if (!retired && !params.collectionName.startsWith(MIGRATION_BOOKKEEPING)) {
                    await remove();
                    removed(name);
                    return;
                }
                const finished = await finishedWithin(remove(), waitMs);
                removed(name);
                if (!finished) {
                    waitMs = Math.min(waitMs, RETIRE_AGAIN_TIMEOUT_MS);
                    outlived(name);
                    return;
                }
                if (retired) await retire(name);
            };
            return instance;
        },
    });
}
