import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { wrappedValidateAjvStorage } from 'rxdb/plugins/validate-ajv';
import { SaveService } from './save.service';
import { DatabaseService, saveCollections } from '../database/database.service';
import { PmdAuthService } from '../auth/pmd-auth.service';

addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
async function harness() {
    opened = await createRxDatabase({ name: `skip_${randomToken(10)}`,
        storage: wrappedValidateAjvStorage({ storage: getRxStorageMemory() }), multiInstance: false });
    await opened.addCollections(saveCollections({ info: () => {} }));
    const db = Object.assign(Object.create(DatabaseService.prototype), {
        database: opened, ready: Promise.resolve(), saveEpoch: signal(0), saveOperations: Promise.resolve(),
    }) as DatabaseService;
    const auth = { accountVersion: 0 };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [
        { provide: DatabaseService, useValue: db }, { provide: PmdAuthService, useValue: auth },
    ] });
    const save = TestBed.inject(SaveService);
    await save.updateProfile({ money: 100, storyFlags: {} });
    return { db, save, auth, collections: await db.collections() };
}
afterEach(async () => { if (opened && !opened.closed) await opened.remove(); opened = undefined; });

describe('tutorial skip consumer boundaries', () => {
    it('does not expose a retained empty bag row as an item or occupied slot', async () => {
        const h = await harness();
        await h.collections.pmdBag.insert({ itemId: 'oran_berry', qty: 0 });
        expect(await h.save.getBag()).toEqual([]);
        expect(await h.save.canAddToBag('reviver_seed', 1)).toBe(true);
    });
    it('does not expose empty storage rows, but retains real locked deliveries', async () => {
        const h = await harness();
        await h.collections.pmdStorage.insert({ itemId: 'oran_berry', qty: 0 });
        await h.collections.pmdStorage.insert({ itemId: 'reviver_seed', qty: 0, lockedQty: 2 });
        expect(await h.save.getStorage()).toEqual([{ itemId: 'reviver_seed', qty: 0, lockedQty: 2 }]);
    });
    it('serializes an ordinary withdrawal against another same-item bag credit', async () => {
        const h = await harness();
        await h.collections.pmdStorage.insert({ itemId: 'oran_berry', qty: 2 });
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        let entered!: () => void;
        const paused = new Promise<void>(resolve => { entered = resolve; });
        const read = h.save.getBag.bind(h.save);
        let reads = 0;
        vi.spyOn(h.save, 'getBag').mockImplementation(async () => {
            const rows = await read();
            if (++reads === 1) { entered(); await gate; }
            return rows;
        });
        const withdrawal = h.save.withdrawFromStorage('oran_berry', 1);
        await paused;
        let credited = false;
        const credit = h.save.addToBag('oran_berry', 3).then(() => { credited = true; });
        await Promise.resolve(); await Promise.resolve();
        expect(credited).toBe(false);
        release();
        await Promise.all([withdrawal, credit]);
        expect((await h.save.getBag())[0].qty).toBe(4);
    });
});
