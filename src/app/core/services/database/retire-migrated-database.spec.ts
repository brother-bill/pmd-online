import { describe, expect, it } from 'vitest';
import { addRxPlugin, createRxDatabase, removeRxDatabase, type RxCollectionCreator, type RxStorage, type RxStorageInstanceCreationParams } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { saveCollections } from './database.service';
import { openSaveDatabase } from './open-save-database';
import { deleteRetiredDatabase, dexieDatabaseName, retireMigratedStorage } from './retire-migrated-database';
import { saveCollectionOf } from './save-database-closed';
import { noLock, saveTestStorage, uniqueDbName } from './save-database.testing';
import { withTestSchemaBump } from './test-schema-bump';

addRxPlugin(RxDBMigrationSchemaPlugin);

/**
 * The migrating build's half of ticket #5276: the old version's storage
 * deletes its IndexedDB database when the migration removes it, so the old
 * build's tab gets its `versionchange`. These run the real migration over
 * the memory storage with `retire` recording the names; the delete itself,
 * against a real IndexedDB and a real old tab, is
 * `e2e/tests/save-schema-bump-two-tabs.spec.ts` (jsdom has none).
 */

const logger = { info: () => undefined };
const PROFILE = 'pmdProfile';
const SAVE = { id: 'main', teamName: 'Team Retire', money: 120, rankPoints: 0, storyFlags: {}, updatedAt: '2026-12-01T00:00:00.000Z' };

function creators(): Record<string, RxCollectionCreator> {
    return saveCollections(logger) as unknown as Record<string, RxCollectionCreator>;
}

function versionsOf(collections: Record<string, RxCollectionCreator>): Record<string, number> {
    return Object.fromEntries(Object.entries(collections).map(([name, creator]) => [name, creator.schema.version]));
}

/** Today's save, the one profile document written, as today's build leaves it. */
async function todaysSave(name: string) {
    const db = await createRxDatabase({ name, storage: saveTestStorage(), multiInstance: false });
    await db.addCollections({ [PROFILE]: { ...creators()[PROFILE], autoMigrate: false } });
    await db.collections[PROFILE].insert(SAVE);
    await db.close();
}

/** Open `name` with `collections` over a retiring storage; what it retired, and the database or the error. */
async function openRetiring(name: string, collections: Record<string, RxCollectionCreator>) {
    const retired: string[] = [];
    const storage = retireMigratedStorage(saveTestStorage(), versionsOf(collections), async dexieName => {
        retired.push(dexieName);
    });
    const opened = await openSaveDatabase({ name, storage, collections, lock: noLock, multiInstance: false }).then(
        db => ({ db, error: null }),
        (error: unknown) => ({ db: null, error }),
    );
    return { retired, storage, ...opened };
}

describe('the version a migration empties is deleted', () => {
    it('names the old version of the migrated collection, and the documents are in the new one', async () => {
        const name = uniqueDbName('retire');
        await todaysSave(name);
        const today = creators()[PROFILE].schema.version;
        const { retired, db } = await openRetiring(name, withTestSchemaBump(creators(), PROFILE));
        expect(retired).toEqual([dexieDatabaseName(name, today, PROFILE)]);
        expect(db!.collections[PROFILE].schema.version).toBe(today + 1);
        expect((await db!.collections[PROFILE].findOne('main').exec())?.get('money')).toBe(SAVE.money);
        await db!.close();
    });

    it('deletes nothing when nothing migrates, nor when the current save is removed', async () => {
        const name = uniqueDbName('retire-none');
        await todaysSave(name);
        const { retired, storage, db } = await openRetiring(name, creators());
        await db!.close();
        // What `recreate` does: every current collection's storage is removed.
        await removeRxDatabase(name, storage);
        expect(retired).toEqual([]);
    });

    it('keeps the old database when the migration failed', async () => {
        const name = uniqueDbName('retire-failed');
        await todaysSave(name);
        const bumped = withTestSchemaBump(creators(), PROFILE);
        const version = bumped[PROFILE].schema.version;
        bumped[PROFILE] = {
            ...bumped[PROFILE],
            migrationStrategies: {
                ...bumped[PROFILE].migrationStrategies,
                [version]: () => {
                    throw new Error('this strategy fails');
                },
            },
        };
        const { retired, error } = await openRetiring(name, bumped);
        expect(error).toMatchObject({ collection: PROFILE });
        expect(retired).toEqual([]);
    });
});

describe('a delete another tab holds up', () => {
    /** A storage whose `remove()` ends as `remove` does, in place of the real one. */
    function removing(remove: () => Promise<void>) {
        const outlived: string[] = [];
        const removed: string[] = [];
        const retired: string[] = [];
        const storage = retireMigratedStorage(
            { ...saveTestStorage(), createStorageInstance: async () => ({ remove }) } as unknown as RxStorage<unknown, unknown>,
            { [PROFILE]: 99 },
            async name => retired.push(name),
            name => removed.push(name),
            name => outlived.push(name),
            40,
        );
        const instance = (collectionName: string) =>
            storage.createStorageInstance({ databaseName: 'held', collectionName, schema: creators()[PROFILE].schema } as unknown as RxStorageInstanceCreationParams<unknown, unknown>);
        return { outlived, removed, retired, instance };
    }

    it('is waited for once and then left queued, for the old version and the bookkeeping alike', async () => {
        const { outlived, removed, retired, instance } = removing(() => new Promise(() => undefined));
        await (await instance(PROFILE)).remove();
        await (await instance(`rx-migration-state-meta-${PROFILE}-7`)).remove();
        expect(outlived).toHaveLength(2);
        expect(removed).toEqual(outlived);
        expect(retired).toEqual([]);
    });

    it('still fails when the delete itself fails', async () => {
        const { outlived, instance } = removing(() => Promise.reject(new Error('disk')));
        await expect((await instance(PROFILE)).remove()).rejects.toThrow('disk');
        expect(outlived).toEqual([]);
    });
});

describe('every removed database is named', () => {
    it('the version a migration leaves and the migration\'s own bookkeeping', async () => {
        const name = uniqueDbName('removed');
        await todaysSave(name);
        const today = creators()[PROFILE].schema.version;
        const collections = withTestSchemaBump(creators(), PROFILE);
        const removed: string[] = [];
        const storage = retireMigratedStorage(saveTestStorage(), versionsOf(collections), async () => undefined, dexieName => removed.push(dexieName));
        const db = await openSaveDatabase({ name, storage, collections, lock: noLock, multiInstance: false });
        expect(removed).toContain(dexieDatabaseName(name, today, PROFILE));
        expect(removed.some(dexieName => dexieName.includes('rx-migration-state-meta'))).toBe(true);
        expect(removed).not.toContain(dexieDatabaseName(name, today + 1, PROFILE));
        await db.close();
    });
});

describe('dexieDatabaseName', () => {
    it("is RxDB's Dexie storage's name, which the old tab's report reads back", () => {
        const name = dexieDatabaseName('pmd_online_db', 6, PROFILE);
        expect(name).toBe('rxdb-dexie-pmd_online_db--6--pmdProfile');
        expect(saveCollectionOf(name)).toBe(PROFILE);
    });
});

/** An `IDBFactory` whose delete answers with `event`, or never. */
function factoryAnswering(event: 'onsuccess' | 'onblocked' | 'onerror' | null) {
    const deleted: string[] = [];
    const factory = {
        deleteDatabase(name: string) {
            deleted.push(name);
            const request: Partial<Record<'onsuccess' | 'onblocked' | 'onerror', () => void>> = {};
            if (event) queueMicrotask(() => request[event]?.());
            return request as unknown as IDBOpenDBRequest;
        },
    };
    return { factory, deleted };
}

describe('deleteRetiredDatabase', () => {
    it('deletes the named database and says how it went, never rejecting', async () => {
        const ok = factoryAnswering('onsuccess');
        expect(await deleteRetiredDatabase(ok.factory, 'old')).toBe('deleted');
        expect(ok.deleted).toEqual(['old']);
        expect(await deleteRetiredDatabase(factoryAnswering('onblocked').factory, 'old')).toBe('blocked');
        expect(await deleteRetiredDatabase(factoryAnswering('onerror').factory, 'old')).toBe('failed');
        expect(await deleteRetiredDatabase(factoryAnswering(null).factory, 'old', 10)).toBe('timeout');
        const throwing = {
            deleteDatabase(): IDBOpenDBRequest {
                throw new DOMException('no', 'SecurityError');
            },
        };
        expect(await deleteRetiredDatabase(throwing, 'old')).toBe('failed');
    });
});

describe('withTestSchemaBump', () => {
    it('raises one collection a version, with an identity step, and leaves the rest', () => {
        const today = creators();
        const bumped = withTestSchemaBump(today, PROFILE);
        const version = today[PROFILE].schema.version + 1;
        expect(bumped[PROFILE].schema.version).toBe(version);
        const step = bumped[PROFILE].migrationStrategies?.[version] as ((doc: unknown) => unknown) | undefined;
        expect(step?.(SAVE)).toBe(SAVE);
        expect(bumped['pmdRoster']).toBe(today['pmdRoster']);
        expect(today[PROFILE].schema.version).toBe(version - 1);
    });

    it('changes nothing for anything but a collection name', () => {
        const today = creators();
        expect(withTestSchemaBump(today, undefined)).toBe(today);
        expect(withTestSchemaBump(today, 'noSuchCollection')).toBe(today);
        expect(withTestSchemaBump(today, 3)).toBe(today);
    });
});
