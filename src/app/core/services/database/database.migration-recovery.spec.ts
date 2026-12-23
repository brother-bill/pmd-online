import { describe, expect, it } from 'vitest';
import { firstValueFrom, filter, timeout } from 'rxjs';
import {
    INTERNAL_CONTEXT_MIGRATION_STATUS,
    OPEN_COLLECTIONS,
    addRxPlugin,
    createRxDatabase,
    getPrimaryKeyOfInternalDocument,
    observeSingle,
    type RxCollectionCreator,
    type RxDatabase,
    type RxJsonSchema,
    type RxStorage,
} from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { saveCollections } from './database.service';
import { SaveDatabaseOpenError, openSaveDatabase, type ResetMigration } from './open-save-database';
import { inProcessLock, noLock, saveTestStorage, uniqueDbName, unopenableStorage } from './save-database.testing';
import { SAVE_SCHEMA_FIXTURE } from './save-schema.fixture';

addRxPlugin(RxDBMigrationSchemaPlugin);

/**
 * The 2026-09-28 incident, after the fix: #444 added pmdTownRecords strategy
 * 6, deployed, and the owner's browser STILL failed at boot — DM4 on
 * pmdTownRecords, the inner error now "RxStorageInstanceDexie is closed
 * pmd_online_db-pmdTownRecords", thrown from `migratePromise` → `masterWrite`.
 *
 * Two explanations were on the table, and this file runs both:
 *
 * (a) Two tabs: one still on the old build, one on the new. It is NOT this.
 *     The new tab migrates cleanly; the migration removes the old version's
 *     storage out from under the OLD tab, which is the one that breaks.
 * (b) The status document the failed #436 migration left behind. It WAS
 *     this, on rxdb 16. RxDB keys a migration's status by target version
 *     (`pmdTownRecords-v-6`), and #444 targets the same v6, so its
 *     `migratePromise` read #436's ERROR straight away and threw DM4 before
 *     its own run had done anything. `createRxCollection` answered that throw
 *     by closing the collection's storage, while the run it had just started
 *     was still going. The run then wrote into the closed storage, failed with
 *     exactly the owner's message, and recorded a NEW ERROR for the next boot
 *     to replay. Every reload re-armed it; the strategy was never given a
 *     chance.
 *
 * The fix (`resetFailedMigrations` in `openSaveDatabase`) puts an ERROR back
 * to RUNNING before the collections open. rxdb 17 (doc 74 §8.5) does the same
 * inside its migration (`resetErrorStatus`), so on 17 test (b) shows the old
 * way recovering rather than the loop; the fix stays, and reports the reset.
 */

const logger = { info: () => undefined };
const TOWN = 'pmdTownRecords';
/**
 * The incident was v5 → v6. The spec runs on whatever pmdTownRecords' latest
 * step is (the fixture's previous schema → today's), so its next bump does not
 * break it: the mechanism is the same at any version.
 */
const townPrevious = SAVE_SCHEMA_FIXTURE[TOWN].previous!.schema as unknown as RxJsonSchema<Record<string, unknown>>;
const townCurrent = saveCollections(logger).pmdTownRecords.schema as RxJsonSchema<Record<string, unknown>>;
const CURRENT = townCurrent.version;
const identity = (d: unknown) => d;
function identityStrategies(upTo: number): Record<number, typeof identity> {
    return Object.fromEntries(Array.from({ length: upTo }, (_, i) => [i + 1, identity]));
}
/** What the previous build registered its collection with. */
const strategiesPrevious = identityStrategies(townPrevious.version);
const RETURNING_SAVE = { id: 'main', tickets: { dojo: 3 }, pendingRegistrations: [], updatedAt: '2026-09-26T00:00:00.000Z' };

function creators(): Record<string, RxCollectionCreator> {
    return saveCollections(logger) as unknown as Record<string, RxCollectionCreator>;
}

/** A player's save as the previous build left it: one town-records document. */
async function saveFromPreviousBuild(name: string, storage: RxStorage<unknown, unknown> = saveTestStorage()) {
    const db = await createRxDatabase({ name, storage, multiInstance: false });
    await db.addCollections({
        [TOWN]: { schema: structuredClone(townPrevious), migrationStrategies: strategiesPrevious, autoMigrate: false },
    });
    await db.collections[TOWN].insert(RETURNING_SAVE);
    return db;
}

/**
 * How `DatabaseService` opened the database before this change: plain
 * `addCollections`, RxDB's automatic migration, no lock, no reset.
 */
async function bootTheOldWay(name: string, strategies: Record<number, typeof identity>) {
    const db = await createRxDatabase({ name, storage: saveTestStorage(), multiInstance: false });
    const failure = await db
        .addCollections({ [TOWN]: { schema: structuredClone(townCurrent), migrationStrategies: strategies } })
        .then(() => null, (error: unknown) => error as { code?: string; parameters?: { error?: { message?: string } } });
    return { db, failure };
}

const STATUS_ID = getPrimaryKeyOfInternalDocument(`${TOWN}-v-${CURRENT}`, INTERNAL_CONTEXT_MIGRATION_STATUS);

interface StatusDoc {
    data: { status: string; error?: { message?: string } };
}

/** Wait for the status document to satisfy `until` (the background run is not awaited by anyone). */
function statusWhen(db: RxDatabase, until: (data: StatusDoc['data']) => boolean) {
    return firstValueFrom(
        observeSingle(db.internalStore, STATUS_ID).pipe(
            filter(doc => !!doc && until((doc as unknown as StatusDoc).data)),
            timeout(5_000),
        ),
    ) as unknown as Promise<StatusDoc>;
}



/**
 * #436's build, which had no strategy for its new version at all. In
 * production that fails INSIDE the migration, as RxDB calls the missing
 * `migrationStrategies[version]`, with the
 * TypeError below. Here it is a strategy that throws that TypeError, because
 * RxDB's dev-mode — registered in this worker or not, depending on which spec
 * ran first — rejects a MISSING strategy up front (COL12) and would never get
 * as far as the failure being reproduced.
 */
const missingStrategy = () => {
    throw new TypeError('collection.migrationStrategies[version] is not a function');
};
/** #436: every strategy but the newest. */
const strategies436 = { ...identityStrategies(CURRENT - 1), [CURRENT]: missingStrategy };
/** #444: the strategy added. */
const strategiesFixed = identityStrategies(CURRENT);

describe('save migration recovery: the "RxStorageInstanceDexie is closed" boot loop', () => {
    it('(b) was it, on rxdb 16; rxdb 17 recovers by itself: after #436 failed, #444 opened the old way migrates', async () => {
        const name = uniqueDbName('loop');
        await (await saveFromPreviousBuild(name)).close();

        // The #436 build: the new version, no strategy for it. DM4, as every
        // returning player saw.
        const first = await bootTheOldWay(name, strategies436);
        expect(first.failure?.code).toBe('DM4');
        // It leaves its ERROR in the status document for the next boot.
        expect((await statusWhen(first.db, s => s.status === 'ERROR')).data.error?.message).toContain('is not a function');
        await first.db.close();

        // The #444 build, opened the old way: on rxdb 16 its migratePromise
        // replayed #436's ERROR at once and re-armed it as "is closed" on every
        // reload. rxdb 17's migration puts a stored ERROR back to RUNNING
        // before its own run (`resetErrorStatus`), so the strategy runs, the
        // save migrates and the status ends DONE. `resetFailedMigrations`
        // stays in `openSaveDatabase` all the same: it is what reports the
        // reset (the next test), and it does not lean on RxDB's internals.
        const second = await bootTheOldWay(name, strategiesFixed);
        try {
            expect(second.failure).toBeNull();
            expect((await second.db.collections[TOWN].findOne('main').exec())?.toJSON()).toEqual(RETURNING_SAVE);
            const status = await statusWhen(second.db, s => s.status === 'DONE');
            expect(status.data.error).toBeUndefined();
        } finally {
            await second.db.close();
        }
    });

    it('a genuine failure is reported with its code and collection, closes the database, and the next boot retries from scratch', async () => {
        const name = uniqueDbName('genuine');
        await (await saveFromPreviousBuild(name)).close();

        const broken = creators();
        broken[TOWN] = { ...broken[TOWN], migrationStrategies: strategies436 };
        const failure = await openSaveDatabase({
            name,
            storage: saveTestStorage(),
            collections: broken,
            lock: noLock,
            multiInstance: false,
        }).then(
            () => null,
            (error: unknown) => error,
        );
        expect(failure).toBeInstanceOf(SaveDatabaseOpenError);
        expect(failure).toMatchObject({ code: 'DM4', collection: TOWN });

        // Closed on the way out: the same name opens again in this "tab"
        // (RxDB refuses a second live database of one name with DB8).
        const reset: ResetMigration[] = [];
        const retried = await openSaveDatabase({
            name,
            storage: saveTestStorage(),
            collections: creators(),
            lock: noLock,
            multiInstance: false,
            onMigrationReset: r => reset.push(r),
        });
        try {
            expect(reset).toHaveLength(1);
            expect((reset[0].error as { message?: string }).message).toContain('is not a function');
            expect((await retried.collections[TOWN].findOne('main').exec())?.toJSON()).toEqual(RETURNING_SAVE);
        } finally {
            await retried.close();
        }
    });

    it('a storage that never opens still ends in a reported failure, not a hang', async () => {
        // RxDB's close() of such a database never settles (see
        // closeUnlessStorageFailed); awaiting it here once meant the failure
        // was never reported — the dead Play button, by another route.
        const failure = await openSaveDatabase({
            name: uniqueDbName('unopenable'),
            storage: unopenableStorage(),
            collections: creators(),
            lock: noLock,
            multiInstance: false,
        }).then(
            () => null,
            (error: unknown) => error,
        );
        expect(failure).toBeInstanceOf(SaveDatabaseOpenError);
        expect((failure as SaveDatabaseOpenError).detail).toContain('IndexedDB API missing');
        expect((failure as SaveDatabaseOpenError).storageFailed).toBe(true);
    });

    it('a storage that never opens frees the name, so the recovery dialog\'s second open reports the storage and not DB8', async () => {
        // 2026-10-12: a player whose IndexedDB would not open pressed
        // "Restore from your cloud save" and got "error code DB8" — the
        // first open had skipped close(), which is the only thing that
        // un-registers the name.
        const name = uniqueDbName('unopenable-twice');
        const open = () =>
            openSaveDatabase({
                name,
                storage: unopenableStorage(),
                collections: creators(),
                lock: noLock,
                multiInstance: false,
            }).then(
                () => null,
                (error: unknown) => error as SaveDatabaseOpenError,
            );
        await open();
        const second = await open();
        expect(second?.code).toBe('MissingAPIError');
        expect(second?.storageFailed).toBe(true);
    });

    it('a migration that never finishes (a tab holding the leader election) ends in a reported failure', async () => {
        const name = uniqueDbName('stuck');
        await (await saveFromPreviousBuild(name)).close();
        const stuck = creators();
        stuck[TOWN] = {
            ...stuck[TOWN],
            // Stands in for the leader election a failed #444 tab never
            // gives up: this tab's migration simply never gets to run.
            migrationStrategies: { ...identityStrategies(CURRENT - 1), [CURRENT]: () => new Promise(() => undefined) },
        };
        const failure = await openSaveDatabase({
            name,
            storage: saveTestStorage(),
            collections: stuck,
            lock: noLock,
            multiInstance: false,
            migrationTimeoutMs: 50,
            // rxdb 17's close waits for the stuck run's batch, so it is given
            // up (`closeSaveDatabase`); the shipped bound is five seconds.
            closeTimeoutMs: 50,
        }).then(
            () => null,
            (error: unknown) => error,
        );
        expect(failure).toMatchObject({ code: 'MIGRATION_TIMEOUT', collection: TOWN });
        // …and the close given up left none of its collections counted
        // against rxdb 17's cap of 13, so the recovery dialog's next open
        // is not refused with COL23.
        expect([...OPEN_COLLECTIONS].filter(collection => collection.database.name === name)).toEqual([]);
    });

    it('(a) is not it: a tab still open on the old build does not break the new tab\'s migration — the new tab breaks IT', async () => {
        const name = uniqueDbName('two-tabs');
        // Tab 1, the v5 build, stays open with the player's save in it.
        const oldTab = await saveFromPreviousBuild(name, saveTestStorage('old-build'));

        // Tab 2, this build, opens the same database and migrates it.
        const newTab = await openSaveDatabase({
            name,
            storage: saveTestStorage('new-build'),
            collections: creators(),
            lock: noLock,
            multiInstance: false,
        });
        try {
            expect((await newTab.collections[TOWN].findOne('main').exec())?.toJSON()).toEqual(RETURNING_SAVE);
            // The migration removed the v5 storage the old tab is still using.
            await expect(
                oldTab.collections[TOWN].upsert({ ...RETURNING_SAVE, updatedAt: '2026-09-28T00:00:00.000Z' }),
            ).rejects.toThrow();
        } finally {
            await newTab.close();
            await oldTab.close().catch(() => undefined);
        }
    });

    it('two tabs of this build: one migrates while the other waits on the lock, then finds nothing to do', async () => {
        const name = uniqueDbName('same-build');
        await (await saveFromPreviousBuild(name)).close();

        let migrated = 0;
        // Town records only: two tabs of all ten collections would be 20
        // open at once in one process, past open-source RxDB 17's cap of 13
        // (COL23, doc 74 §1).
        const counting = (): Record<string, RxCollectionCreator> => {
            const town = creators()[TOWN];
            const strategies = town.migrationStrategies as Record<number, typeof identity>;
            return {
                [TOWN]: {
                    ...town,
                    migrationStrategies: {
                        ...strategies,
                        [CURRENT]: (doc: unknown) => {
                            migrated += 1;
                            return doc;
                        },
                    },
                },
            };
        };
        const lock = inProcessLock();
        const [tabA, tabB] = await Promise.all(
            ['tab-a', 'tab-b'].map(tab =>
                openSaveDatabase({
                    name,
                    storage: saveTestStorage(tab),
                    collections: counting(),
                    lock,
                    multiInstance: false,
                }),
            ),
        );
        try {
            expect(lock.held).toEqual([`${name}:open`, `${name}:open`]);
            expect(migrated).toBe(1);
            for (const tab of [tabA, tabB]) {
                expect((await tab.collections[TOWN].findOne('main').exec())?.toJSON()).toEqual(RETURNING_SAVE);
            }
        } finally {
            await Promise.all([tabA.close(), tabB.close()]);
        }
    });
});
