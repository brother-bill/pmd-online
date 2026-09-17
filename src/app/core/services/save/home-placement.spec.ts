import { TestBed } from '@angular/core/testing';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection } from '../database/database.testing';

const ROOM = { id: 'main', w: 8, h: 6, placed: [] };
const PLACED = { instanceId: 'lamp-1', furnitureId: 'lamp', x: 2, y: 2, rot: 0, layer: 'object' };
const PATCH = { rooms: [{ ...ROOM, placed: [PLACED] }] };

function setup(source: 'storage' | 'bag' = 'storage', home = true) {
    const collections = {
        pmdHome: new FakeCollection<Record<string, unknown>>('id', home
            ? [{ id: 'main', tier: 1, rooms: [ROOM], visibility: 'private' }] : []),
        pmdStorage: new FakeCollection('itemId', source === 'storage'
            ? [{ itemId: 'lamp', qty: 1, lockedQty: 2 }] : []),
        pmdBag: new FakeCollection('itemId', source === 'bag'
            ? [{ itemId: 'lamp', qty: 2, stickyQty: 1 }] : []),
    };
    TestBed.configureTestingModule({ providers: [
        { provide: DatabaseService, useValue: { collections: async () => collections } },
    ] });
    return {
        save: TestBed.inject(SaveService), collections,
        snapshot: () => structuredClone(Object.fromEntries(
            Object.entries(collections).map(([key, collection]) => [key, collection.rows]),
        )),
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
        expect((await reload).rooms).toEqual([ROOM, { id: 'yard', w: 5, h: 5, placed: [] }]);
    });
});
