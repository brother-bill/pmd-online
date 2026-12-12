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
import { CarriedBag, carryCustodyFor, restoredRunBag } from './carry-bag';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { unfinishedRunBefore, unresumableReason } from '../lib/run-resume/parked-run-guard';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../shared/config/dungeon-registry';
import { validatedSaveStorage } from '../../../core/services/database/save-validation';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService, type PmdRunState } from '../../../core/services/database/database.service';
import {
    pmdBagSchema,
    pmdPendingGrantSchema,
    pmdProfileSchema,
    pmdRunStateSchema,
    pmdStorageSchema,
} from '../../../core/services/database/database.schema';

/**
 * Three disconnects in a row in one run, each followed by a reopen (Discord
 * report 2026-12-09: "I got disconnected 3 times in a row and got asked to
 * replay it, but the last time I didn't get asked to replay and lost all my
 * bag").
 *
 * Over the real pieces: `SaveService` and `DatabaseService` on an in-memory
 * save, the real run store, the real `CarriedBag` with the scene's own
 * `quicksaveRun` as its entry save, and the scene's own `guardSavedRun`. A
 * disconnect is the page going: the run store's memory is wiped
 * (`endDungeon`) with no settlement, no shutdown and no Rest, which is what
 * a tab close, a crash or a lost connection leaves. A reopen is what the
 * square reads (`listRunStates`, by the board's rule `unresumableReason`),
 * and Resume is the first floor's bag step as `initTurnSystem` runs it.
 */

const DUNGEON = DUNGEON_REGISTRY[0];
const OTHER = DUNGEON_REGISTRY.find(def => def.id !== DUNGEON.id)!;

addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
const identity = (version: number) =>
    Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (d: unknown) => d]));

async function harness() {
    opened = await createRxDatabase({
        name: `disconnects_${randomToken(10)}`,
        storage: validatedSaveStorage(getRxStorageMemory()),
        multiInstance: false,
    });
    await opened.addCollections({
        pmdProfile: { schema: pmdProfileSchema, migrationStrategies: identity(pmdProfileSchema.version) },
        pmdBag: { schema: pmdBagSchema, migrationStrategies: identity(pmdBagSchema.version) },
        pmdStorage: { schema: pmdStorageSchema, migrationStrategies: identity(pmdStorageSchema.version) },
        pmdRunState: { schema: pmdRunStateSchema, migrationStrategies: identity(pmdRunStateSchema.version) },
        pmdPendingGrants: { schema: pmdPendingGrantSchema, migrationStrategies: identity(pmdPendingGrantSchema.version) },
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

    /** The run as the scene reads it; `resume` is what the gate or the board armed. */
    let def = DUNGEON;
    let seed = 123;
    let resume: PmdRunState | null = null;
    const run = {
        runSeed: () => seed,
        dungeon: () => def,
        isActive: () => true,
        isPit: () => false,
        isDojo: () => false,
        isTutorial: () => false,
        isFollowingParty: () => false,
        raidWeekKey: () => null,
        hasResume: () => resume !== null,
        resumeSaved: (state: PmdRunState) => {
            resume = state;
        },
        restedBellyBonus: () => 0,
        cafeMealOn: () => null,
        descent: () => null,
    };
    const reports: unknown[] = [];
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        dungeonTurnStore: store,
        db,
        saveService: save,
        run,
        dungeonState: { getLootedTiles: () => [], getTrapUses: () => ({}) },
        turnEngine: { getTurnsOnFloor: () => 0 },
        snapshotPartyVitals: () => [],
        crashReports: { reportRejection: () => (error: unknown) => reports.push(error) },
    });
    const call = <T>(name: string): Promise<T> =>
        (DungeonScene.prototype as unknown as Record<string, () => Promise<T>>)[name].call(scene);
    const quicksave = () => call<boolean>('quicksaveRun');

    /**
     * The first floor's bag step, as `initTurnSystem` runs it: the guard over
     * a saved row, `startDungeon`, the resume's stacks, then the carry and
     * its awaited entry save (`CarriedBag`). Returns the log line, if any.
     */
    const enter = async (opts: { dungeon?: typeof DUNGEON; seed?: number; resume?: PmdRunState | null } = {}) => {
        def = opts.dungeon ?? DUNGEON;
        seed = opts.seed ?? opts.resume?.runSeed ?? seed;
        resume = opts.resume ?? null;
        const note = await call<{ count: number } | null>('guardSavedRun');
        store.startDungeon(def.id);
        const armed = resume as PmdRunState | null;
        resume = null;
        if (armed) {
            store.resumeRunState(armed.floorNumber, armed.belly, restoredRunBag(armed.inventory), armed.turnCount ?? 0, armed.money ?? 0);
        }
        const carried = new CarriedBag({ giveBack: rows => save.returnLootToBag(rows), report: () => undefined });
        await carried.carryIn(save, store, carryCustodyFor(run), quicksave);
        return note;
    };

    /** The page goes: the run's memory is gone, and nothing settled it. */
    const disconnect = () => store.endDungeon();

    /** What the square offers on the way back in: the board's rows for this dungeon. */
    const offer = async (id = DUNGEON.id): Promise<PmdRunState | null> => {
        const row = (await db.listRunStates()).find(state => state.dungeonId === id) ?? null;
        if (!row) return null;
        const resumable = unresumableReason({
            story: false,
            storySpent: false,
            special: false,
            knownDungeon: !!getDungeonById(row.dungeonId),
        }) === null;
        return resumable ? row : null;
    };

    /** Every copy of an item: home bag, storage, the live run bag and every parked row. */
    const total = async (itemId: string): Promise<number> => {
        const bag = (await save.getBag()).find(r => r.itemId === itemId)?.qty ?? 0;
        const stored = (await save.getStorage()).find(r => r.itemId === itemId);
        const live = store.dungeonActive()
            ? store.inventory().filter(i => i.itemKey === itemId).reduce((n, i) => n + i.count, 0)
            : 0;
        const parked = store.dungeonActive()
            ? 0
            : (await db.listRunStates()).flatMap(s => s.inventory).filter(i => i.itemKey === itemId).reduce((n, i) => n + i.count, 0);
        return bag + (stored?.qty ?? 0) + (stored?.lockedQty ?? 0) + live + parked;
    };

    return { db, save, store, enter, disconnect, offer, total, quicksave, reports, setSeed: (n: number) => (seed = n) };
}

afterEach(async () => {
    vi.restoreAllMocks();
    if (opened && !opened.closed) await opened.remove();
    opened = undefined;
});

const FULL_BAG = { oran_berry: 6, reviver_seed: 2, heal_seed: 3, max_elixir: 1 };

async function fillBag(h: Awaited<ReturnType<typeof harness>>) {
    for (const [itemId, qty] of Object.entries(FULL_BAG)) await h.save.addToBag(itemId, qty);
}

async function expectWholeBag(h: Awaited<ReturnType<typeof harness>>) {
    for (const [itemId, qty] of Object.entries(FULL_BAG)) expect(await h.total(itemId)).toBe(qty);
}

describe('three disconnects in a row, each reopened', () => {
    it('offers the run every time, and the bag carried in survives each one', async () => {
        const h = await harness();
        await fillBag(h);
        await h.enter();
        const carried = h.store.inventory().map(i => ({ ...i }));
        expect(carried.length).toBeGreaterThan(0);
        expect(await h.save.getBag()).toEqual([]);

        // 1: at entry, the moment the floor came up
        h.disconnect();
        let offered = await h.offer();
        expect(offered, 'offer after disconnect 1').not.toBeNull();
        expect(offered!.inventory.map(i => i.itemKey)).toEqual(carried.map(i => i.itemKey));
        await expectWholeBag(h);
        await h.enter({ resume: offered });
        expect(h.store.inventory()).toEqual(carried);

        // 2: on the stairs, after the next floor's save
        h.store.jumpToFloor(2);
        await h.quicksave();
        h.disconnect();
        offered = await h.offer();
        expect(offered, 'offer after disconnect 2').not.toBeNull();
        expect(offered!.floorNumber).toBe(2);
        await expectWholeBag(h);
        await h.enter({ resume: offered });
        expect(h.store.inventory()).toEqual(carried);

        // 3: mid-floor, in a fight, a berry eaten and nothing saved since the
        // floor began. The bag comes back as the floor's save left it.
        const eaten = h.store.inventory().findIndex(i => i.itemKey === 'oran_berry');
        h.store.restoreInventory(h.store.inventory().map((i, n) => (n === eaten ? { ...i, count: i.count - 1 } : i)));
        h.disconnect();
        offered = await h.offer();
        expect(offered, 'offer after disconnect 3').not.toBeNull();
        expect(offered!.floorNumber).toBe(2);
        await h.enter({ resume: offered });
        expect(h.store.inventory()).toEqual(carried);
        await expectWholeBag(h);
        expect(h.reports).toEqual([]);
    });

    it('a resume whose armed state was lost on the way still comes back with its bag, not over it', async () => {
        const h = await harness();
        await fillBag(h);
        await h.enter();
        const carried = h.store.inventory().map(i => ({ ...i }));
        h.store.jumpToFloor(3);
        await h.quicksave();

        // Twice back in with the resume armed, then a third time where the
        // build reached its entry save with no resume (the backstop's case):
        // the same run's row is adopted rather than written over empty.
        for (let i = 0; i < 2; i++) {
            h.disconnect();
            await h.enter({ resume: await h.offer() });
        }
        h.disconnect();
        await h.enter({ seed: 123, resume: null });

        expect(h.store.floorNumber()).toBe(3);
        expect(h.store.inventory()).toEqual(carried);
        h.disconnect();
        expect(await h.offer()).not.toBeNull();
        await expectWholeBag(h);
    });
});

describe('a new entry while an unfinished run exists', () => {
    it('the gate has a run to offer first when it opens another dungeon', async () => {
        const h = await harness();
        await fillBag(h);
        await h.enter();
        h.disconnect();

        const parked = unfinishedRunBefore(await h.db.listRunStates(), OTHER.id);
        expect(parked?.dungeonId).toBe(DUNGEON.id);
        expect(unfinishedRunBefore(await h.db.listRunStates(), DUNGEON.id)).toBeNull();
    });

    it("a fresh entry that reaches its first save over another run's row hands that bag back first", async () => {
        const h = await harness();
        await fillBag(h);
        await h.enter({ seed: 999 });
        h.disconnect();
        expect(await h.save.getBag()).toEqual([]);

        // A new run in the same dungeon, a different seed, no resume armed
        const note = await h.enter({ seed: 123, resume: null });

        expect(note).toEqual({ count: 12 });
        expect(h.store.inventory().reduce((n, i) => n + i.count, 0)).toBe(12);
        expect((await h.db.listRunStates()).map(s => s.runSeed)).toEqual([123]);
        await expectWholeBag(h);
    });

    it('two runs parked in two dungeons each keep their own bag', async () => {
        const h = await harness();
        await fillBag(h);
        await h.enter();
        h.disconnect();
        await h.save.addToBag('pecha_berry', 2);
        await h.enter({ dungeon: OTHER, seed: 55 });
        h.disconnect();

        const rows = await h.db.listRunStates();
        expect(rows.map(r => r.dungeonId).sort()).toEqual([DUNGEON.id, OTHER.id].sort());
        expect(rows.find(r => r.dungeonId === OTHER.id)!.inventory).toEqual([{ itemKey: 'pecha_berry', count: 2, sticky: false }]);
        await expectWholeBag(h);
    });
});
