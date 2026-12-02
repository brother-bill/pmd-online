/**
 * Telling a tab still on the previous build that a newer one moved its save.
 *
 * Each collection is its own IndexedDB database, named after the schema
 * version it holds (`dexieDatabaseName`). A deploy that bumps a schema opens
 * a NEW database under the new version's name and migrates into it, and
 * RxDB ends the migration with the old storage's `remove()`, which in the
 * Dexie storage clears the old database's table and closes this tab's
 * connection, and never deletes the database. A tab still running the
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
 * Why inside `remove()` and not once the migration has finished: the next
 * thing the migration does is delete the old version's collection document
 * from RxDB's internal store, and RxDB in the old tab answers that by
 * closing its collection, which closes its connection to the old database
 * itself. A delete sent after that reaches nobody, so the old tab saw no
 * prompt; only one sent before it is sure to arrive (the e2e lost that race
 * once it was written the other way). Without any delete, that close is
 * all the old tab got (measured 2026-12-02 with the delete taken out): no
 * prompt, no report, and every later read or write of that collection a
 * `TypeError` on a collection RxDB no longer lists ("Cannot read properties
 * of undefined (reading 'findOne')"), while the tab played on.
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
 * Delete `name`, resolving once every other connection to it has been told
 * (`success`, or `blocked` when one did not let go: the delete then stays
 * queued and runs when it does). Never rejects.
 *
 * The open awaits this so the `versionchange` reaches a connection THIS tab
 * still holds to the old database while its save is not open yet, when
 * `DatabaseService` ignores it, rather than after, when it would close the
 * save this tab has just opened.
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
 * IndexedDB database once their own `remove()` has finished. The only such
 * instance this build ever makes is the old storage a migration reads from,
 * and the only `remove()` on it is the migration's own cleanup, so nothing
 * else is ever deleted: not the current versions (a recreate removes those
 * through the same storage), and not RxDB's internal store or its
 * migration bookkeeping, which no build tracks by name.
 *
 * `retire` gets the Dexie database's name and must not reject. It is
 * awaited, so the delete has reached every other connection before the
 * migration goes on, and does so inside the open, while this tab's own save
 * is not open yet.
 */
export function retireMigratedStorage<Internals, Options>(
    storage: RxStorage<Internals, Options>,
    currentVersions: Readonly<Record<string, number>>,
    retire: (dexieName: string) => Promise<unknown>,
): RxStorage<Internals, Options> {
    return Object.assign({}, storage, {
        async createStorageInstance<RxDocType>(params: RxStorageInstanceCreationParams<RxDocType, Options>) {
            const instance = await storage.createStorageInstance(params);
            const current = Object.hasOwn(currentVersions, params.collectionName) ? currentVersions[params.collectionName] : undefined;
            const version = params.schema.version;
            if (current === undefined || version >= current) return instance;
            const remove = instance.remove.bind(instance);
            instance.remove = async () => {
                await remove();
                await retire(dexieDatabaseName(params.databaseName, version, params.collectionName));
            };
            return instance;
        },
    });
}
