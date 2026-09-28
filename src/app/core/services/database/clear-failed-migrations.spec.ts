import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { addRxPlugin, createRxDatabase, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { clearFailedMigrations } from './clear-failed-migrations';

/**
 * The incident's exact history (2026-09-28): a save at v5, a build that
 * declared v6 without strategy 6 (DM4, status ERROR stored), then the fixed
 * build. Without clearing, the fixed build fails on the stored ERROR forever.
 */
describe('clearFailedMigrations', () => {
    beforeAll(() => addRxPlugin(RxDBMigrationSchemaPlugin));

    const storage = getRxStorageMemory();
    const name = `clear-failed-${Math.random().toString(36).slice(2)}`;
    const schema = (version: number) => ({
        version,
        primaryKey: 'id',
        type: 'object' as const,
        properties: { id: { type: 'string' as const, maxLength: 32 }, n: { type: 'number' as const } },
        required: ['id'],
    });
    const identity = (count: number) =>
        Object.fromEntries(Array.from({ length: count }, (_, i) => [i + 1, (d: unknown) => d]));
    const open: RxDatabase[] = [];

    async function boot(version: number, strategies: number, heal: boolean) {
        const db = await createRxDatabase({ name, storage, multiInstance: false });
        open.push(db);
        const collections = { records: { schema: schema(version), migrationStrategies: identity(strategies) } };
        const cleared = heal ? await clearFailedMigrations(db, collections) : [];
        await db.addCollections(collections);
        return { db, cleared };
    }

    afterEach(async () => {
        await Promise.all(open.splice(0).map(db => db.close()));
    });

    it('lets the fixed build migrate a save whose earlier migration failed', async () => {
        const { db: seeded } = await boot(5, 5, false);
        await seeded['records'].insert({ id: 'main', n: 7 });
        await seeded.close();
        open.length = 0;

        await expect(boot(6, 5, false)).rejects.toMatchObject({ code: 'DM4' });
        await Promise.all(open.splice(0).map(db => db.close()));

        // Without clearing, the fixed build replays the stored ERROR and fails
        // too. Measured against Dexie on fake-indexeddb (the browser's
        // storage); the memory storage used here lets the background attempt
        // finish instead, so that step is not asserted.
        const { db, cleared } = await boot(6, 6, true);
        expect(cleared).toEqual(['records']);
        const doc = await db['records'].findOne('main').exec();
        expect(doc?.toJSON()).toMatchObject({ id: 'main', n: 7 });
    });

    it('clears nothing on a healthy save', async () => {
        const { db, cleared } = await boot(1, 1, true);
        expect(cleared).toEqual([]);
        expect(await db['records'].count().exec()).toBe(0);
    });
});
