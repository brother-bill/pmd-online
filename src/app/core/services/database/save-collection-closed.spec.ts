import { describe, expect, it, vi } from 'vitest';
import { addRxPlugin, createRxDatabase, type RxCollectionCreator, type RxJsonSchema } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { DatabaseService, SaveNotOpenError, saveCollections } from './database.service';
import { openSaveDatabase } from './open-save-database';
import { isCollectionClosedError, isDatabaseClosedError, watchSaveCollections } from './save-database-closed';
import { noLock, saveTestStorage, uniqueDbName } from './save-database.testing';
import { SAVE_SCHEMA_FIXTURE } from './save-schema.fixture';

addRxPlugin(RxDBMigrationSchemaPlugin);

/**
 * PMD-ONLINE-1J (launch day 2026-12-02): `RxError (COL21)` from
 * `collection.findOne` in `SaveService.getTownRecords`, five times in three
 * minutes from one tab. COL21 is rxdb's `ensureRxCollectionIsNotClosed`:
 * "The RxCollection is closed or removed already, either from this
 * JavaScript realm or from another, like a browser tab".
 *
 * The way a player's tab gets there: a second tab on a newer build migrates
 * the collection to its next schema version, and the migration deletes the
 * old version's meta document. Every tab shares the internal store
 * (`multiInstance`), so the first tab's collection hears the delete, closes
 * itself and runs `onRemove`. From then on every read throws COL21.
 */
const logger = { info: () => undefined };
const TOWN = 'pmdTownRecords';
const townPrevious = SAVE_SCHEMA_FIXTURE[TOWN].previous!.schema as unknown as RxJsonSchema<Record<string, unknown>>;
const identity = (d: unknown) => d;
const RETURNING_SAVE = { id: 'main', tickets: { dojo: 3 }, pendingRegistrations: [], updatedAt: '2026-12-02T00:00:00.000Z' };

describe('a save collection closed under the tab (COL21)', () => {
    it('knows COL21 by its code and by the production message, and nothing else', () => {
        expect(isCollectionClosedError({ name: 'RxError', code: 'COL21', message: 'RxError (COL21):' })).toBe(true);
        expect(isCollectionClosedError(new Error('RxError (COL21): The RxCollection is closed or removed already'))).toBe(true);
        expect(isCollectionClosedError({ code: 'COL20' })).toBe(false);
        expect(isCollectionClosedError('RxError (COL21)')).toBe(false);
        // It is one of the closed-save errors the crash reporter turns into the reload prompt.
        expect(isDatabaseClosedError({ name: 'RxError', code: 'COL21' })).toBe(true);
    });

    it('another tab migrating the collection closes it here: the watch hears it, and the next read throws COL21', async () => {
        const name = uniqueDbName('col21');
        // The player's tab, on the previous build, with RxDB's default multiInstance.
        const oldTab = await createRxDatabase({ name, storage: saveTestStorage('old-build') });
        await oldTab.addCollections({
            [TOWN]: {
                schema: structuredClone(townPrevious),
                migrationStrategies: Object.fromEntries(Array.from({ length: townPrevious.version }, (_, i) => [i + 1, identity])),
                autoMigrate: false,
            },
        });
        // Held as `DatabaseService.collections()` hands it out: the collections as opened.
        const town = oldTab.collections[TOWN];
        await town.insert(RETURNING_SAVE);
        const closed = vi.fn();
        watchSaveCollections(oldTab.collections, closed);

        // A second tab on this build opens the same save and migrates it.
        const newTab = await openSaveDatabase({
            name,
            storage: saveTestStorage('new-build'),
            collections: saveCollections(logger) as unknown as Record<string, RxCollectionCreator>,
            lock: noLock,
        });
        try {
            await vi.waitFor(() => expect(closed).toHaveBeenCalledWith('collection', { collection: TOWN }));
            const error = await Promise.resolve()
                .then(() => town.findOne('main').exec())
                .then(() => null, (e: unknown) => e);
            expect(error).toMatchObject({ code: 'COL21' });
            expect(isDatabaseClosedError(error)).toBe(true);
            // Once RxDB has finished closing it, the database forgets the
            // collection: a lookup by name would be a TypeError on undefined,
            // which is why the service keeps the collections as opened.
            await vi.waitFor(() => expect(oldTab.collections[TOWN]).toBeUndefined());
        } finally {
            await newTab.close();
            await oldTab.close().catch(() => undefined);
        }
    });

    it('a close this tab makes itself is not reported', async () => {
        const db = await createRxDatabase({ name: uniqueDbName('own-close'), storage: saveTestStorage(), multiInstance: false });
        await db.addCollections({ [TOWN]: { schema: structuredClone(townPrevious), migrationStrategies: Object.fromEntries(Array.from({ length: townPrevious.version }, (_, i) => [i + 1, identity])), autoMigrate: false } });
        const closed = vi.fn();
        watchSaveCollections(db.collections, closed);
        await db.close();
        expect(closed).not.toHaveBeenCalled();
    });

    it('collections() with no database open (a recreate between its close and its reopen) is a named error, not a TypeError', async () => {
        // jsdom cannot open the real Dexie storage, so the method runs on the
        // two fields it reads.
        const collections = DatabaseService.prototype.collections;
        const closedGap = { ready: Promise.resolve(), openCollections: null, database: null } as unknown as DatabaseService;
        await expect(collections.call(closedGap)).rejects.toBeInstanceOf(SaveNotOpenError);
        // Not a closed-save error: the restore that follows a recreate must still write.
        await expect(collections.call(closedGap)).rejects.not.toSatisfy(isDatabaseClosedError);

        const opened = { pmdTownRecords: {} };
        const open = { ready: Promise.resolve(), openCollections: opened } as unknown as DatabaseService;
        await expect(collections.call(open)).resolves.toBe(opened);
    });
});
