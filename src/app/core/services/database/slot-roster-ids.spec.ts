import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { createRxDatabase, type RxCollectionCreator } from 'rxdb';
import { getRxStorageDexie } from 'rxdb/plugins/storage-dexie';
import { saveCollections } from './database.service';
import { SAVE_SAMPLES } from './save-samples.testing';
import { uniqueDbName } from './save-database.testing';
import { validatedSaveStorage } from './save-validation';
import { slotRosterIds } from './slot-roster-ids';

/** The roster of a slot this page is not playing, as RxDB's own Dexie storage wrote it. */
describe('slotRosterIds', () => {
    const { pmdRoster } = saveCollections({ info: () => undefined }) as unknown as Record<string, RxCollectionCreator>;

    async function write(name: string, indexedDB: IDBFactory, version = pmdRoster!.schema.version): Promise<void> {
        const storage = validatedSaveStorage(getRxStorageDexie({ indexedDB, IDBKeyRange }));
        const db = await createRxDatabase({ name, storage, multiInstance: false });
        const migrationStrategies = Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (doc: unknown) => doc]));
        await db.addCollections({ pmdRoster: { schema: { ...pmdRoster!.schema, version }, migrationStrategies: migrationStrategies as never, autoMigrate: false } });
        const roster = db.collections['pmdRoster']!;
        for (const id of ['kept', 'also-kept', 'released']) await roster.insert({ ...SAVE_SAMPLES['pmdRoster'], id });
        await (await roster.findOne('released').exec())!.remove();
        await db.close();
    }

    it('lists the Pokémon the slot holds, not the ones that left it', async () => {
        const [name, indexedDB] = [uniqueDbName('slot'), new IDBFactory()];
        await write(name, indexedDB);
        expect([...(await slotRosterIds(indexedDB, name))!].sort()).toEqual(['also-kept', 'kept']);
    });

    it('reads a slot last played on an older build', async () => {
        const [name, indexedDB] = [uniqueDbName('slot'), new IDBFactory()];
        await write(name, indexedDB, pmdRoster!.schema.version - 1);
        expect((await slotRosterIds(indexedDB, name))?.size).toBe(2);
    });

    it('answers null for a slot never played here, and creates nothing', async () => {
        const indexedDB = new IDBFactory();
        expect(await slotRosterIds(indexedDB, uniqueDbName('slot'))).toBeNull();
        expect(await indexedDB.databases()).toEqual([]);
        expect(await slotRosterIds(undefined, 'any')).toBeNull();
    });
});
