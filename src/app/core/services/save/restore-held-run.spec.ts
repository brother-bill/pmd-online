import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SAVE_SCHEMA_VERSION, type PmdSaveBlob } from '@singularity/pmd-contracts';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { DatabaseService, saveCollections, type PmdRunState } from '../database/database.service';
import { localRows } from '../database/local-rows';
import { validatedSaveStorage } from '../database/save-validation';
import { SaveService } from './save.service';
import { bagHomewardFlag, bagOwedId } from './suspended-runs';

/**
 * A same-account restore writes the cloud's copy of a run over the device's
 * own row of it (`SaveService.mergeRunStates`): in the real store, where the
 * row has to be replaced whole. The orders of events are in
 * `bag-return-upload.spec.ts`, over fakes.
 */
addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
afterEach(async () => { if (opened && !opened.closed) await opened.remove(); opened = undefined; });

it('the cloud\'s copy of a run replaces the device\'s whole, and the ledger of its return goes with it', async () => {
    opened = await createRxDatabase({ name: `held_${randomToken(10)}`, storage: validatedSaveStorage(getRxStorageMemory()), multiInstance: false });
    await opened.addCollections(saveCollections({ info: () => {} }));
    const db = Object.assign(Object.create(DatabaseService.prototype), {
        database: opened, ready: Promise.resolve(), saveEpoch: signal(0), saveOperations: Promise.resolve(),
    }) as DatabaseService;
    TestBed.configureTestingModule({ providers: [
        { provide: DatabaseService, useValue: db }, { provide: PmdAuthService, useValue: { accountVersion: 0 } },
    ] });
    const save = TestBed.inject(SaveService);
    const collections = await db.collections();

    const run: PmdRunState = {
        id: 'sky-tower', dungeonId: 'sky-tower', runSeed: 7, floorNumber: 3, belly: 80, status: 'active', rescueJobId: null,
        inventory: [{ itemKey: 'oran_berry', count: 3 }, { itemKey: 'apple_red', count: 2 }], updatedAt: '2026-12-29T00:00:00.000Z',
    };
    await collections.pmdRunState.insert({ ...run, walletAtCollapse: 50, collapseSettlementId: 'held' });
    const grants = localRows(collections.pmdLocal, 'grant');
    const owed = { itemId: 'apple_red', qty: 1, status: 'queued' as const, createdAt: run.updatedAt };
    await grants.insert({ ...owed, id: bagOwedId(run, 1, 'apple_red') });
    await grants.insert({ ...owed, id: 'rank:3:apple_red' });

    const profile = await save.getProfile();
    await save.importBlob({
        profile: { ...profile, storyFlags: { [bagHomewardFlag(run, { to: 'bag', round: 1 })]: true } },
        roster: [], bag: [{ itemId: 'oran_berry', qty: 3 }], storage: [], missions: [], progress: await db.getProgress(),
        suspendedRuns: [{ ...run, inventory: [{ itemKey: 'apple_red', count: 2 }] }],
        savedAt: run.updatedAt, schemaVersion: SAVE_SCHEMA_VERSION,
    } as PmdSaveBlob, { keepSuspendedRuns: true });

    const [row, ...others] = await db.listRunStates();
    expect(others).toEqual([]);
    expect(row.inventory).toEqual([{ itemKey: 'apple_red', count: 2 }]);
    expect(row.walletAtCollapse).toBeUndefined();
    expect((await grants.find()).map(doc => doc.id)).toEqual(['rank:3:apple_red']);

    await save.finishBagReturns();
    expect(await db.listRunStates()).toEqual([]);
    expect((await save.getBag()).map(({ itemId, qty }) => `${itemId} ${qty}`).sort()).toEqual(['apple_red 2', 'oran_berry 3']);
});
