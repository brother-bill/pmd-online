import { afterEach, describe, expect, it, vi } from 'vitest';

// The scene module pulls in EventBus, which wraps a Phaser emitter, so the
// package comes from the ONE shared factory (`src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RANK_TIER_RP } from '@singularity/pmd-contracts';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';

import { DungeonScene } from './dungeon.scene';
import { restoredRunBag, stockRunBag } from './carry-bag';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { getStoryQuest, storyQuestToMission } from '../../story/config/story-quests';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { treasureBoxIdFrom } from '../../../shared/config/treasure-box.config';
import { deliveryItemsLeftHome } from '../../../shared/lib/mission-ledger/run-missions';
import { validatedSaveStorage } from '../../../core/services/database/save-validation';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService, type PmdRunState } from '../../../core/services/database/database.service';
import {
    pmdBagSchema,
    pmdProfileSchema,
    pmdRunStateSchema,
    pmdStorageSchema,
} from '../../../core/services/database/database.schema';

/**
 * A parked run's bag across a resume (player report 2026-12-03: "resuming a
 * run strips items taken from storage", and a deliver job's item had to be
 * in the bag before the run first started).
 *
 * Driven over the real pieces: `SaveService` on an in-memory save, the real
 * run store, the scene's own `quicksaveRun` writing the parked row, and the
 * first floor's bag step exactly as `DungeonScene.initTurnSystem` runs it:
 * `startDungeon`, `resumeRunState` with `restoredRunBag` on a resume, then
 * `stockRunBag`. What every test checks in the end is the same pair of
 * claims: the parked stacks come back exactly, and no copy is ever in two
 * places (home bag, storage, run bag or the parked row).
 */

const QUEST = getStoryQuest('beasts-north-wind')!;
const MISSION = storyQuestToMission(QUEST);
const SEED = QUEST.mission.target!;
const DUNGEON = DUNGEON_REGISTRY[0];

addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
const identity = (version: number) =>
    Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (d: unknown) => d]));

/** A save over in-memory RxDB (`item-lifecycle-claims.spec.ts`'s harness), and a fresh run store. */
async function harness(rankPoints = 0) {
    opened = await createRxDatabase({
        name: `resume_bag_${randomToken(10)}`,
        storage: validatedSaveStorage(getRxStorageMemory()),
        multiInstance: false,
    });
    await opened.addCollections({
        pmdProfile: { schema: pmdProfileSchema, migrationStrategies: identity(pmdProfileSchema.version) },
        pmdBag: { schema: pmdBagSchema, migrationStrategies: identity(pmdBagSchema.version) },
        pmdStorage: { schema: pmdStorageSchema, migrationStrategies: identity(pmdStorageSchema.version) },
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
    // The harness has no home row; the storage pools' arithmetic is not the subject.
    vi.spyOn(save, 'getStorageCaps').mockResolvedValue({ kangaskhan: 500, home: 500, materials: 500 });
    await save.updateProfile({ money: 100, rankPoints, storyFlags: {} });
    // A fresh root store, as after a page load: its cap is Normal's default.
    const store = TestBed.inject(DungeonTurnStore);

    /** Put items in storage the way a haul comes home. */
    const stock = async (items: Record<string, number>) => {
        for (const [itemId, qty] of Object.entries(items)) await save.bankToStorage(itemId, qty);
    };

    /** The first floor's bag step, as `initTurnSystem` runs it. */
    const enter = async (parked: PmdRunState | null) => {
        store.startDungeon(DUNGEON.id);
        if (parked) {
            store.resumeRunState(
                parked.floorNumber,
                parked.belly,
                restoredRunBag(parked.inventory),
                parked.turnCount ?? 0,
                parked.money ?? 0,
            );
        }
        await stockRunBag(save, store, true);
    };

    /** The scene's own quicksave over a stand-in: what a Rest or a floor start writes. */
    const park = async (): Promise<PmdRunState> => {
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            dungeonTurnStore: store,
            db,
            run: {
                runSeed: () => 123,
                restedBellyBonus: () => 0, expLadderScale: () => 0.4, expCatchUp: () => undefined,
                cafeMealOn: () => null,
                isTutorial: () => false,
                dungeon: () => DUNGEON,
                isPit: () => false,
                raidWeekKey: () => null,
            },
            dungeonState: { getLootedTiles: () => [], getTrapUses: () => ({}) },
            turnEngine: { getTurnsOnFloor: () => 0 },
            snapshotPartyVitals: () => [],
        });
        await (DungeonScene.prototype as unknown as { quicksaveRun(): Promise<void> }).quicksaveRun.call(scene);
        store.endDungeon();
        const row = await db.getRunState(DUNGEON.id);
        expect(row).not.toBeNull();
        return row!;
    };

    /** Every copy of an item, wherever it is: home bag, storage, the live run bag and the parked rows. */
    const total = async (itemId: string): Promise<number> => {
        const bag = (await save.getBag()).find(row => row.itemId === itemId)?.qty ?? 0;
        const stored = (await save.getStorage()).find(row => row.itemId === itemId);
        const run = store.dungeonActive()
            ? store.inventory().filter(i => i.itemKey === itemId).reduce((n, i) => n + i.count, 0)
            : 0;
        const parked = store.dungeonActive()
            ? 0
            : (await db.listRunStates())
                .flatMap(state => state.inventory)
                .filter(i => i.itemKey === itemId)
                .reduce((n, i) => n + i.count, 0);
        return bag + (stored?.qty ?? 0) + (stored?.lockedQty ?? 0) + run + parked;
    };

    const homeBag = async () => (await save.getBag()).map(({ itemId, qty }) => ({ itemId, qty }));

    /** What the scene reads after the carry to say where a delivery's item was left. */
    const home = async () => ({ bag: await save.getBag(), storage: await save.getStorage() });

    return { db, save, store, stock, enter, park, total, homeBag, home };
}

afterEach(async () => {
    vi.restoreAllMocks();
    if (opened && !opened.closed) await opened.remove();
    opened = undefined;
});

describe('a parked run resumes with its bag', () => {
    it('items taken from storage come back on a resume exactly as parked, and nothing goes back to storage', async () => {
        const h = await harness();
        await h.stock({ oran_berry: 10, reviver_seed: 2, power_band: 1 });
        await h.save.withdrawFromStorage('oran_berry', 5);
        await h.save.withdrawFromStorage('reviver_seed', 2);
        await h.save.withdrawFromStorage('power_band', 1);

        await h.enter(null);
        expect(await h.homeBag()).toEqual([]);
        // A stuck stack rides in the park too (doc 30 §1.4)
        h.store.makeInventorySlotSticky(h.store.inventory().findIndex(i => i.itemKey === 'reviver_seed'));
        const carried = h.store.inventory().map(i => ({ ...i }));

        const parked = await h.park();
        await h.enter(parked);

        expect(h.store.inventory()).toEqual(carried);
        expect(await h.homeBag()).toEqual([]);
        expect(await h.total('oran_berry')).toBe(10);
        expect(await h.total('reviver_seed')).toBe(2);
        expect(await h.total('power_band')).toBe(1);
        expect((await h.save.getStorage()).map(({ itemId, qty }) => ({ itemId, qty }))).toEqual([
            { itemId: 'oran_berry', qty: 5 },
        ]);
    });

    it('a Treasure Box keeps the foe that left it through storage, the run bag, a Rest and the way home (doc 88 EX-4d)', async () => {
        const h = await harness();
        const boxes = [treasureBoxIdFrom('pikachu'), treasureBoxIdFrom('mrmime'), 'treasure_box'];
        await h.stock(Object.fromEntries(boxes.map(id => [id, 1])));
        for (const id of boxes) expect(await h.save.withdrawFromStorage(id, 1), id).toBe(true);
        expect((await h.homeBag()).map(row => row.itemId).sort()).toEqual([...boxes].sort());

        await h.enter(null);
        await h.enter(await h.park());
        // Three boxes, three slots: one never stacks onto another.
        expect(h.store.inventory().map(slot => slot.itemKey).sort()).toEqual([...boxes].sort());
        for (const id of boxes) expect(await h.total(id), id).toBe(1);

        await h.save.returnLootToBag(h.store.inventory().map(slot => ({ itemId: slot.itemKey, qty: 1, stickyQty: 0 })), 'home');
        h.store.endDungeon();
        for (const id of boxes) expect(await h.save.depositToStorage(id, 1), id).toBe(true);
        expect((await h.save.getStorage()).map(row => row.itemId).sort()).toEqual([...boxes].sort());
    });

    it('survives a second park and resume the same way (no copy is made by going round again)', async () => {
        const h = await harness();
        await h.stock({ oran_berry: 4, heal_seed: 3 });
        await h.save.withdrawFromStorage('oran_berry', 4);
        await h.save.withdrawFromStorage('heal_seed', 3);
        await h.enter(null);
        const carried = h.store.inventory().map(i => ({ ...i }));

        await h.enter(await h.park());
        await h.enter(await h.park());

        expect(h.store.inventory()).toEqual(carried);
        expect(await h.total('oran_berry')).toBe(4);
        expect(await h.total('heal_seed')).toBe(3);
        expect(await h.save.getStorage()).toEqual([]);
    });

    it('takes along what was withdrawn from storage while the run was parked, after the parked stacks', async () => {
        const h = await harness();
        await h.stock({ oran_berry: 3, [SEED]: 1 });
        await h.save.withdrawFromStorage('oran_berry', 3);
        await h.enter(null);
        const parked = await h.park();

        // Back in town: Kangaskhan's counter, then Resume on the board
        await h.save.withdrawFromStorage(SEED, 1);
        expect(await h.homeBag()).toEqual([{ itemId: SEED, qty: 1 }]);
        await h.enter(parked);

        expect(h.store.inventory()).toEqual([
            ...restoredRunBag(parked.inventory),
            { itemKey: SEED, count: 1 },
        ]);
        expect(await h.homeBag()).toEqual([]);
        expect(await h.total(SEED)).toBe(1);
        expect(await h.total('oran_berry')).toBe(3);
    });

    it('a parked run whose home bag does not fit keeps every parked stack, and the rest stays home', async () => {
        const h = await harness();
        const cap = RANK_TIERS[0].bagSlots;
        const tms = ['tm_dig', 'tm_surf', 'tm_psychic', 'tm_toxic', 'tm_protect', 'tm_reflect', 'tm_agility',
            'tm_bulk_up', 'tm_calm_mind', 'tm_blizzard', 'tm_fire_blast', 'tm_solar_beam', 'tm_iron_tail',
            'tm_bug_buzz', 'tm_air_slash', 'tm_dark_pulse'];
        expect(tms).toHaveLength(cap);
        await h.stock(Object.fromEntries(tms.map(tm => [tm, 1])));
        for (const tm of tms.slice(0, cap - 1)) await h.save.withdrawFromStorage(tm, 1);
        await h.enter(null);
        const parked = await h.park();
        expect(parked.inventory).toHaveLength(cap - 1);

        await h.save.addToBag('power_band', 1);
        await h.save.addToBag('oran_berry', 2);
        await h.enter(parked);

        // One slot was free: the home bag's first row (the berries) took
        // it, and the band stays home
        expect(h.store.inventory().slice(0, cap - 1)).toEqual(restoredRunBag(parked.inventory));
        expect(h.store.inventory()).toHaveLength(cap);
        expect(h.store.inventory().at(-1)).toEqual({ itemKey: 'oran_berry', count: 2 });
        expect(await h.homeBag()).toEqual([{ itemId: 'power_band', qty: 1 }]);
        expect(await h.total('power_band')).toBe(1);
        expect(await h.total('oran_berry')).toBe(2);
    });
});

describe("the run bag's cap on the first floor", () => {
    it('carries a ranked bag past Normal\'s 16 slots on the first run after a page load', async () => {
        const silver = RANK_TIERS.find(tier => tier.name === 'Silver')!;
        const h = await harness(RANK_TIER_RP[silver.tier - 1]);
        expect(await h.save.getBagCap()).toBe(silver.bagSlots);
        expect(h.store.bagCap()).toBe(RANK_TIERS[0].bagSlots);
        const tms = ['tm_dig', 'tm_surf', 'tm_psychic', 'tm_toxic', 'tm_protect', 'tm_reflect', 'tm_agility',
            'tm_bulk_up', 'tm_calm_mind', 'tm_blizzard', 'tm_fire_blast', 'tm_solar_beam', 'tm_iron_tail',
            'tm_bug_buzz', 'tm_air_slash', 'tm_dark_pulse', 'power_band', 'friend_bow', 'joy_ribbon', 'wonder_orb'];
        for (const item of tms) await h.save.addToBag(item, 1, { enforceCap: true });
        expect(await h.homeBag()).toHaveLength(20);

        await h.enter(null);

        expect(h.store.bagCap()).toBe(silver.bagSlots);
        expect(h.store.inventory()).toHaveLength(20);
        expect(await h.homeBag()).toEqual([]);
    });
});

describe('mission items across a resume', () => {
    it('a deliver job\'s item carried in still counts after the resume, and is not called out as left in storage', async () => {
        const h = await harness();
        await h.stock({ [SEED]: 2 });
        await h.save.withdrawFromStorage(SEED, 1);
        await h.enter(null);
        await h.enter(await h.park());

        expect(h.store.looseCount(SEED)).toBe(1);
        expect(deliveryItemsLeftHome([MISSION], key => h.store.looseCount(key), await h.home())).toEqual([]);
        expect(await h.total(SEED)).toBe(2);
    });

    it('a deliver job\'s item withdrawn while the run was parked is in the run bag on resume, ready to give', async () => {
        const h = await harness();
        await h.stock({ [SEED]: 1 });
        await h.enter(null);
        // On the way in it was in storage: the scene's warning names it
        expect(deliveryItemsLeftHome([MISSION], key => h.store.looseCount(key), await h.home()))
            .toEqual([{ mission: MISSION, at: 'storage' }]);
        const parked = await h.park();

        await h.save.withdrawFromStorage(SEED, 1);
        await h.enter(parked);

        expect(h.store.looseCount(SEED)).toBe(1);
        expect(deliveryItemsLeftHome([MISSION], key => h.store.looseCount(key), await h.home())).toEqual([]);
        expect(h.store.removeFromInventory(SEED, 1)).toBe(1);
        expect(await h.total(SEED)).toBe(0);
    });
});
