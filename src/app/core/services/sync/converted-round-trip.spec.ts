import { TestBed } from '@angular/core/testing';
import { PmdSaveBlobSchema } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { SyncService } from './sync.service';
import { FakeCollection, FakeDatabaseService } from './restore-db.testing';
import { HomeEditorStore } from '../../../features/home/services/home-editor.store';
import { HomeService } from '../../../features/home/services/home.service';
import { HomeVisitStore } from '../../../features/home/services/home-visit.store';
import { CraftingService } from '../craft-bench/crafting.service';
import { convertFurniture, usePacks } from '../../../shared/config/pack-assets';
import { recordYardResult } from '../../../shared/lib/minigames/yard-tickets';

/**
 * A save whose old furniture was converted is played on in the old home and
 * uploaded: a build that lost the record of it would pay for everything twice
 * (`furniture-conversion.ts`). Passed on 1fb500b78 too, the version before it.
 */
const packHome = {
    id: 'pack-home', rooms: { main: { pieces: [{ id: 'a', ware: '19/R19_Bed', x: 1, y: 0, z: 1, turn: 0 }] } },
    owned: { '19/R19_Bed': 1, '216/R216_Barrel_1': 3 }, tracked: ['410/R410_Arcade_Machine_1'], designs: [],
    converted: { done: { bed: 1, barrel: 3, bell: 2 }, paid: { money: 1600, yard: 5, fishing: 0 }, due: [{ id: 'furniture-6', from: { bell: 2 }, money: 1600, yard: 5, fishing: 0 }] },
};
const row = (id: string, furnitureId: string, x: number, y: number) => ({ instanceId: id, furnitureId, x, y, rot: 0, layer: 'object' });

describe('a converted save, played on', () => {
    let db: FakeDatabaseService; let save: SaveService; let sync: SyncService; let editor: HomeEditorStore;
    const kept = async () => (await save.getHome()).placed;
    const wire = async () => PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(await sync.buildSaveBlob())));

    beforeEach(async () => {
        db = new FakeDatabaseService();
        db.extras['pmdHome'] = new FakeCollection('id'); db.extras['pmdTownRecords'] = new FakeCollection('id');
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db }, { provide: HomeService, useValue: { markDirty: vi.fn() } }, { provide: HomeVisitStore, useValue: { readOnly: () => false, notifyHomeChanged: vi.fn() } }] });
        save = TestBed.inject(SaveService); sync = TestBed.inject(SyncService);
        await save.updateProfile({ money: 5000, storyFlags: { 'gift.money.furniture-6': true } });
        await db.extras['pmdHome'].insert({ id: 'main', tier: 2, visibility: 'private', rooms: [], placed: [structuredClone(packHome)] });
        await db.extras['pmdTownRecords'].insert({ id: 'main', yard: { tickets: 9, day: '2026-12-20', earnedToday: 0, games: {}, prizes: [], refunds: ['furniture-6'] } });
        await db.store['pmdStorage'].insert({ itemId: 'barrel', qty: 3, lockedQty: 0 });
        // In by an import, as from the cloud.
        const blob = await wire();
        await save.importBlob(blob);
        editor = TestBed.inject(HomeEditorStore);
        expect(await editor.loadForView()).toBe(true);
    });

    const place = async (x: number, y: number) => {
        editor.select('barrel');
        const ok = await editor.placeAt({ x, y });
        if (!ok) throw new Error(JSON.stringify(editor.announcement()));
    };

    it('is there after an import', async () => { expect(await kept()).toEqual([packHome]); });

    it('is there after placing, moving, putting away, and in the upload', async () => {
        await place(3, 3);
        expect(await kept()).toEqual([packHome]);
        editor.select(null); editor.setCursor({ x: 3, y: 3 });
        expect(editor.lift()).toBe(true);
        const moved = await editor.placeAt({ x: 4, y: 4 });
        expect(moved, JSON.stringify(editor.announcement())).toBe(true);
        expect(await kept()).toEqual([packHome]);
        editor.setCursor({ x: 4, y: 4 });
        expect(await editor.putAway(), JSON.stringify(editor.announcement())).toBe(true);
        await place(3, 3);
        const { home } = await wire();
        expect((home as Record<string, unknown>[])[0]['placed']).toEqual([packHome]);
        expect(JSON.stringify((home as Record<string, unknown>[])[0]['rooms'])).toContain('barrel');
        await save.importBlob(await wire());
        expect(await kept()).toEqual([packHome]);
    });

    it('is there after a placement that had to be taken back, and other home writes', async () => {
        await save.placeHomeItem('not_owned', { rooms: [{ id: 'main', w: 8, h: 6, placed: [row('n', 'not_owned', 1, 1)] }] });
        await save.updateHome({ terrain: 'beach', visibility: 'public', residents: ['x'] });
        await save.updateHome({ tier: 3 }); await save.getHome();
        expect(await kept()).toEqual([packHome]);
    });

    it('keeps the receipts of what was paid', async () => {
        await save.mutateTownRecords(current => ({ patch: { yard: recordYardResult(current.yard!, 'g', 'win', '2026-12-23').records }, result: null }));
        await save.earnMoney(5); await save.setStoryFlag('x', true);
        const blob = await wire();
        await save.importBlob(blob);
        expect((await save.getTownRecords()).yard).toMatchObject({ refunds: ['furniture-6'] });
        expect((await save.getProfile()).storyFlags['gift.money.furniture-6']).toBe(true);
    });

    it('an older save takes everything back together', async () => {
        const older = await wire();
        await save.earnMoney(1600);
        await save.updateHome({ placed: [{ ...packHome, owned: { ...packHome.owned, extra: 1 }, converted: { ...packHome.converted, done: { ...packHome.converted.done, vase: 1 } } }] });
        await save.importBlob(older, { keepKnownRecipes: true, keepPlaytime: true, keepSuspendedRuns: true });
        const now = await wire();
        for (const part of ['profile', 'home', 'townRecords', 'bag', 'storage'] as const) expect(now[part]).toEqual(older[part]);
    });

    describe('once the old pieces are hidden', () => {
        beforeEach(async () => {
            await place(3, 3);
            await db.store['pmdBag'].insert({ itemId: 'bed', qty: 1 });
            await db.store['pmdStorage'].insert({ itemId: 'loom', qty: 0, lockedQty: 1 });
            await db.store['pmdStorage'].insert({ itemId: 'oran_berry', qty: 2, lockedQty: 0 });
            usePacks();
            convertFurniture();
            expect(await editor.loadForView()).toBe(true);
        });
        afterEach(() => {
            usePacks(false);
            convertFurniture(false);
        });
        const placed = async () => (await save.getHome()).rooms!.flatMap(room => (room['placed'] as Record<string, unknown>[]).map(piece => piece['furnitureId']));

        it('lists them nowhere and lets them fill nothing', async () => {
            expect(await save.getBag()).toEqual([]);
            expect((await save.getStorage()).map(({ itemId }) => itemId)).toEqual(['oran_berry']);
            expect(editor.rooms().flatMap(room => room.placed)).toEqual([]);
            expect((await save.getStorageUsage()).home.used).toBe(0);
        });

        it('keeps every one of them in the save, the home and the upload', async () => {
            const before = await wire();
            expect(before.bag).toEqual([expect.objectContaining({ itemId: 'bed', qty: 1 })]);
            expect(before.storage).toEqual(expect.arrayContaining([expect.objectContaining({ itemId: 'barrel', qty: 2 }), expect.objectContaining({ itemId: 'loom', lockedQty: 1 })]));
            await editor.applyRooms(editor.rooms());
            await save.normalizeStorageOverflow();
            await save.depositBagToStorage();
            const after = await wire();
            expect(after.bag).toEqual(before.bag);
            expect(after.storage).toEqual(before.storage);
            expect(await placed()).toEqual(['barrel']);
            await save.importBlob(after);
            expect((await wire()).storage).toEqual(before.storage);
        });

        it('still gives the Crafting Table level a hidden station was worth', async () => {
            const crafting = TestBed.inject(CraftingService);
            await crafting.load();
            expect(crafting.level()).toBe(2);
        });
    });
});
