import {
    INTERNAL_CONTEXT_MIGRATION_STATUS,
    getPrimaryKeyOfInternalDocument,
    getSingleDocument,
    writeSingle,
    type RxDatabase,
} from 'rxdb';

/**
 * Deletes the stored status of a schema migration that ended in ERROR, so the
 * migration runs again instead of failing on its own history.
 *
 * RxDB writes a migration's outcome into the database's internal store, keyed
 * `<collection>-v-<version>`, and `migratePromise` settles on the FIRST status
 * it observes — which, on a save whose earlier attempt failed, is the stored
 * ERROR, replayed at once. Every later open then fails with that old error
 * (DM4), whatever code is running now, and tears the database down while the
 * real attempt is still writing ("RxStorageInstanceDexie is closed"). On
 * 2026-09-28 a build shipped pmdTownRecords v6 without its strategy; every
 * returning player who opened it was left permanently unable to boot, and the
 * fixed build could not recover them.
 *
 * Clearing is safe: a migration that did not reach DONE never deleted the old
 * collection's data, and RxDB's migration is a restartable replication from
 * that old storage. Call after createRxDatabase and before addCollections.
 *
 * @returns the collections whose failed status was cleared
 */
export async function clearFailedMigrations(
    database: Pick<RxDatabase, 'internalStore'>,
    collections: Record<string, { schema: { version: number } }>,
): Promise<string[]> {
    const cleared: string[] = [];
    for (const [name, { schema }] of Object.entries(collections)) {
        if (schema.version === 0) continue;
        const id = getPrimaryKeyOfInternalDocument(`${name}-v-${schema.version}`, INTERNAL_CONTEXT_MIGRATION_STATUS);
        const status = await getSingleDocument(database.internalStore, id);
        if (!status || (status.data as { status?: string } | undefined)?.status !== 'ERROR') continue;
        await writeSingle(
            database.internalStore,
            { previous: status, document: { ...status, _deleted: true } },
            'pmd-clear-failed-migration',
        );
        cleared.push(name);
    }
    return cleared;
}
