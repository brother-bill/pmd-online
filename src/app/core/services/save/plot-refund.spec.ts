import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { wrappedValidateAjvStorage } from 'rxdb/plugins/validate-ajv';
import { SaveService } from './save.service';
import { DatabaseService, saveCollections } from '../database/database.service';

/**
 * Friend-plot refunds (doc 22 §6.4): the server records one when a host
 * evicts a deed holder, and the client credits it into carried Poké. The
 * credit is keyed on the refund id, so a refresh that re-reads a refund the
 * ack never reached pays nothing the second time.
 */
addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;

async function harness() {
    opened = await createRxDatabase({ name: `plot_refund_${randomToken(10)}`,
        storage: wrappedValidateAjvStorage({ storage: getRxStorageMemory() }), multiInstance: false });
    await opened.addCollections(saveCollections({ info: () => {} }));
    const db = Object.assign(Object.create(DatabaseService.prototype), {
        database: opened, ready: Promise.resolve(), saveEpoch: signal(0), saveOperations: Promise.resolve(),
    }) as DatabaseService;
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db }] });
    const save = TestBed.inject(SaveService);
    await save.updateProfile({ money: 100 });
    return { db, save };
}

describe('SaveService.creditPlotRefund', () => {
    afterEach(async () => {
        await opened?.remove();
        opened = undefined;
        TestBed.resetTestingModule();
    });

    it('credits carried Poké once per refund id, and says so the second time', async () => {
        const { save } = await harness();
        expect(await save.creditPlotRefund(9, 800, () => true)).toBe('credited');
        expect((await save.getProfile()).money).toBe(900);
        expect(await save.creditPlotRefund(9, 800, () => true)).toBe('already');
        expect((await save.getProfile()).money).toBe(900);
        // Another refund is another credit; a Vault id of the same number is not it.
        expect(await save.hasCollected(10)).toBe(false);
        expect(await save.creditPlotRefund(10, 800, () => true)).toBe('credited');
        expect((await save.getProfile()).money).toBe(1700);
        expect(await save.hasCollected(10)).toBe(false);
    });

    it('writes nothing for a save it no longer owns', async () => {
        const { save } = await harness();
        expect(await save.creditPlotRefund(9, 800, () => false)).toBeNull();
        expect((await save.getProfile()).money).toBe(100);
        expect(await save.creditPlotRefund(9, 800, () => true)).toBe('credited');
    });
});
