import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DatabaseService } from '../../../core/services/database/database.service';
import { FakeCollection, withFakeLocal } from '../../../core/services/database/database.testing';
import { LoggerService } from '../../../core/services/logger/logger.service';
import { SaveService } from '../../../core/services/save/save.service';
import { FurnitureTransferRecovery } from './furniture-transfer.recovery';

/**
 * The durable half of doc 22 §5.4, end to end: the real SaveService writing
 * real transfer rows through the real journal, and the real recovery reading
 * them back. Mocking either side would prove nothing — the claim under test
 * is precisely that two collections that disagree can be made to agree
 * again, and that only holds if both are actually written.
 */

const ROOM = { id: 'main', w: 8, h: 6, placed: [] as Record<string, unknown>[] };
const PLACED = { instanceId: 'lamp-1', furnitureId: 'lamp', x: 2, y: 2, rot: 0, layer: 'object' };
/** The layout WITH the lamp down — what a place writes, a pick-up undoes. */
const WITH_LAMP = [{ ...ROOM, placed: [PLACED] }];

function setup(seed: {
    rooms?: Record<string, unknown>[];
    storage?: Record<string, unknown>[];
    bag?: Record<string, unknown>[];
    transfers?: Record<string, unknown>[];
} = {}) {
    const collections = withFakeLocal({
        pmdHome: new FakeCollection<Record<string, unknown>>('id', [
            { id: 'main', tier: 1, rooms: seed.rooms ?? [ROOM], visibility: 'private' },
        ]),
        pmdStorage: new FakeCollection<Record<string, unknown>>('itemId', seed.storage ?? []),
        pmdBag: new FakeCollection<Record<string, unknown>>('itemId', seed.bag ?? []),
        pmdProfile: new FakeCollection<Record<string, unknown>>('id', [
            { id: 'main', teamName: 'Test', money: 0, rankPoints: 0, storyFlags: {}, updatedAt: '' },
        ]),
        pmdFurnitureTransfers: new FakeCollection<Record<string, unknown>>(
            'id', seed.transfers ?? []),
    });
    const database = Object.assign(Object.create(DatabaseService.prototype) as DatabaseService, {
        // Use the production ownership/replacement queue, including its real
        // initial generation, just like the shared SaveService DB fixture.
        saveOperations: Promise.resolve(),
        saveEpoch: signal(0),
        collections: async () => collections,
    });
    TestBed.configureTestingModule({ providers: [
        { provide: DatabaseService, useValue: database },
        { provide: LoggerService, useValue: { warn: vi.fn(), debug: vi.fn(), info: vi.fn() } },
    ] });
    return {
        collections,
        save: TestBed.inject(SaveService),
        recovery: TestBed.inject(FurnitureTransferRecovery),
        /** Every instance id the stored layout has down, across all rooms. */
        placed: () => (collections.pmdHome.rows[0]['rooms'] as { placed: { instanceId: string }[] }[])
            .flatMap(room => room.placed.map(item => item.instanceId)),
        owned: () => [...collections.pmdStorage.rows, ...collections.pmdBag.rows]
            .filter(row => row['itemId'] === 'lamp')
            .reduce((sum, row) =>
                sum + ((row['qty'] as number) ?? 0) + ((row['lockedQty'] as number) ?? 0), 0),
        rows: () => collections.pmdFurnitureTransfers.rows,
    };
}

/** An open row for a transfer that was interrupted, as the journal writes it. */
function openRow(direction: 'to-home' | 'to-inventory', expectOwned: number) {
    return {
        id: `furniture:${direction}:lamp-1`,
        itemId: 'lamp',
        direction,
        instanceId: 'lamp-1',
        expectOwned,
        status: 'open',
        createdAt: '2026-09-20T00:00:00.000Z',
    };
}

afterEach(() => TestBed.resetTestingModule());

describe('FurnitureTransferRecovery — the extra copy', () => {
    it('takes the copy an interrupted PLACE never debited', async () => {
        const { recovery, placed, owned, rows } = setup({
            rooms: WITH_LAMP,
            storage: [{ itemId: 'lamp', qty: 1, lockedQty: 0 }],
            transfers: [openRow('to-home', 0)],
        });
        expect(await recovery.recover()).toBe(1);
        expect(placed()).toEqual(['lamp-1']);
        expect(owned()).toBe(0);
        expect(rows()[0]).toMatchObject({ status: 'settled', outcome: 'debited' });
    });

    it('un-places the piece an interrupted PICK-UP already handed back', async () => {
        const { recovery, placed, owned, rows } = setup({
            rooms: WITH_LAMP,
            storage: [{ itemId: 'lamp', qty: 1, lockedQty: 0 }],
            transfers: [openRow('to-inventory', 1)],
        });
        expect(await recovery.recover()).toBe(1);
        expect(placed()).toEqual([]);
        expect(owned()).toBe(1);
        expect(rows()[0]).toMatchObject({ status: 'settled', outcome: 'unplaced' });
    });

    it('debits the bag when the storeroom has none — a piece just bought', async () => {
        const { recovery, collections, rows } = setup({
            rooms: WITH_LAMP,
            bag: [{ itemId: 'lamp', qty: 1 }],
            transfers: [openRow('to-home', 0)],
        });
        expect(await recovery.recover()).toBe(1);
        expect(collections.pmdBag.rows).toEqual([]);
        expect(rows()[0]).toMatchObject({ outcome: 'debited' });
    });

    it('un-places instead when every remaining copy is stuck', async () => {
        // A stuck pile cannot be spent (doc 30 §1.4), so the debit has no
        // copy to take. Undoing the transfer is the other way to stop the
        // piece existing twice, and it is better than leaving it.
        const { recovery, placed, owned, rows } = setup({
            rooms: WITH_LAMP,
            bag: [{ itemId: 'lamp', qty: 1, stickyQty: 1 }],
            transfers: [openRow('to-home', 0)],
        });
        expect(await recovery.recover()).toBe(1);
        expect(placed()).toEqual([]);
        expect(owned()).toBe(1);
        expect(rows()[0]).toMatchObject({ outcome: 'unplaced' });
    });
});

describe('FurnitureTransferRecovery — the piece that reached nobody', () => {
    it('hands back a piece that left the room and never arrived', async () => {
        const { recovery, owned, rows } = setup({
            rooms: [ROOM],
            transfers: [openRow('to-inventory', 1)],
        });
        expect(await recovery.recover()).toBe(1);
        expect(owned()).toBe(1);
        expect(rows()[0]).toMatchObject({ outcome: 'credited' });
    });
});

describe('FurnitureTransferRecovery — leaving a good save alone', () => {
    it('touches nothing when neither half of the transfer landed', async () => {
        const { recovery, placed, owned, rows } = setup({
            rooms: [ROOM],
            storage: [{ itemId: 'lamp', qty: 1, lockedQty: 0 }],
            transfers: [openRow('to-home', 0)],
        });
        expect(await recovery.recover()).toBe(0);
        expect(placed()).toEqual([]);
        expect(owned()).toBe(1);
        expect(rows()[0]).toMatchObject({ status: 'settled', outcome: 'rolled-back' });
    });

    it('touches nothing when both halves landed and only the settle was lost', async () => {
        const { recovery, placed, owned, rows } = setup({
            rooms: WITH_LAMP,
            transfers: [openRow('to-home', 0)],
        });
        expect(await recovery.recover()).toBe(0);
        expect(placed()).toEqual(['lamp-1']);
        expect(owned()).toBe(0);
        expect(rows()[0]).toMatchObject({ status: 'settled', outcome: 'completed' });
    });

    it('does nothing at all with an empty ledger, and never settles twice', async () => {
        const { recovery, rows } = setup({ transfers: [{ ...openRow('to-home', 0), status: 'settled', outcome: 'completed' }] });
        expect(await recovery.recover()).toBe(0);
        expect(rows()[0]).toMatchObject({ status: 'settled', outcome: 'completed' });
    });

    it.each<[string, Parameters<typeof setup>[0], 'consumeFromStorage' | 'bankToStorage' | 'removeHomePlacement', { placed: string[]; owned: number; outcome: string }]>([
        ['taking the extra copy', { rooms: WITH_LAMP, storage: [{ itemId: 'lamp', qty: 1, lockedQty: 0 }], transfers: [openRow('to-home', 0)] },
            'consumeFromStorage', { placed: ['lamp-1'], owned: 0, outcome: 'debited' }],
        ['handing the piece back', { rooms: [ROOM], transfers: [openRow('to-inventory', 1)] },
            'bankToStorage', { placed: [], owned: 1, outcome: 'credited' }],
        ['taking it out of the room', { rooms: WITH_LAMP, storage: [{ itemId: 'lamp', qty: 1, lockedQty: 0 }], transfers: [openRow('to-inventory', 1)] },
            'removeHomePlacement', { placed: [], owned: 1, outcome: 'unplaced' }],
    ])('a repair that failed %s stays open, and the next load finishes it once', async (_name, seed, step, done) => {
        const { recovery, save, placed, owned, rows } = setup(structuredClone(seed));
        const before = { placed: placed(), owned: owned() };
        vi.spyOn(save, step).mockRejectedValueOnce(new Error('The read failed'));
        expect(await recovery.recover()).toBe(0);
        expect(rows()[0]).toMatchObject({ status: 'open' });
        expect({ placed: placed(), owned: owned() }).toEqual(before);

        expect(await recovery.recover()).toBe(1);
        expect(rows()[0]).toMatchObject({ status: 'settled', outcome: done.outcome });
        expect({ placed: placed(), owned: owned() }).toEqual({ placed: done.placed, owned: done.owned });
        expect(await recovery.recover()).toBe(0);
        expect(owned()).toBe(done.owned);
    });

    it('survives a database it cannot read, so the home still opens', async () => {
        TestBed.configureTestingModule({ providers: [
            { provide: DatabaseService, useValue: {
                collections: async () => { throw new Error('IndexedDB missing'); },
            } },
            { provide: LoggerService, useValue: { warn: vi.fn(), debug: vi.fn(), info: vi.fn() } },
        ] });
        await expect(TestBed.inject(FurnitureTransferRecovery).recover()).resolves.toBe(0);
    });
});

describe('FurnitureTransferRecovery — the crash it was written for', () => {
    it('cleans up after a place whose rollback ALSO failed', async () => {
        // The ticket's case, reproduced rather than described: the debit
        // throws, and the compensating write that would undo the layout
        // throws too. Nothing is left to notice the extra copy — except the
        // row that was written before either of them.
        const { save, recovery, collections, placed, owned, rows } = setup({
            storage: [{ itemId: 'lamp', qty: 1, lockedQty: 0 }],
        });
        vi.spyOn(save, 'consumeFromStorage').mockRejectedValueOnce(new Error('tab closed'));
        const upsert = collections.pmdHome.upsert.bind(collections.pmdHome);
        vi.spyOn(collections.pmdHome, 'upsert')
            .mockImplementationOnce(upsert)
            .mockRejectedValueOnce(new Error('tab closed'));

        await expect(save.placeHomeItem('lamp', { rooms: WITH_LAMP })).rejects.toThrow('tab closed');
        // The save now holds the lamp twice — placed AND in the storeroom.
        expect(placed()).toEqual(['lamp-1']);
        expect(owned()).toBe(1);
        expect(rows()[0]).toMatchObject({ status: 'open', expectOwned: 0 });

        expect(await recovery.recover()).toBe(1);
        expect(placed()).toEqual(['lamp-1']);
        expect(owned()).toBe(0);
        expect(rows()[0]).toMatchObject({ status: 'settled', outcome: 'debited' });
    });

    it('cleans up after a pick-up that credited and then died', async () => {
        const { save, recovery, collections, placed, owned, rows } = setup({ rooms: WITH_LAMP });
        // The real editor calls this with the layout minus the piece; the
        // credit lands and the layout write is what dies.
        vi.spyOn(collections.pmdHome, 'upsert').mockRejectedValueOnce(new Error('tab closed'));
        await expect(save.takeHomeItem('lamp', { rooms: [ROOM] })).rejects.toThrow('tab closed');
        expect(placed()).toEqual(['lamp-1']);
        expect(owned()).toBe(1);

        expect(await recovery.recover()).toBe(1);
        expect(placed()).toEqual([]);
        expect(owned()).toBe(1);
        expect(rows()[0]).toMatchObject({ status: 'settled', outcome: 'unplaced' });
    });
});
