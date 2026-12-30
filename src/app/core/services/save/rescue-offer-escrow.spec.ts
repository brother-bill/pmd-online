import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TREASURE_HUNT_BOX_ID, type Mission } from '@singularity/pmd-contracts';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { validatedSaveStorage } from '../database/save-validation';
import { SaveService } from './save.service';
import { DatabaseService, type PmdRunState } from '../database/database.service';
import { pmdBagSchema, pmdMissionSchema, pmdProfileSchema, pmdRunStateSchema, pmdStorageSchema } from '../database/database.schema';
import { RescueOfferEscrowService, bagOfferOptions, rescueOfferDebitReceipt, takeOneFromBag } from './rescue-offer-escrow.service';

addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
const migration = (version: number) => Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (d: unknown) => d]));

/** A frozen SOS: four Oran Berries and two Reviver Seeds in the bag, nothing offered. */
const snapshot = {
    dungeonId: 'tiny-woods', runSeed: 42, floorNumber: 3, belly: 50,
    inventory: [{ itemKey: 'oran_berry', count: 4 }, { itemKey: 'reviver_seed', count: 2 }],
    rescueRewardItem: null, rescueJobId: 7, status: 'awaiting-rescue' as const,
};

async function harness(storage: Record<string, number> = { max_elixir: 2 }) {
    const rx = getRxStorageMemory();
    const name = `offer_${randomToken(10)}`;
    async function boot() {
        opened = await createRxDatabase({ name, storage: validatedSaveStorage(rx), multiInstance: false });
        await opened.addCollections({
            pmdProfile: { schema: pmdProfileSchema, migrationStrategies: migration(pmdProfileSchema.version) },
            pmdBag: { schema: pmdBagSchema, migrationStrategies: migration(pmdBagSchema.version) },
            pmdStorage: { schema: pmdStorageSchema, migrationStrategies: migration(pmdStorageSchema.version) },
            pmdMissions: { schema: pmdMissionSchema, migrationStrategies: migration(pmdMissionSchema.version) },
            pmdRunState: { schema: pmdRunStateSchema, migrationStrategies: migration(pmdRunStateSchema.version) },
        });
        const db = Object.assign(Object.create(DatabaseService.prototype), {
            database: opened, ready: Promise.resolve(), saveEpoch: signal(0), saveOperations: Promise.resolve(),
        }) as DatabaseService;
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db }] });
        const save = TestBed.inject(SaveService);
        vi.spyOn(save, 'getStorageCaps').mockResolvedValue({ kangaskhan: 64, home: 64, materials: 64, exclusive: 64 });
        return { db, save, escrow: TestBed.inject(RescueOfferEscrowService) };
    }
    const h = await boot();
    await h.save.updateProfile({ money: 200, storyFlags: {} });
    const collections = await h.db.collections();
    for (const [itemId, qty] of Object.entries(storage)) await collections.pmdStorage.insert({ itemId, qty });
    await h.db.saveRunState(snapshot);
    const frozen = (await h.db.getRunState())!;
    return { ...h, frozen, reload: async () => { await opened!.close(); return boot(); } };
}

/** Every copy of every item, wherever it is: storage (usable + locked), the frozen bag, the escrow. */
async function holdings(db: DatabaseService) {
    const collections = await db.collections();
    const total = new Map<string, number>();
    const add = (id: string, n: number) => total.set(id, (total.get(id) ?? 0) + n);
    for (const row of await collections.pmdStorage.find().exec()) add(row.itemId, row.qty + (row.lockedQty ?? 0));
    const run = await db.getRunState();
    for (const stack of run?.inventory ?? []) add(stack.itemKey, stack.count);
    if (run?.rescueRewardItem) add(run.rescueRewardItem, 1);
    return Object.fromEntries([...total].filter(([, n]) => n > 0).sort());
}

async function receipts(db: DatabaseService): Promise<string[]> {
    const collections = await db.collections();
    return (await collections.pmdStorage.find().exec())
        .flatMap(row => Object.keys(row.collapseReceipts ?? {}).filter(key => key.startsWith('rescue-offer:')));
}

const always = () => true;
const START = { max_elixir: 2, oran_berry: 4, reviver_seed: 2 };

afterEach(async () => { if (opened && !opened.closed) await opened.remove(); opened = undefined; });

describe('the bag helpers', () => {
    it('takes one unstuck copy, dropping an emptied stack', () => {
        const bag = [{ itemKey: 'oran_berry', count: 1, sticky: true }, { itemKey: 'oran_berry', count: 1 }];
        expect(takeOneFromBag(bag, 'oran_berry')).toEqual([{ itemKey: 'oran_berry', count: 1, sticky: true }]);
        expect(takeOneFromBag([{ itemKey: 'oran_berry', count: 2, sticky: true }], 'oran_berry')).toBeNull();
    });

    it('offers giftable, unstuck copies only, one option per item', () => {
        expect(bagOfferOptions([
            { itemKey: 'oran_berry', count: 2 }, { itemKey: 'oran_berry', count: 3 },
            { itemKey: 'reviver_seed', count: 1, sticky: true }, { itemKey: 'not_an_item', count: 1 },
        ])).toEqual([{ itemId: 'oran_berry', from: 'bag', count: 5 }]);
    });
});

describe('the SOS offer escrow', () => {
    it('lists the frozen bag first, then storage', async () => {
        const h = await harness();
        expect(await h.escrow.options(h.frozen.inventory)).toEqual([
            { itemId: 'oran_berry', from: 'bag', count: 4 },
            { itemId: 'reviver_seed', from: 'bag', count: 2 },
            { itemId: 'max_elixir', from: 'storage', count: 2 },
        ]);
    });

    it('escrows one copy from the bag in the run itself', async () => {
        const h = await harness();
        expect(await h.escrow.setOffer(h.frozen, { itemId: 'reviver_seed', from: 'bag' }, always)).toBe('offered');
        const run = (await h.db.getRunState())!;
        expect(run.rescueRewardItem).toBe('reviver_seed');
        expect(run.inventory).toEqual([{ itemKey: 'oran_berry', count: 4 }, { itemKey: 'reviver_seed', count: 1 }]);
        expect(await holdings(h.db)).toEqual(START);
        expect(await receipts(h.db)).toEqual([]);
    });

    it('escrows one copy from storage, leaving no receipt behind', async () => {
        const h = await harness();
        expect(await h.escrow.setOffer(h.frozen, { itemId: 'max_elixir', from: 'storage' }, always)).toBe('offered');
        expect((await h.db.getRunState())!.rescueRewardItem).toBe('max_elixir');
        expect((await h.save.getStorage()).find(row => row.itemId === 'max_elixir')?.qty).toBe(1);
        expect(await holdings(h.db)).toEqual(START);
        expect(await receipts(h.db)).toEqual([]);
    });

    it('changes the offer, the old one going back to storage', async () => {
        const h = await harness();
        await h.escrow.setOffer(h.frozen, { itemId: 'reviver_seed', from: 'bag' }, always);
        expect(await h.escrow.setOffer(h.frozen, { itemId: 'max_elixir', from: 'storage' }, always)).toBe('offered');
        const run = (await h.db.getRunState())!;
        expect(run.rescueRewardItem).toBe('max_elixir');
        expect((await h.save.getStorage()).map(row => [row.itemId, row.qty])).toEqual(
            expect.arrayContaining([['max_elixir', 1], ['reviver_seed', 1]]));
        expect(await holdings(h.db)).toEqual(START);
    });

    it('takes the offer back to storage when the player withdraws it', async () => {
        const h = await harness();
        await h.escrow.setOffer(h.frozen, { itemId: 'oran_berry', from: 'bag' }, always);
        expect(await h.escrow.setOffer(h.frozen, null, always)).toBe('offered');
        expect((await h.db.getRunState())!.rescueRewardItem).toBeNull();
        expect((await h.save.getStorage()).find(row => row.itemId === 'oran_berry')?.qty).toBe(1);
        expect(await holdings(h.db)).toEqual(START);
    });

    it('refuses what it cannot escrow, and moves nothing', async () => {
        const h = await harness();
        expect(await h.escrow.setOffer(h.frozen, { itemId: 'joy_seed', from: 'bag' }, always)).toBe('not-owned');
        expect(await h.escrow.setOffer(h.frozen, { itemId: 'joy_seed', from: 'storage' }, always)).toBe('not-owned');
        expect(await h.escrow.setOffer(h.frozen, { itemId: 'no_such_item', from: 'bag' }, always)).toBe('not-giftable');
        expect(await h.escrow.setOffer(h.frozen, null, always)).toBe('unchanged');
        expect(await h.escrow.setOffer({ ...h.frozen, collapseSettlementId: 'another' }, { itemId: 'oran_berry', from: 'bag' }, always)).toBe('no-sos');
        expect(await h.escrow.setOffer(h.frozen, { itemId: 'oran_berry', from: 'bag' }, () => false)).toBe('lost-save');
        expect(await holdings(h.db)).toEqual(START);
        expect((await h.db.getRunState())!.rescueRewardItem).toBeNull();
    });

    it("never offers a treasure hunt client's box, nor the player's own: no trade takes a box (doc 100 §4.8)", async () => {
        const h = await harness();
        const mission: Mission = {
            id: 'daily-hunt', kind: 'daily', type: 'find-item', variant: 'treasure-hunt', dungeonId: snapshot.dungeonId,
            targetFloor: 3, client: 'Pichu', target: TREASURE_HUNT_BOX_ID, difficulty: 1, reward: { money: 100, rp: 10 },
        };
        const { pmdMissions } = await h.db.collections();
        await pmdMissions.insert({
            id: mission.id, boardDate: '2026-12-22', missionJson: mission as unknown as Record<string, unknown>,
            status: 'accepted', progress: { found: true }, acceptedAt: '2026-12-22T08:00:00.000Z',
        });
        const box = { itemKey: TREASURE_HUNT_BOX_ID, count: 1 };
        const offerWith = async (inventory: PmdRunState['inventory']) => {
            await h.db.saveRunState({ ...snapshot, inventory });
            const result = await h.escrow.setOffer((await h.db.getRunState())!, { itemId: TREASURE_HUNT_BOX_ID, from: 'bag' }, always);
            return { result, left: (await h.db.getRunState())!.inventory.length };
        };
        expect(await offerWith([box])).toEqual({ result: 'not-giftable', left: 1 });
        expect(await offerWith([box, { ...box }])).toEqual({ result: 'not-giftable', left: 2 });
        // The job given up: what is left in the bag is the player's.
        await (await pmdMissions.findOne(mission.id).exec())!.remove();
        expect(await offerWith([box])).toEqual({ result: 'not-giftable', left: 1 });
    });

    it('takes one copy however many times the same offer is sent at once', async () => {
        const h = await harness();
        const choice = { itemId: 'max_elixir', from: 'storage' as const };
        const results = await Promise.all([1, 2, 3].map(() => h.escrow.setOffer(h.frozen, choice, always)));
        expect(results.sort()).toEqual(['offered', 'unchanged', 'unchanged']);
        expect((await h.save.getStorage()).find(row => row.itemId === 'max_elixir')?.qty).toBe(1);
        expect(await holdings(h.db)).toEqual(START);
    });

    it('is the rescuer\'s on success: a rescued run resumes without it', async () => {
        const h = await harness();
        await h.escrow.setOffer(h.frozen, { itemId: 'reviver_seed', from: 'bag' }, always);
        // The hub's Accept & return resumes from the frozen bag and the
        // next floor's quicksave replaces the row; nothing reads the escrow.
        const run = (await h.db.getRunState())!;
        await h.db.saveRunState({ ...run, status: 'active', rescueJobId: null, rescueRewardItem: undefined });
        expect(await holdings(h.db)).toEqual({ ...START, reviver_seed: 1 });
    });

    it.each(['expired', 'withdrawn', 'given up'])('comes back whole when the SOS is %s', async () => {
        const h = await harness();
        await h.escrow.setOffer(h.frozen, { itemId: 'max_elixir', from: 'storage' }, always);
        expect(await h.save.settleFrozenCollapse((await h.db.getRunState())!, always)).toBe(true);
        const stored = Object.fromEntries((await h.save.getStorage()).map(row => [row.itemId, row.qty + row.lockedQty]));
        // The offer whole; the bag through the collapse cut (half).
        expect(stored).toEqual({ max_elixir: 2, oran_berry: 2, reviver_seed: 1 });
        expect(await h.db.getRunState()).toBeNull();
        // A second settlement finds nothing to return.
        expect(await h.save.settleFrozenCollapse(h.frozen, always)).toBe(false);
        expect(Object.fromEntries((await h.save.getStorage()).map(row => [row.itemId, row.qty + row.lockedQty]))).toEqual(stored);
    });

    // A reload can land between any two writes. The save is cut off after
    // the n-th ownership check (every later write is refused, as a closed
    // tab's would be), then reopened: whatever it finds, no copy is made or
    // lost, the offer is one of the two, and no receipt survives the next
    // visit.
    it.each(Array.from({ length: 24 }, (_, i) => i + 1))('loses and makes nothing when the tab closes after check %i', async cut => {
        const h = await harness();
        await h.escrow.setOffer(h.frozen, { itemId: 'reviver_seed', from: 'bag' }, always);
        let checks = 0;
        await h.escrow.setOffer(h.frozen, { itemId: 'max_elixir', from: 'storage' }, () => ++checks <= cut);
        const next = await h.reload();
        await next.escrow.reconcile(always);
        expect(await holdings(next.db)).toEqual(START);
        expect(await receipts(next.db)).toEqual([]);
        expect(['reviver_seed', 'max_elixir']).toContain((await next.db.getRunState())!.rescueRewardItem);
        // …and the escrow still settles whole after it.
        expect(await next.save.settleFrozenCollapse((await next.db.getRunState())!, always)).toBe(true);
        const stored = Object.fromEntries((await next.save.getStorage()).map(row => [row.itemId, row.qty + row.lockedQty]));
        // Both elixirs and the escrowed seed, whichever was the offer; the
        // bag's other seed goes to the collapse cut (half of one).
        expect(stored['max_elixir'] + stored['reviver_seed']).toBe(3);
    });

    it('finishes a debit left by a crash before the run took it, refunding it', async () => {
        const h = await harness();
        const collections = await h.db.collections();
        const row = (await collections.pmdStorage.findOne('max_elixir').exec())!;
        await row.incrementalPatch({ qty: 1, collapseReceipts: { [rescueOfferDebitReceipt(h.frozen.collapseSettlementId!)]: true } });
        const next = await h.reload();
        // The settlement reconciles before it reads the escrow.
        expect(await next.save.settleFrozenCollapse((await next.db.getRunState())!, always)).toBe(true);
        expect((await next.save.getStorage()).find(r => r.itemId === 'max_elixir')?.qty).toBe(2);
        expect(await receipts(next.db)).toEqual([]);
    });

    it('clears, without a credit, a receipt whose SOS is gone', async () => {
        const h = await harness();
        const collections = await h.db.collections();
        const row = (await collections.pmdStorage.findOne('max_elixir').exec())!;
        await row.incrementalPatch({ collapseReceipts: { [rescueOfferDebitReceipt('long-gone')]: true } });
        await h.escrow.reconcile(always);
        expect((await h.save.getStorage()).find(r => r.itemId === 'max_elixir')?.qty).toBe(2);
        expect(await receipts(h.db)).toEqual([]);
    });
});

describe('the escrow around a frozen run snapshot', () => {
    it('reads the row it was given, not a stale copy', async () => {
        const h = await harness();
        const stale: PmdRunState = { ...h.frozen, rescueRewardItem: 'oran_berry' };
        expect(await h.escrow.setOffer(stale, { itemId: 'oran_berry', from: 'bag' }, always)).toBe('offered');
        expect(await holdings(h.db)).toEqual(START);
    });
});
