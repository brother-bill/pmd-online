import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { validatedSaveStorage } from '../database/save-validation';
import { SaveService } from './save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { DatabaseService, type PmdRunState } from '../database/database.service';
import { pmdBagSchema, pmdProfileSchema, pmdRunStateSchema, pmdStorageSchema } from '../database/database.schema';
import { PmdStorageEntrySchema } from '@singularity/pmd-contracts';
import { EGG_ITEM_ID } from '../../../shared/config/item-registry';

addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
const migration = (version: number) => Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (d: unknown) => d]));
const snapshot = { dungeonId: 'tiny-woods', runSeed: 42, floorNumber: 1, belly: 50,
    inventory: [{ itemKey: 'oran_berry', count: 4 }, { itemKey: 'reviver_seed', count: 2 }],
    rescueRewardItem: 'joy_seed', status: 'awaiting-rescue' as const };

async function harness(run: typeof snapshot = snapshot) {
    const storage = getRxStorageMemory();
    const name = `collapse_${randomToken(10)}`;
    async function boot() {
        opened = await createRxDatabase({ name, storage: validatedSaveStorage(storage), multiInstance: false });
        await opened.addCollections({
            pmdProfile: { schema: pmdProfileSchema, migrationStrategies: migration(pmdProfileSchema.version) },
            pmdBag: { schema: pmdBagSchema, migrationStrategies: migration(pmdBagSchema.version) },
            pmdStorage: { schema: pmdStorageSchema, migrationStrategies: migration(pmdStorageSchema.version) },
            pmdRunState: { schema: pmdRunStateSchema, migrationStrategies: migration(pmdRunStateSchema.version) },
        });
        const db = Object.assign(Object.create(DatabaseService.prototype), { database: opened, ready: Promise.resolve(), saveEpoch: signal(0), saveOperations: Promise.resolve() }) as DatabaseService;
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db }] });
        const save = TestBed.inject(SaveService);
        // Actual storage logic is tested; this collection-only harness has no home.
        vi.spyOn(save, 'getStorageCaps').mockResolvedValue({ kangaskhan: 64, home: 64, materials: 64 });
        return { db, save };
    }
    const h = await boot();
    await h.save.updateProfile({ money: 200, storyFlags: {} });
    await h.db.saveRunState(run);
    const frozen = (await h.db.getRunState())!;
    return { ...h, frozen, reload: async () => { await opened!.close(); return boot(); } };
}

afterEach(async () => { if (opened && !opened.closed) await opened.remove(); opened = undefined; });

describe('durable frozen collapse settlement', () => {
    it.each([2, 3, 4, 5])('recovers after committed mutation %s without repeating penalty or goods', async interrupted => {
        const h = await harness();
        let account = 1;
        let writes = 0;
        const actual = h.db.withSaveMutation.bind(h.db);
        vi.spyOn(h.db, 'withSaveMutation').mockImplementation((generation, active, write) =>
            actual(generation, active, async owned => {
                const result = await write(owned);
                if (++writes === interrupted) account = 2;
                return result;
            }));
        expect(await h.save.settleFrozenCollapse(h.frozen, () => account === 1)).toBe(false);
        await h.save.earnMoney(50);
        const next = await h.reload();
        expect(await next.save.settleFrozenCollapse(h.frozen, () => true)).toBe(true);
        expect((await next.save.getProfile()).money).toBe(50);
        const totals = Object.fromEntries((await next.save.getStorage()).map(row => [row.itemId, row.qty + row.lockedQty]));
        expect(totals).toEqual({ oran_berry: 2, reviver_seed: 1, joy_seed: 1 });
        expect(await next.db.getRunState()).toBeNull();
        expect(await next.save.settleFrozenCollapse(h.frozen, () => true)).toBe(false);
        expect((await next.save.getProfile()).money).toBe(50);
    });

    // Doc 91 §2.4, §12 Q1, the owner's answer B (2026-12-14): an SOS that
    // expired or was given up is the collapse it put off, and it takes a
    // carried Egg like any other item. Its one row is cut to nothing, so it
    // never lands in storage, where an Egg has no row (§3.4).
    it('loses a carried Egg like any item when the rescue never comes', async () => {
        const h = await harness({ ...snapshot, inventory: [...snapshot.inventory, { itemKey: EGG_ITEM_ID, count: 1 }] });
        expect(await h.save.settleFrozenCollapse(h.frozen, () => true)).toBe(true);
        const totals = Object.fromEntries((await h.save.getStorage()).map(row => [row.itemId, row.qty + row.lockedQty]));
        expect(totals).toEqual({ oran_berry: 2, reviver_seed: 1, joy_seed: 1 });
        expect(await h.db.getRunState()).toBeNull();
    });

    it('does not recredit a delayed caller after a sibling completed and cleaned receipts', async () => {
        const h = await harness();
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const read = h.save.getStoryFlag.bind(h.save);
        let reads = 0;
        vi.spyOn(h.save, 'getStoryFlag').mockImplementation(async flag => {
            const result = await read(flag);
            if (++reads === 1) await gate;
            return result;
        });
        const delayed = h.save.settleFrozenCollapse(h.frozen, () => true);
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(await h.save.settleFrozenCollapse(h.frozen, () => true)).toBe(true);
        release(); await delayed;
        expect(Object.fromEntries((await h.save.getStorage()).map(row => [row.itemId, row.qty + row.lockedQty])))
            .toEqual({ oran_berry: 2, reviver_seed: 1, joy_seed: 1 });
    });

    it('banks all owed goods into the locked bin when storage is full', async () => {
        const h = await harness();
        const collections = await h.db.collections();
        // 64 Power Bands fill the 64 spaces: they do not stack
        await collections.pmdStorage.insert({ itemId: 'power_band', qty: 64 });
        expect(await h.save.settleFrozenCollapse(h.frozen, () => true)).toBe(true);
        expect((await h.save.getStorage()).find(row => row.itemId === 'power_band'))
            .toMatchObject({ qty: 64, lockedQty: 0 });
        expect((await h.save.getStorage()).find(row => row.itemId === 'oran_berry'))
            .toMatchObject({ qty: 0, lockedQty: 2 });
        expect((await h.save.getStorage()).find(row => row.itemId === 'joy_seed'))
            .toMatchObject({ qty: 0, lockedQty: 1 });
    });

    it('records a zero-balance penalty so a retry cannot take later earnings', async () => {
        const h = await harness();
        await h.save.updateProfile({ money: 0 });
        let account = 1;
        let writes = 0;
        const actual = h.db.withSaveMutation.bind(h.db);
        vi.spyOn(h.db, 'withSaveMutation').mockImplementation((generation, active, write) =>
            actual(generation, active, async owned => {
                const result = await write(owned);
                if (++writes === 2) account = 2;
                return result;
            }));
        expect(await h.save.settleFrozenCollapse(h.frozen, () => account === 1)).toBe(false);
        await h.save.earnMoney(50);
        const next = await h.reload();
        expect(await next.save.settleFrozenCollapse(h.frozen, () => true)).toBe(true);
        expect((await next.save.getProfile()).money).toBe(50);
    });

    it.each(['usable', 'locked'] as const)('preserves a collapse credit while an earlier %s withdrawal is paused after the bag write', async side => {
        const h = await harness();
        const collections = await h.db.collections();
        await collections.pmdStorage.insert({ itemId: 'oran_berry', qty: side === 'usable' ? 3 : 0, lockedQty: side === 'locked' ? 3 : 0 });
        if (side === 'locked') await collections.pmdStorage.insert({ itemId: 'reviver_seed', qty: 64 });
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const add = h.save.addToBag.bind(h.save);
        vi.spyOn(h.save, 'addToBag').mockImplementation(async (...args) => {
            const result = await add(...args);
            await gate;
            return result;
        });
        const withdrawing = side === 'usable' ? h.save.withdrawFromStorage('oran_berry', 2) : h.save.withdrawLockedFromStorage('oran_berry', 2);
        await new Promise(resolve => setTimeout(resolve, 0));
        const settling = h.save.settleFrozenCollapse(h.frozen, () => true);
        await new Promise(resolve => setTimeout(resolve, 0));
        release();
        expect(await withdrawing).toBe(true);
        expect(await settling).toBe(true);
        const berry = (await h.save.getStorage()).find(row => row.itemId === 'oran_berry');
        expect((berry?.qty ?? 0) + (berry?.lockedQty ?? 0)).toBe(3);
        expect((await h.save.getBag()).find(row => row.itemId === 'oran_berry')?.qty).toBe(2);
    });

    it('preserves collapse credit behind a storage spend paused after its prerequisite reads', async () => {
        const h = await harness();
        const collections = await h.db.collections();
        await collections.pmdStorage.insert({ itemId: 'oran_berry', qty: 3 });
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const spending = h.save.spendItems([{ itemId: 'oran_berry', qty: 2, from: 'storage' }],
            { record: async () => { await gate; return true; } });
        await new Promise(resolve => setTimeout(resolve, 0));
        const settling = h.save.settleFrozenCollapse(h.frozen, () => true);
        await new Promise(resolve => setTimeout(resolve, 0));
        release();
        expect(await spending).toBe(true);
        expect(await settling).toBe(true);
        const berry = (await h.save.getStorage()).find(row => row.itemId === 'oran_berry');
        expect((berry?.qty ?? 0) + (berry?.lockedQty ?? 0)).toBe(3);
    });

    it('rejects an old-account withdrawal queued behind an already-owned operation', async () => {
        const h = await harness();
        const collections = await h.db.collections();
        await collections.pmdStorage.insert({ itemId: 'oran_berry', qty: 3 });
        const version = vi.spyOn(TestBed.inject(PmdAuthService), 'accountVersion', 'get').mockReturnValue(1);
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const held = h.db.withSaveMutation(h.db.saveGeneration, () => true, async () => gate);
        const withdrawing = h.save.withdrawFromStorage('oran_berry', 2);
        version.mockReturnValue(2);
        release(); await held;
        expect(await withdrawing).toBe(false);
        expect(await h.save.getBag()).toEqual([]);
        expect((await h.save.getStorage())[0].qty).toBe(3);
    });

    it('keeps spent zero rows through normalization and reload until recovery finishes', async () => {
        const h = await harness();
        let account = 1;
        let writes = 0;
        const actual = h.db.withSaveMutation.bind(h.db);
        vi.spyOn(h.db, 'withSaveMutation').mockImplementation((generation, active, write) =>
            actual(generation, active, async owned => {
                const result = await write(owned);
                if (++writes === 3) account = 2;
                return result;
            }));
        expect(await h.save.settleFrozenCollapse(h.frozen, () => account === 1)).toBe(false);
        const collections = await h.db.collections();
        const berry = await collections.pmdStorage.findOne('oran_berry').exec();
        await berry!.incrementalPatch({ qty: 0, lockedQty: 0 });
        await h.save.normalizeStorageOverflow();
        expect(await collections.pmdStorage.findOne('oran_berry').exec()).not.toBeNull();
        const serialized = PmdStorageEntrySchema.parse((await collections.pmdStorage.findOne('oran_berry').exec())!.toJSON());
        expect(serialized.collapseReceipts?.[h.frozen.collapseSettlementId!]).toBe(true);
        const next = await h.reload();
        expect(await next.save.settleFrozenCollapse(h.frozen, () => true)).toBe(true);
        expect((await next.save.getStorage()).find(row => row.itemId === 'oran_berry')).toBeUndefined();
        expect((await (await next.db.collections()).pmdStorage.findOne('oran_berry').exec())?.qty).toBe(0);
        expect((await next.save.getStorage()).find(row => row.itemId === 'joy_seed')?.qty).toBe(1);
    });

    // Player report 2026-12-23: an SOS given up in the square took about
    // 15,000 Poké. The team fell with the wallet it carried THEN; what the
    // player earned in town while the SOS waited was never at stake.
    it('takes the wallet the team fell with, never what was earned while the SOS waited', async () => {
        const h = await harness();
        await h.save.earnMoney(15_000);
        const next = await h.reload();
        expect(await next.save.settleFrozenCollapse(h.frozen, () => true)).toBe(true);
        expect((await next.save.getProfile()).money).toBe(15_000);
    });

    it('takes only what is left when some of that wallet was spent or banked since', async () => {
        const h = await harness();
        await h.save.updateProfile({ money: 80 });
        expect(await h.save.settleFrozenCollapse(h.frozen, () => true)).toBe(true);
        expect((await h.save.getProfile()).money).toBe(0);
    });

    it('keeps the first wallet when the frozen row is written again, and drops it once the run thaws', async () => {
        const h = await harness();
        expect(h.frozen.walletAtCollapse).toBe(200);
        await h.save.earnMoney(500);
        await h.db.saveRunState(h.frozen);
        expect((await h.db.getRunState())!.walletAtCollapse).toBe(200);
        await h.db.saveRunState({ ...h.frozen, status: 'active' });
        expect((await h.db.getRunState())!.walletAtCollapse).toBeUndefined();
    });

    it('charges an SOS frozen before the wallet was recorded on the wallet as it is', async () => {
        const h = await harness();
        const doc = await (await h.db.collections()).pmdRunState.findOne(h.frozen.id).exec();
        await doc!.incrementalModify(({ walletAtCollapse: _wallet, ...row }) => row);
        await h.save.earnMoney(50);
        expect(await h.save.settleFrozenCollapse((await h.db.getRunState())!, () => true)).toBe(true);
        expect((await h.save.getProfile()).money).toBe(0);
    });

    it('uses a fresh frozen identity for a later offline collapse with the same seed', async () => {
        const h = await harness();
        expect(await h.save.settleFrozenCollapse(h.frozen, () => true)).toBe(true);
        await h.save.earnMoney(100);
        await h.db.saveRunState(snapshot);
        const next = (await h.db.getRunState())!;
        expect(next.collapseSettlementId).not.toBe(h.frozen.collapseSettlementId);
        expect(await h.save.settleFrozenCollapse(next, () => true)).toBe(true);
        expect((await h.save.getProfile()).money).toBe(0);
        expect((await h.save.getStorage()).find(row => row.itemId === 'oran_berry')?.qty).toBe(4);
    });

    it('finishes already-owned writes before replacement and rejects old queued writes', async () => {
        const h = await harness();
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const generation = h.db.saveGeneration;
        const first = h.db.withSaveMutation(generation, () => true, async () => {
            await h.save.updateProfile({ money: 10 });
            await gate;
        });
        await new Promise(resolve => setTimeout(resolve, 0));
        const stale = h.db.withSaveMutation(generation, () => true, async () => h.save.updateProfile({ money: 99 }));
        let replaced = false;
        const replacing = h.db.replaceSave(async () => { await h.save.updateProfile({ money: 700 }); replaced = true; });
        expect(replaced).toBe(false);
        release(); await Promise.all([first, stale, replacing]);
        expect(await stale).toBeNull();
        expect((await h.save.getProfile()).money).toBe(700);
    });

    it('backfills an older frozen row before applying the first penalty', async () => {
        const h = await harness();
        const collections = await h.db.collections();
        const original = await collections.pmdRunState.findOne(h.frozen.id).exec();
        // RxDB dev mode freezes its document snapshot. Form the older wire
        // row from a copy, without mutating the current document's UUID.
        const documentSnapshot = original!.toJSON();
        const old = { ...documentSnapshot } as PmdRunState;
        delete old.collapseSettlementId;
        expect(documentSnapshot.collapseSettlementId).toBe(h.frozen.collapseSettlementId);
        expect(original!.toJSON().collapseSettlementId).toBe(h.frozen.collapseSettlementId);
        await original!.remove();
        await collections.pmdRunState.insert(old);
        expect(await h.save.settleFrozenCollapse(old, () => true)).toBe(true);
        const flags = Object.keys((await h.save.getProfile()).storyFlags);
        expect(flags.filter(key => key.startsWith('collapse.penalty.'))).toHaveLength(1);
        expect(flags.filter(key => key.startsWith('collapse.completed.'))).toHaveLength(1);
    });
});
