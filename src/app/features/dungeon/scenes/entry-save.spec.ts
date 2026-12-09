import { afterEach, describe, expect, it, vi } from 'vitest';

// The scene module pulls in EventBus, which wraps a Phaser emitter, so the
// package comes from the ONE shared factory (`src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';

import { DungeonScene } from './dungeon.scene';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import type { RunResume } from '../services/dungeon-run.service';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { validatedSaveStorage } from '../../../core/services/database/save-validation';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import {
    pmdBagSchema,
    pmdProfileSchema,
    pmdRunStateSchema,
    pmdStorageSchema,
} from '../../../core/services/database/database.schema';

/**
 * The run's entry save (#6007: players lost the whole bag when a dungeon
 * failed to load). From the moment an item leaves the home bag it is in the
 * home bag or in a saved run.
 *
 * Driven through the REAL `initTurnSystem` (a fresh entry) and the real
 * `onShutdown`, over the real `SaveService` and `DatabaseService` on an
 * in-memory save and the real run store. The floor build after the carry is
 * made to throw at its next step (`openAcquisitionRun`), which is what a
 * failed sprite load, ally or mission fetch looks like from the bag's side.
 * Everything else the scene reaches is an inert stand-in (`standIn`).
 */

const DUNGEON = DUNGEON_REGISTRY[0];
const BUILD_FAILED = new Error('floor build failed');

addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
const identity = (version: number) =>
    Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (d: unknown) => d]));

/**
 * Anything at all: every property is another one, every call returns one,
 * and it is not a thenable (an `await` on it resolves at once).
 */
const inert: unknown = new Proxy(function inertFn() { /* inert */ }, {
    get: (_target, key) => (key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : inert),
    apply: () => inert,
});

/** The scene over `own`, with every member it does not name inert. */
function standIn(own: Record<string, unknown>): DungeonScene {
    const target = Object.assign(Object.create(DungeonScene.prototype) as object, own);
    return new Proxy(target, {
        get: (t, key, receiver) => (key in t ? Reflect.get(t, key, receiver) : inert),
    }) as unknown as DungeonScene;
}

const method = (name: string) =>
    (DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)[name];

async function harness(opts: { pit?: boolean; resume?: RunResume | null } = {}) {
    opened = await createRxDatabase({
        name: `entry_save_${randomToken(10)}`,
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
    vi.spyOn(save, 'getStorageCaps').mockResolvedValue({ kangaskhan: 500, home: 500, materials: 500 });
    await save.updateProfile({ money: 100, rankPoints: 0, storyFlags: {} });
    const store = TestBed.inject(DungeonTurnStore);
    store.endDungeon();

    const reports: { where: string; error: unknown }[] = [];
    const crashReports = {
        reportRejection: (where: string) => (error: unknown) => {
            reports.push({ where, error });
        },
    };
    let resume = opts.resume ?? null;
    const run = {
        isActive: () => true,
        isPit: () => opts.pit === true,
        isDojo: () => false,
        isTutorial: () => false,
        isRaid: () => false,
        isStoryRun: () => false,
        consumeResume: () => {
            const taken = resume;
            resume = null;
            return taken;
        },
        consumeJoinFloor: () => null,
        takeRestedBellyBonus: async () => 0,
        takeCafeMeal: async () => null,
        runSeed: () => 77,
        restedBellyBonus: () => 0,
        cafeMealOn: () => null,
        dungeon: () => DUNGEON,
        raidWeekKey: () => null,
        descent: () => null,
    };
    let looted: string[] = [];
    let trapUses: Record<string, number> = {};
    const scene = standIn({
        db,
        saveService: save,
        dungeonTurnStore: store,
        crashReports,
        run,
        player: { destroy: vi.fn() },
        leaderEntry: undefined,
        // Fields the scene declares without a value: unset, not inert
        pendingVitalsRestore: null,
        turnsOnFloorCarry: undefined,
        carriedBagCustody: undefined,
        dungeonState: {
            markLooted: (tiles: string[]) => {
                looted = [...tiles];
            },
            getLootedTiles: () => looted,
            restoreTrapUses: (uses: Record<string, number>) => {
                trapUses = { ...uses };
            },
            getTrapUses: () => trapUses,
            getItemLocations: () => [],
        },
        drawVisibleTraps: vi.fn(),
        runDungeonName: () => 'Test Woods',
        // The next step of the floor build after the carry
        openAcquisitionRun: () => {
            throw BUILD_FAILED;
        },
        cleanupTurnSystem: vi.fn(),
    });

    /** A fresh entry's floor build, which throws right after the carry. */
    const enter = async () => {
        await expect(method('initTurnSystem').call(scene, 4, 4, true)).rejects.toBe(BUILD_FAILED);
    };
    const shutDown = () => method('onShutdown').call(scene);
    const homeBag = async () =>
        (await save.getBag()).map(({ itemId, qty, stickyQty }) => ({ itemId, qty, stickyQty }));
    const parked = () => db.getRunState(DUNGEON.id);
    const runBag = () => store.inventory().map(stack => ({ ...stack }));

    return { db, save, store, scene, reports, enter, shutDown, homeBag, parked, runBag };
}

afterEach(async () => {
    vi.restoreAllMocks();
    if (opened && !opened.closed) await opened.remove();
    opened = undefined;
});

describe('the entry save: a carried bag is in the home bag or a saved run', () => {
    it('(a) a floor build that throws after the carry leaves the bag in the saved run, and shutting down loses nothing', async () => {
        const h = await harness();
        await h.save.addToBag('oran_berry', 4);
        await h.save.addToBag('reviver_seed', 1);
        await h.save.markBagSticky('reviver_seed', 1);

        await h.enter();

        // The bag left home, and a saved run holds it, the stuck seed still stuck
        expect(await h.homeBag()).toEqual([]);
        const parked = await h.parked();
        expect(parked?.status).toBe('active');
        expect(parked?.inventory).toEqual([
            { itemKey: 'oran_berry', count: 4, sticky: false },
            { itemKey: 'reviver_seed', count: 1, sticky: true },
        ]);
        expect(h.reports).toEqual([]);

        // The scene goes: the saved run answers for the bag, so nothing is
        // given back as well
        const giveBack = vi.spyOn(h.save, 'returnLootToBag');
        h.shutDown();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(giveBack).not.toHaveBeenCalled();
        expect(await h.homeBag()).toEqual([]);
        expect((await h.parked())?.inventory).toHaveLength(2);
    });

    it('(b) a saveRunState that fails leaves the home bag as it was, and the run goes on without the carry', async () => {
        const h = await harness();
        await h.save.addToBag('oran_berry', 4);
        await h.save.addToBag('reviver_seed', 2);
        await h.save.markBagSticky('reviver_seed', 1);
        const before = await h.homeBag();
        const refused = new Error('QuotaExceededError: run state write refused');
        vi.spyOn(h.db, 'saveRunState').mockRejectedValue(refused);

        await h.enter();

        expect(await h.homeBag()).toEqual(before);
        expect(await h.parked()).toBeNull();
        // Not in two places: the live run bag let the carry go too
        expect(h.runBag()).toEqual([]);
        expect(h.reports).toEqual([{ where: 'dungeon/entry-save', error: refused }]);

        // …and only once: the scene going gives nothing back a second time
        const giveBack = vi.spyOn(h.save, 'returnLootToBag');
        h.shutDown();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(giveBack).not.toHaveBeenCalled();
        expect(await h.homeBag()).toEqual(before);
    });

    it('(b) on a resume, a failed entry save keeps the parked stacks in the run bag and sends only the carry home', async () => {
        const h = await harness({
            resume: { floor: 3, belly: 60, inventory: [{ itemKey: 'heal_seed', count: 2 }] },
        });
        await h.save.addToBag('oran_berry', 3);
        vi.spyOn(h.db, 'saveRunState').mockRejectedValue(new Error('refused'));

        await h.enter();

        expect(await h.homeBag()).toEqual([{ itemId: 'oran_berry', qty: 3, stickyQty: 0 }]);
        expect(h.runBag()).toEqual([{ itemKey: 'heal_seed', count: 2 }]);
    });

    it('(c) a resumed run\'s entry save keeps its party vitals, floor clock, looted tiles, trap uses and money', async () => {
        const party = [
            { rosterId: 'hero', hp: 7, maxHp: 31, pp: [3, 0, 12] },
            { rosterId: 'partner', hp: 19, maxHp: 24, pp: [] },
        ];
        const h = await harness({
            resume: {
                floor: 4,
                belly: 35,
                inventory: [{ itemKey: 'heal_seed', count: 1 }],
                party,
                turnCount: 220,
                turnsOnFloor: 412,
                lootedTiles: ['3,9', '10,2'],
                trapUses: { '5,5': 1 },
                money: 55,
            },
        });
        await h.save.addToBag('oran_berry', 2);

        await h.enter();

        const parked = await h.parked();
        expect(parked).toMatchObject({
            floorNumber: 4,
            belly: 35,
            party,
            turnCount: 220,
            turnsOnFloor: 412,
            lootedTiles: ['3,9', '10,2'],
            trapUses: { '5,5': 1 },
            money: 55,
        });
        expect(parked?.inventory).toEqual([
            { itemKey: 'heal_seed', count: 1, sticky: false },
            { itemKey: 'oran_berry', count: 2, sticky: false },
        ]);
        expect(await h.homeBag()).toEqual([]);
    });

    it('(c) a rescued run\'s entry save is the rescue: everyone full, and the floor clock started again', async () => {
        const h = await harness({
            resume: {
                floor: 2,
                belly: 0,
                inventory: [],
                party: [{ rosterId: 'hero', hp: 0, maxHp: 31, pp: [0, 0] }],
                turnsOnFloor: 1000,
                rescued: true,
            },
        });
        await h.save.addToBag('oran_berry', 1);

        await h.enter();

        expect(await h.parked()).toMatchObject({
            party: [{ rosterId: 'hero', hp: 31, maxHp: 31, pp: [] }],
            turnsOnFloor: 0,
        });
    });

    it('(d) a Pit run shut down before arrival returns the carried bag', async () => {
        const h = await harness({ pit: true });
        await h.save.addToBag('oran_berry', 4);
        await h.save.addToBag('reviver_seed', 1);
        await h.save.markBagSticky('reviver_seed', 1);
        const before = await h.homeBag();
        const saveRunState = vi.spyOn(h.db, 'saveRunState');

        await h.enter();

        // The Pit never saves at a floor: the carry is held, not parked
        expect(saveRunState).not.toHaveBeenCalled();
        expect(await h.homeBag()).toEqual([]);

        h.shutDown();
        await vi.waitFor(async () => expect(await h.homeBag()).toEqual(before));
        expect(h.reports).toEqual([]);
    });
});
