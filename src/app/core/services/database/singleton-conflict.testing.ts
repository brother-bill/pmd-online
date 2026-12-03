import { signal } from '@angular/core';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { vi } from 'vitest';
import { DatabaseService, saveCollections } from './database.service';
import { validatedSaveStorage } from './save-validation';

/**
 * The harness for a singleton find-or-insert whose `findOne('main')` misses
 * while storage holds a live `main` (PMD-ONLINE-4A, PMD-ONLINE-4J;
 * `storedDocOnConflict`). Real RxDB on memory storage with the save's own
 * collections, so a CONFLICT is RxDB's own, `documentInDb` and all, and a
 * `DatabaseService` over it with nothing else wired: enough for
 * `collections()` and the methods that only read and write through it.
 */
addRxPlugin(RxDBMigrationSchemaPlugin);
const storage = validatedSaveStorage(getRxStorageMemory());
const logger = { info: () => {} };
let opened: RxDatabase | undefined;

export async function openSingletonDb(): Promise<{ db: DatabaseService; collections: Awaited<ReturnType<DatabaseService['collections']>> }> {
    opened = await createRxDatabase({ name: `singleton_conflict_${randomToken(10)}`, storage, multiInstance: false });
    await opened.addCollections(saveCollections(logger));
    const db = Object.assign(Object.create(DatabaseService.prototype), {
        database: opened, ready: Promise.resolve(), saveEpoch: signal(0), saveOperations: Promise.resolve(),
    }) as DatabaseService;
    return { db, collections: await db.collections() };
}

/** For `afterEach`: drop the spies and remove the database `openSingletonDb` opened. */
export async function closeSingletonDb(): Promise<void> {
    vi.restoreAllMocks();
    if (opened && !opened.closed) await opened.remove();
    opened = undefined;
}

interface FindsOne {
    findOne(id: string): unknown;
}

/**
 * `findOne(id)` misses for as long as `missing()` says so, whatever storage
 * holds: another tab's insert not seen yet, or a stale collection cache.
 * `afterMiss` runs inside each missed `exec()`, before it answers null,
 * which is where another tab's insert lands.
 */
export function staleFind(collection: FindsOne, missing: () => boolean, afterMiss: () => Promise<unknown> = async () => {}) {
    const real = collection.findOne.bind(collection);
    return vi.spyOn(collection, 'findOne').mockImplementation((id: string) => {
        if (!missing()) return real(id);
        return { exec: async () => { await afterMiss(); return null; } };
    });
}
