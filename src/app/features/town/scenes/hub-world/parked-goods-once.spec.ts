import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The scene modules pull in EventBus, which wraps a Phaser emitter, so the
// package comes from the ONE shared factory (`src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import { bagLimitFor } from '../../../../shared/config/bag-limits.config';
import {
    pmdBagSchema,
    pmdHomeSchema,
    pmdLocalSchema,
    pmdProfileSchema,
    pmdRunStateSchema,
    pmdStorageSchema,
} from '../../../../core/services/database/database.schema';
import { DatabaseService, type PmdRunState } from '../../../../core/services/database/database.service';
import { validatedSaveStorage } from '../../../../core/services/database/save-validation';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { PendingGrantStore } from '../../../../core/services/grant/pending-grant.store';
import { SaveService } from '../../../../core/services/save/save.service';
import { parkedRunItemsFlag, parkedRunMoneyFlag } from '../../../../core/services/save/suspended-runs';
import { useBagLimits } from '../../../../../testing/bag-limits-switch';
import { DungeonScene } from '../../../dungeon/scenes/dungeon.scene';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';
import { HubWorldScene } from './hub-world.scene';

/**
 * A parked run's Poké and bag come home once. Every way a parked row ends
 * hands both back and then deletes the row, and a delete that failed left
 * the row to be ended again, and paid again. Each now leaves a receipt
 * (`SaveService.creditParkedRunMoney`, `SaveService.returnParkedItems`).
 *
 * Driven through the real scene methods, over the real `SaveService` and
 * `DatabaseService` on an in-memory save.
 */

addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
const identity = (version: number) =>
    Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (d: unknown) => d]));

const DUNGEON = DUNGEON_REGISTRY[0];
const WALLET = 200;
const FOUND = 120;
const DELETE_FAILED = new Error('delete refused');

async function harness() {
    opened = await createRxDatabase({
        name: `parked_goods_${randomToken(10)}`,
        storage: validatedSaveStorage(getRxStorageMemory()),
        multiInstance: false,
    });
    await opened.addCollections({
        pmdProfile: { schema: pmdProfileSchema, migrationStrategies: identity(pmdProfileSchema.version) },
        pmdBag: { schema: pmdBagSchema, migrationStrategies: identity(pmdBagSchema.version) },
        pmdStorage: { schema: pmdStorageSchema, migrationStrategies: identity(pmdStorageSchema.version) },
        pmdHome: { schema: pmdHomeSchema, migrationStrategies: identity(pmdHomeSchema.version) },
        pmdLocal: { schema: pmdLocalSchema, migrationStrategies: identity(pmdLocalSchema.version) },
        pmdRunState: { schema: pmdRunStateSchema, migrationStrategies: identity(pmdRunStateSchema.version) },
    });
    const db = Object.assign(Object.create(DatabaseService.prototype), {
        database: opened,
        ready: Promise.resolve(),
        saveEpoch: signal(0),
        saveOperations: Promise.resolve(),
    }) as DatabaseService;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db }] });
    const save = TestBed.inject(SaveService);
    await save.updateProfile({ money: WALLET, storyFlags: {} });

    /** Park a run the way a quicksave does, and read its row back. */
    const park = async (runSeed = 7, money = FOUND, inventory: PmdRunState['inventory'] = []): Promise<PmdRunState> => {
        await db.saveRunState({
            dungeonId: DUNGEON.id, runSeed, floorNumber: 3, belly: 80, inventory, status: 'active', money,
        });
        return (await db.getRunState(DUNGEON.id))!;
    };
    const confirm = vi.fn(async (_prompt: { note?: string }) => true);
    const endedFromTown = vi.fn();
    const partyRun: RunStartPayload = { dungeonId: DUNGEON.id, runSeed: 4242, runId: 'party-run' };
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        bagExtras: { moveOnSetOut: async () => undefined },
        db,
        save,
        run: TestBed.inject(DungeonRunService),
        dialogService: { confirm },
        closeGateUi: vi.fn(),
        signalCarriedRescues: vi.fn(),
        changeScene: vi.fn(async () => undefined),
        runDisplayName: (id: string) => id,
        storyText: (key: string) => key,
        runNotes: { endedFromTown },
    });
    const reports: unknown[] = [];
    const dungeon = Object.assign(Object.create(DungeonScene.prototype) as object, {
        db,
        saveService: save,
        crashReports: { reportRejection: () => (error: unknown) => { reports.push(error); } },
        run: {
            hasResume: () => false, isActive: () => true, isDojo: () => false, isPit: () => false, raidWeekKey: () => null,
            dungeon: () => DUNGEON, runSeed: () => 99, isFollowingParty: () => false,
        },
    });
    const call = (proto: object, self: object, name: string, ...args: unknown[]) =>
        (proto as Record<string, (...args: unknown[]) => Promise<unknown>>)[name].call(self, ...args);

    return {
        db,
        save,
        park,
        reports,
        money: async () => (await save.getProfile()).money,
        grants: TestBed.inject(PendingGrantStore),
        /** Every copy at home, by place. */
        goods: async () => ({
            bag: Object.fromEntries((await save.getBag()).map(row => [row.itemId, row.qty])),
            storage: Object.fromEntries((await save.getStorage()).map(row => [row.itemId, row.qty + row.lockedQty])),
        }),
        /** The most of an item storage has room for now. */
        room: (itemId: string) => save['storageRoom'](itemId),
        /** Receipts still on an item row. */
        receipts: async () => {
            const { pmdBag, pmdStorage } = await db.collections();
            const docs = [...await pmdBag.find().exec(), ...await pmdStorage.find().exec()];
            return docs.flatMap(doc => Object.keys(doc.tutorialSkipReceipts ?? {}));
        },
        parked: () => db.getRunState(DUNGEON.id),
        failNextDelete: () => vi.spyOn(db, 'clearRunState').mockRejectedValueOnce(DELETE_FAILED),
        /** Abandon on the expedition board, and a raid from a past week. */
        retire: (state: PmdRunState) => call(HubWorldScene.prototype, hub, 'retireParkedRun', state),
        /** Following the party's run in the same dungeon, over the row on disk. */
        follow: (_state?: PmdRunState) => call(HubWorldScene.prototype, hub, 'followPartyRun', partyRun),
        confirm,
        /** What the player numbers hear of a run ended here (`RunNotes`). */
        endedFromTown,
        /** A row that cannot be resumed. */
        returnUnresumable: (state: PmdRunState) =>
            call(HubWorldScene.prototype, hub, 'returnUnresumableRun', state, 'unknown-dungeon'),
        /** A fresh entry over another run's row, which reports a failure rather than throwing. */
        replace: () => call(DungeonScene.prototype, dungeon, 'guardSavedRun'),
    };
}

afterEach(async () => {
    vi.restoreAllMocks();
    if (opened && !opened.closed) await opened.remove();
    opened = undefined;
});

describe("a parked run's Poké comes home once", () => {
    const ENDINGS = [
        ['abandoned from the board', 'retire'],
        ['that cannot be resumed', 'returnUnresumable'],
        ['left to follow the party', 'follow'],
    ] as const;

    it.each(ENDINGS)('a run %s is credited once, with its receipt, and its row goes', async (_name, end) => {
        const h = await harness();
        const state = await h.park();

        await h[end](state);

        const profile = await h.save.getProfile();
        expect(profile.money).toBe(WALLET + FOUND);
        expect(profile.storyFlags).toEqual({ [parkedRunMoneyFlag(state)]: true });
        expect(await h.parked()).toBeNull();
    });

    it('a run its player ended is told to the player numbers, one that could not come back is not', async () => {
        const h = await harness();
        await h.retire(await h.park(11));
        expect(h.endedFromTown.mock.calls).toEqual([[DUNGEON.id, 11]]);
        await h.returnUnresumable(await h.park(12));
        expect(h.endedFromTown).toHaveBeenCalledOnce();
    });

    it.each(ENDINGS)('a run %s whose delete failed credits nothing on the retry', async (_name, end) => {
        const h = await harness();
        const state = await h.park();
        h.failNextDelete();

        await expect(h[end](state)).rejects.toBe(DELETE_FAILED);
        expect(await h.money()).toBe(WALLET + FOUND);

        // The row is still there, and the next square entry reads it again
        await h[end]((await h.parked())!);
        expect(await h.money()).toBe(WALLET + FOUND);
        expect(await h.parked()).toBeNull();
    });

    it('a replaced run is credited once, whichever way it ends next', async () => {
        const h = await harness();
        await h.park();

        h.failNextDelete();
        await h.replace();
        expect(h.reports).toEqual([DELETE_FAILED]);
        expect(await h.money()).toBe(WALLET + FOUND);

        // Abandoned from the board, whose delete fails too, then replaced again
        h.failNextDelete();
        await expect(h.retire((await h.parked())!)).rejects.toBe(DELETE_FAILED);
        await h.replace();
        expect(h.reports).toEqual([DELETE_FAILED]);
        expect(await h.money()).toBe(WALLET + FOUND);
        expect(await h.parked()).toBeNull();
    });

    it('the retry still says the Poké is in the wallet: the first pass threw before it could', async () => {
        const h = await harness();
        const state = await h.park();
        h.failNextDelete();
        await expect(h.returnUnresumable(state)).rejects.toBe(DELETE_FAILED);

        expect(await h.returnUnresumable(state)).toEqual([
            'story.hub.parked.retired.unknown',
            'story.hub.parked.retired.money',
        ]);
    });

    it('a later run parked in the same dungeon on the same seed is paid its own Poké', async () => {
        const h = await harness();
        const first = await h.park();
        await h.retire(first);
        await vi.waitFor(() => expect(new Date().toISOString()).not.toBe(first.updatedAt));

        await h.retire(await h.park(first.runSeed, 30));
        expect(await h.money()).toBe(WALLET + FOUND + 30);
    });

    it('the follow prompt mentions the Poké, and only when there is some', async () => {
        const h = await harness();
        await h.park();
        await h.follow();
        expect(h.confirm.mock.lastCall![0].note).toBe('story.hub.party.parked.money');

        await h.park(8, 0);
        await h.follow();
        expect(h.confirm).toHaveBeenCalledTimes(2);
        expect(h.confirm.mock.lastCall![0]).not.toHaveProperty('note');
    });

    it('staying behind credits nothing and keeps the row', async () => {
        const h = await harness();
        await h.park();
        h.confirm.mockResolvedValueOnce(false);

        expect(await h.follow()).toBe('stayed');
        expect(await h.money()).toBe(WALLET);
        expect(await h.parked()).not.toBeNull();
    });

    it('a run that found no Poké leaves the profile alone', async () => {
        const h = await harness();
        const before = await h.save.getProfile();
        await h.retire(await h.park(7, 0));
        expect(await h.save.getProfile()).toEqual(before);
        expect(await h.parked()).toBeNull();
    });
});

describe("a parked run's bag comes home once", () => {
    /** Two stacks of one item and a stuck copy. */
    const BAG: PmdRunState['inventory'] = [
        { itemKey: 'oran_berry', count: 4 },
        { itemKey: 'reviver_seed', count: 1, sticky: true },
        { itemKey: 'oran_berry', count: 2 },
    ];
    const ALL = { oran_berry: 6, reviver_seed: 1 };
    const ENDINGS = [
        ['abandoned from the board', 'retire', { bag: {}, storage: ALL }],
        ['that cannot be resumed', 'returnUnresumable', { bag: ALL, storage: {} }],
        ['left to follow the party', 'follow', { bag: {}, storage: ALL }],
    ] as const;

    it.each(ENDINGS)('a run %s brings every item home, stuck copies free, and its row goes', async (_name, end, home) => {
        const h = await harness();
        const state = await h.park(7, FOUND, BAG);

        await h[end](state);

        expect(await h.goods()).toEqual(home);
        expect((await h.save.getBag()).every(row => row.stickyQty === 0)).toBe(true);
        expect(await h.receipts()).toEqual([]);
        expect((await h.save.getProfile()).storyFlags).toEqual({
            [parkedRunItemsFlag(state)]: true,
            [parkedRunMoneyFlag(state)]: true,
        });
        expect(await h.parked()).toBeNull();
    });

    it.each(ENDINGS)('a run %s whose delete failed adds nothing on the retry', async (_name, end, home) => {
        const h = await harness();
        const state = await h.park(7, FOUND, BAG);
        h.failNextDelete();
        await expect(h[end](state)).rejects.toBe(DELETE_FAILED);
        expect(await h.goods()).toEqual(home);

        await h[end]((await h.parked())!);
        expect(await h.goods()).toEqual(home);
        expect(await h.parked()).toBeNull();
    });

    it('copies spent before the retry are not handed out again', async () => {
        const h = await harness();
        const state = await h.park(7, FOUND, BAG);
        h.failNextDelete();
        await expect(h.returnUnresumable(state)).rejects.toBe(DELETE_FAILED);
        await h.save.removeFromBag('oran_berry', 6);

        await h.returnUnresumable(state);
        expect(await h.goods()).toEqual({ bag: { reviver_seed: 1 }, storage: {} });
    });

    it('a replaced run brings its bag home once, whichever way it ends next', async () => {
        const h = await harness();
        await h.park(7, FOUND, BAG);
        h.failNextDelete();
        await h.replace();
        expect(h.reports).toEqual([DELETE_FAILED]);

        h.failNextDelete();
        await expect(h.retire((await h.parked())!)).rejects.toBe(DELETE_FAILED);
        await h.returnUnresumable((await h.parked())!);
        expect(await h.goods()).toEqual({ bag: ALL, storage: {} });
        expect(await h.parked()).toBeNull();
    });

    it.each(ENDINGS)('a run %s that stopped part way through the bag goes on from there', async (_name, end, home) => {
        const h = await harness();
        const state = await h.park(7, FOUND, BAG);
        const stopped = new Error('write refused');
        const { pmdBag, pmdStorage } = await h.db.collections();
        const target = end === 'returnUnresumable' ? pmdBag : pmdStorage;
        const insert = target.insert.bind(target);
        const refuse = vi.spyOn(target, 'insert').mockImplementation(async row => {
            if ('itemId' in row && row.itemId === 'reviver_seed') throw stopped;
            return insert(row);
        });
        await expect(h[end](state)).rejects.toBe(stopped);
        refuse.mockRestore();
        expect(await h.parked()).not.toBeNull();

        await h[end](state);
        expect(await h.goods()).toEqual(home);
        expect(await h.receipts()).toEqual([]);
        expect(await h.parked()).toBeNull();
    });

    describe('bag limits off', () => {
        useBagLimits(false);

        it('what neither the bag nor storage has room for is owed once', async () => {
            const h = await harness();
            const room = vi.spyOn(h.save, 'canAddToBag').mockResolvedValue(false);
            const qty = await h.room('oran_berry') + 1;
            const state = await h.park(7, 0, [{ itemKey: 'oran_berry', count: qty }]);
            h.failNextDelete();
            await expect(h.returnUnresumable(state)).rejects.toBe(DELETE_FAILED);

            // Room opens before the retry: the grant already owes these
            room.mockResolvedValue(true);
            await h.returnUnresumable(state);
            expect(await h.goods()).toEqual({ bag: {}, storage: {} });
            expect((await h.grants.queued()).map(grant => [grant.itemId, grant.qty])).toEqual([['oran_berry', qty]]);
        });
    });

    describe('with bag limits on (doc 104 §7)', () => {
        useBagLimits(true);

        /** Bands in every slot but one. */
        async function fillBag(h: Awaited<ReturnType<typeof harness>>): Promise<number> {
            const taken = (await h.save.getBagCap()) - 1;
            await h.save.setBag([{ itemId: 'power_band', qty: taken }]);
            return taken;
        }

        it('one item divides between the bag and storage, and a stop between the two loses nothing', async () => {
            const h = await harness();
            const taken = await fillBag(h);
            const state = await h.park(7, FOUND, [{ itemKey: 'reviver_seed', count: 15 }]);
            const { pmdStorage } = await h.db.collections();
            const stopped = new Error('write refused');
            const refuse = vi.spyOn(pmdStorage, 'insert').mockRejectedValueOnce(stopped);
            await expect(h.returnUnresumable(state)).rejects.toBe(stopped);
            refuse.mockRestore();
            expect(await h.goods()).toEqual({ bag: { power_band: taken, reviver_seed: 10 }, storage: {} });

            await h.returnUnresumable(state);
            expect(await h.goods()).toEqual({ bag: { power_band: taken, reviver_seed: 10 }, storage: { reviver_seed: 5 } });
            expect(await h.receipts()).toEqual([]);
        });

        it('a grant, a purchase and a haul divide the same way on the real schemas', async () => {
            const h = await harness();
            const taken = await fillBag(h);
            const berries = bagLimitFor('oran_berry')!;
            const grants = TestBed.inject(ItemGrantService);
            expect(await grants.grant({ id: 'g', itemId: 'reviver_seed', qty: 15 })).toBe('storage');
            await h.save.removeFromBag('power_band', 1);
            expect(await h.save.deliverToBag('oran_berry', berries + 5)).toEqual({ toBag: berries, toStorage: 5, locked: 0 });
            await h.save.removeFromBag('power_band', 1);
            await h.save.returnLootToBag([{ itemId: 'escape_orb', qty: 4, stickyQty: 1 }], 'tiny-woods:7');
            expect(await h.goods()).toEqual({
                // The stuck Orb took the one slot that was free
                bag: { power_band: taken - 2, reviver_seed: 10, oran_berry: berries, escape_orb: 1 },
                storage: { reviver_seed: 5, oran_berry: 5, escape_orb: 3 },
            });
            expect(await h.receipts()).toEqual([]);
            expect(await h.grants.queued()).toEqual([]);
        });
    });

    it('banks past the storage limit into the locked bin, once', async () => {
        const h = await harness();
        const cap = await h.room('oran_berry');
        const state = await h.park(7, 0, [{ itemKey: 'oran_berry', count: cap + 5 }]);
        h.failNextDelete();
        await expect(h.retire(state)).rejects.toBe(DELETE_FAILED);

        await h.retire(state);
        expect(await h.save.getStorage()).toEqual([{ itemId: 'oran_berry', qty: cap, lockedQty: 5 }]);
    });

    it('a later run parked in the same dungeon on the same seed brings its own bag home', async () => {
        const h = await harness();
        const first = await h.park(7, 0, BAG);
        await h.retire(first);
        await vi.waitFor(() => expect(new Date().toISOString()).not.toBe(first.updatedAt));

        await h.retire(await h.park(first.runSeed, 0, BAG));
        expect(await h.goods()).toEqual({ bag: {}, storage: { oran_berry: 12, reviver_seed: 2 } });
    });
});
