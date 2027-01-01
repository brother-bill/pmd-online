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
import { withOwedCounted } from './owed-upload';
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

/** `SaveService` over the real store. */
async function openStore() {
    opened = await createRxDatabase({ name: `held_${randomToken(10)}`, storage: validatedSaveStorage(getRxStorageMemory()), multiInstance: false });
    await opened.addCollections(saveCollections({ info: () => {} }));
    const db = Object.assign(Object.create(DatabaseService.prototype), {
        database: opened, ready: Promise.resolve(), saveEpoch: signal(0), saveOperations: Promise.resolve(),
    }) as DatabaseService;
    TestBed.configureTestingModule({ providers: [
        { provide: DatabaseService, useValue: db }, { provide: PmdAuthService, useValue: { accountVersion: 0 } },
    ] });
    const collections = await db.collections();
    return { db, save: TestBed.inject(SaveService), collections, grants: localRows(collections.pmdLocal, 'grant') };
}

it('the cloud\'s copy of a run replaces the device\'s whole, and the ledger of its return goes with it', async () => {
    const { db, save, collections, grants } = await openStore();

    const run: PmdRunState = {
        id: 'sky-tower', dungeonId: 'sky-tower', runSeed: 7, floorNumber: 3, belly: 80, status: 'active', rescueJobId: null,
        inventory: [{ itemKey: 'oran_berry', count: 3 }, { itemKey: 'apple_red', count: 2 }], updatedAt: '2026-12-29T00:00:00.000Z',
    };
    await collections.pmdRunState.insert({ ...run, walletAtCollapse: 50, collapseSettlementId: 'held' });
    const owed = { itemId: 'apple_red', qty: 1, status: 'queued' as const, createdAt: run.updatedAt };
    await grants.insert({ ...owed, id: bagOwedId(run, 1, 'apple_red') });
    await grants.insert({ ...owed, id: 'rank:3:apple_red' });

    const profile = await save.getProfile();
    await save.importBlob({
        profile: { ...profile, storyFlags: { [bagHomewardFlag(run, { to: 'bag', round: 1 })]: true } },
        roster: [], bag: [{ itemId: 'oran_berry', qty: 3 }], storage: [], missions: [], progress: await db.getProgress(),
        suspendedRuns: [{ ...run, inventory: [{ itemKey: 'apple_red', count: 2 }] }],
        savedAt: run.updatedAt, schemaVersion: SAVE_SCHEMA_VERSION,
    } as PmdSaveBlob, { keepSuspendedRuns: true, grants: 'device' });

    const [row, ...others] = await db.listRunStates();
    expect(others).toEqual([]);
    expect(row.inventory).toEqual([{ itemKey: 'apple_red', count: 2 }]);
    expect(row.walletAtCollapse).toBeUndefined();
    expect((await grants.find()).map(doc => doc.id)).toEqual(['rank:3:apple_red']);

    await save.finishBagReturns();
    expect(await db.listRunStates()).toEqual([]);
    expect((await save.getBag()).map(({ itemId, qty }) => `${itemId} ${qty}`).sort()).toEqual(['apple_red 2', 'oran_berry 3']);
});

it('an owed item is settled by the copy that counts it, and a save\'s ledger goes away and comes back with it', async () => {
    const { db, save, grants } = await openStore();
    const rank = { id: 'rank:3:apple_red', itemId: 'apple_red', qty: 2, source: 'rank', status: 'queued' as const, createdAt: '2026-12-29T00:00:00.000Z' };
    const gift = { ...rank, id: 'gift:1:oran_berry', itemId: 'oran_berry' };
    await grants.insert(rank);
    const profile = await save.getProfile();
    const { counted, ledger } = await save.atRest(() => save.owedForCopy(profile, []));
    expect(counted).toEqual([{ id: rank.id, itemId: rank.itemId, qty: rank.qty, createdAt: rank.createdAt }]);
    const copy = (storyFlags: Record<string, boolean>, storage: PmdSaveBlob['storage']) => ({
        profile: { ...profile, storyFlags }, roster: [], bag: [], storage, missions: [], progress, savedAt: rank.createdAt, schemaVersion: SAVE_SCHEMA_VERSION,
    }) as unknown as PmdSaveBlob;
    const progress = await db.getProgress();
    const counting = withOwedCounted([], {}, counted);
    const statuses = async () => (await grants.find()).map(({ id, status }) => `${id} ${status}`).sort();

    // Owed since that copy was made, so it stays owed
    await grants.insert(gift);
    await save.importBlob(copy(counting.storyFlags, counting.storage), { grants: 'device' });
    expect(await statuses()).toEqual(['gift:1:oran_berry queued', 'rank:3:apple_red settled']);
    expect((await save.getStorage()).map(({ itemId, qty, lockedQty }) => [itemId, qty + lockedQty])).toEqual([['apple_red', 2]]);

    await save.importBlob(copy({}, []));
    expect(await statuses()).toEqual([]);
    await save.importBlob(copy(counting.storyFlags, counting.storage), { grants: ledger });
    expect(await statuses()).toEqual(['rank:3:apple_red settled']);
});
