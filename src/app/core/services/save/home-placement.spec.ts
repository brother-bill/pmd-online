import { signal } from '@angular/core';
import { HomeEditorStore } from '../../../features/home/services/home-editor.store';
import { HomeService } from '../../../features/home/services/home.service';
import { HomeVisitStore } from '../../../features/home/services/home-visit.store';
import { SyncService } from '../sync/sync.service';
import { DailyCycleService } from '../daily-cycle/daily-cycle.service';
import { FurnitureTransferRecovery } from '../../../features/home/services/furniture-transfer.recovery';
import { LoggerService } from '../logger/logger.service';
import { TestBed } from '@angular/core/testing';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection, withFakeLocal } from '../database/database.testing';

const ROOM = { id: 'main', w: 8, h: 6, placed: [] };
const PLACED = { instanceId: 'lamp-1', furnitureId: 'lamp', x: 2, y: 2, rot: 0, layer: 'object' };
const PATCH = { rooms: [{ ...ROOM, placed: [PLACED] }] };

function setup(source: 'storage' | 'bag' = 'storage', home = true) {
    const collections = withFakeLocal({
        pmdHome: new FakeCollection<Record<string, unknown>>('id', home
            ? [{ id: 'main', tier: 1, rooms: [ROOM], visibility: 'private' }] : []),
        pmdStorage: new FakeCollection('itemId', source === 'storage'
            ? [{ itemId: 'lamp', qty: 1, lockedQty: 2 }] : []),
        pmdBag: new FakeCollection('itemId', source === 'bag'
            ? [{ itemId: 'lamp', qty: 2, stickyQty: 1 }] : []),
        pmdFurnitureTransfers: new FakeCollection<Record<string, unknown>>('id', []),
        // The storeroom cap is read off the player's rank, so the pick-up
        // direction needs a profile to bank into.
        pmdProfile: new FakeCollection<Record<string, unknown>>('id', [
            { id: 'main', teamName: 'Test', money: 0, rankPoints: 0, storyFlags: {}, updatedAt: '' },
        ]),
    });
    TestBed.configureTestingModule({ providers: [
        { provide: LoggerService, useValue: { warn: vi.fn() } },
        { provide: DatabaseService, useValue: Object.assign(Object.create(DatabaseService.prototype) as DatabaseService,
            Object.fromEntries([['saveOperations', Promise.resolve()], ['saveEpoch', signal(0)]]),
            { collections: async () => collections }) },
    ] });
    return {
        save: TestBed.inject(SaveService), collections,
        // The ledger is deliberately NOT in the snapshot: it is a record of
        // what was attempted, not player property, so a transfer that
        // changed nothing still leaves a row behind. What the rows say is
        // asserted on its own below.
        snapshot: () => structuredClone(Object.fromEntries(
            Object.entries(collections)
                .filter(([key]) => key !== 'pmdFurnitureTransfers')
                .map(([key, collection]) => [key, collection.rows]),
        )),
        transfers: () => collections.pmdFurnitureTransfers.rows,
    };
}

afterEach(() => TestBed.resetTestingModule());

describe('SaveService — furniture transfer', () => {
    it.each(['storage', 'bag'] as const)('a failed home write never consumes from %s', async source => {
        const { save, collections, snapshot } = setup(source);
        const before = snapshot();
        vi.spyOn(collections.pmdHome, 'upsert').mockRejectedValueOnce(new Error('disk full'));
        await expect(save.placeHomeItem('lamp', PATCH)).rejects.toThrow('disk full');
        expect(snapshot()).toEqual(before);
        // A rejected transfer does not wedge the write queue.
        expect(await save.placeHomeItem('lamp', PATCH)).toBe(true);
    });

    it.each(['storage', 'bag'] as const)('writes the room before consuming from %s', async source => {
        const { save, collections } = setup(source);
        const spend = source === 'storage' ? 'consumeFromStorage' : 'removeFromBag';
        const original = save[spend].bind(save);
        vi.spyOn(save, spend).mockImplementation(async (id: string, qty = 1) => {
            expect(collections.pmdHome.rows[0]['rooms']).toEqual(PATCH.rooms);
            return original(id, qty);
        });
        expect(await save.placeHomeItem('lamp', PATCH)).toBe(true);
        expect(collections.pmdHome.rows[0]['rooms']).toEqual(PATCH.rooms);
        if (source === 'storage') {
            expect(collections.pmdStorage.rows).toEqual([{ itemId: 'lamp', qty: 0, lockedQty: 2 }]);
        } else {
            expect(collections.pmdBag.rows).toEqual([{ itemId: 'lamp', qty: 1, stickyQty: 1 }]);
        }
    });

    it('restores the exact home and inventory if the debit fails', async () => {
        const { save, snapshot } = setup();
        const before = snapshot();
        vi.spyOn(save, 'consumeFromStorage').mockRejectedValueOnce(new Error('write failed'));
        await expect(save.placeHomeItem('lamp', PATCH)).rejects.toThrow('write failed');
        expect(snapshot()).toEqual(before);
    });

    it.each([true, false])('a missing copy rolls back even when home existed: %s', async home => {
        const { save, snapshot } = setup('storage', home);
        const before = snapshot();
        expect(await save.placeHomeItem('table', PATCH)).toBe(false);
        expect(snapshot()).toEqual(before);
    });

    it('does not spend sticky or locked copies', async () => {
        const { save, collections, snapshot } = setup('bag');
        collections.pmdBag.rows[0].qty = 1;
        collections.pmdStorage.rows.push({ itemId: 'lamp', qty: 0, lockedQty: 2 });
        const before = snapshot();
        expect(await save.placeHomeItem('lamp', PATCH)).toBe(false);
        expect(snapshot()).toEqual(before);
    });

    it('compensation cannot erase another queued home edit', async () => {
        const { save, collections } = setup();
        const [placed] = await Promise.all([
            save.placeHomeItem('missing', PATCH),
            save.updateHome({ visibility: 'public' }),
        ]);
        expect(placed).toBe(false);
        expect(collections.pmdHome.rows[0]).toMatchObject({ visibility: 'public', rooms: [ROOM] });
    });

    it('a room reload waits for the transfer instead of seeing its provisional write', async () => {
        const { save } = setup();
        let release!: () => void;
        let started!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const entered = new Promise<void>(resolve => { started = resolve; });
        vi.spyOn(save, 'consumeFromStorage').mockImplementationOnce(async () => {
            started();
            await gate;
            throw new Error('write failed');
        });
        const placing = save.placeHomeItem('lamp', PATCH);
        const failed = expect(placing).rejects.toThrow('write failed');
        await entered;
        const reload = save.getHome();
        release();
        await failed;
        // The read upgrades the legacy room list after compensation finishes.
        expect((await reload).rooms).toEqual([ROOM, { id: 'yard', w: 7, h: 7, placed: [] }]);
    });
});

describe('SaveService — the transfer ledger (doc 22 §5.4)', () => {
    it('records the placement and the count to check it by, then settles', async () => {
        const { save, transfers } = setup();
        expect(await save.placeHomeItem('lamp', PATCH)).toBe(true);
        // Three copies owned (qty 1 + lockedQty 2), so two afterwards.
        expect(transfers()).toEqual([expect.objectContaining({
            id: 'furniture:to-home:lamp-1',
            itemId: 'lamp',
            direction: 'to-home',
            instanceId: 'lamp-1',
            expectOwned: 2,
            status: 'settled',
            outcome: 'completed',
        })]);
    });

    it('settles a refused transfer as rolled back, not as done', async () => {
        const { save, transfers } = setup();
        expect(await save.placeHomeItem('table', PATCH)).toBe(false);
        expect(transfers()[0]).toMatchObject({ status: 'settled', outcome: 'rolled-back' });
    });

    it('leaves the row OPEN when the transfer dies between its writes', async () => {
        // This is the whole point: an open row is the only trace a process
        // death leaves, and without it the extra copy is unfindable.
        const { save, transfers } = setup();
        vi.spyOn(save, 'consumeFromStorage').mockRejectedValueOnce(new Error('tab closed'));
        vi.spyOn(save, 'removeFromBag').mockRejectedValueOnce(new Error('tab closed'));
        await expect(save.placeHomeItem('lamp', PATCH)).rejects.toThrow('tab closed');
        expect(transfers()[0]).toMatchObject({ status: 'open', expectOwned: 2 });
    });

    it('records a pick-up under the placement it clears', async () => {
        const { save, collections, transfers } = setup();
        collections.pmdHome.rows[0]['rooms'] = PATCH.rooms;
        await save.takeHomeItem('lamp', { rooms: [ROOM] });
        expect(transfers()).toEqual([expect.objectContaining({
            id: 'furniture:to-inventory:lamp-1',
            direction: 'to-inventory',
            instanceId: 'lamp-1',
            // Three owned, four once the piece is handed back.
            expectOwned: 4,
            status: 'settled',
            outcome: 'completed',
        })]);
        expect(collections.pmdStorage.rows).toEqual([{ itemId: 'lamp', qty: 2, lockedQty: 2 }]);
    });

    it('ignores a home write that moves no furniture', async () => {
        // A swatch, a tier bump, a restore: not a transfer, so not a row.
        const { save, transfers } = setup();
        await save.updateHome({ visibility: 'public' });
        await save.takeHomeItem('lamp', { rooms: [ROOM] });
        expect(transfers()).toEqual([]);
    });
});


describe('sequential reconciliation transfers', () => {
    it('journals each removal separately and recovers an interrupted second return without duplicate credit', async () => {
        const { save, collections, transfers } = setup();
        const second = { ...PLACED, instanceId: 'lamp-2' };
        collections.pmdHome.rows[0]['rooms'] = [{ ...ROOM, placed: [PLACED, second] }];
        expect(await save.takeHomeItem('lamp', { rooms: [{ ...ROOM, placed: [second] }] })).toBe(true);
        // Credit lands, but the layout write never does: the journal stays open.
        vi.spyOn(collections.pmdHome, 'upsert').mockRejectedValueOnce(new Error('tab closed'));
        await expect(save.takeHomeItem('lamp', { rooms: [ROOM] })).rejects.toThrow('tab closed');
        expect(transfers()).toEqual([
            expect.objectContaining({ instanceId: 'lamp-1', status: 'settled', expectOwned: 4 }),
            expect.objectContaining({ instanceId: 'lamp-2', status: 'open', expectOwned: 5 }),
        ]);
        expect(collections.pmdStorage.rows[0].qty).toBe(3);
        const recovery = TestBed.inject(FurnitureTransferRecovery);
        expect(await recovery.recover()).toBe(1);
        expect((await save.getHome()).rooms?.[0]['placed']).toEqual([]);
        expect(collections.pmdStorage.rows[0].qty).toBe(3);
        expect(transfers()[1]).toMatchObject({ status: 'settled', outcome: 'unplaced' });
        expect(await recovery.recover()).toBe(0);
        expect(collections.pmdStorage.rows[0].qty).toBe(3);
    });
});


describe('reconciliation identity integrity with the real save and journal', () => {
    it.each(['kept', 'unrelated', 'missing'] as const)('refuses %s identities without a journal row or inventory credit', async kind => {
        TestBed.configureTestingModule({ providers: [
            { provide: HomeService, useValue: { markDirty: vi.fn() } },
            { provide: HomeVisitStore, useValue: { readOnly: () => false, notifyHomeChanged: vi.fn() } },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
            { provide: DailyCycleService, useValue: {} },
        ] });
        const { collections, snapshot, transfers } = setup();
        const eviction = { ...PLACED, x: 99, ...(kind === 'missing' ? { instanceId: undefined } : {}) };
        collections.pmdHome.rows[0]['rooms'] = [
            { ...ROOM, placed: kind === 'kept' ? [PLACED, eviction] : [eviction] },
            { id: 'yard', w: 7, h: 7, placed: [] },
            ...(kind === 'unrelated' ? [{ id: 'future', w: 8, h: 6, placed: [PLACED] }] : []),
        ];
        const before = snapshot();
        const store = TestBed.inject(HomeEditorStore);
        await store.loadForView();
        expect(snapshot()).toEqual(before);
        expect(transfers()).toEqual([]);
        expect(store.announcement()?.key).toBe('story.home.editor.reconcile-refused');
        expect(store.reconciliationNotice()).toBeNull();
        await store.loadForView();
        expect(snapshot()).toEqual(before); expect(transfers()).toEqual([]);
    });
});
