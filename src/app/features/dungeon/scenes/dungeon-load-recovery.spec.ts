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
import { DungeonLoadRecovery, dungeonEntryKind, savedBagRows, type DungeonLoadRecoveryHost } from './dungeon-load-recovery';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DungeonRunService } from '../services/dungeon-run.service';
import { parkedRunResume } from '../services/parked-resume';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { BALANCE } from '../../../shared/config/balance.config';
import { Scenes } from '../../../shared/enums/scenes';
import { validatedSaveStorage } from '../../../core/services/database/save-validation';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService, type PmdRunState } from '../../../core/services/database/database.service';
import { SceneLoadingService } from '../../../core/services/scene/scene-loading.service';
import { DungeonFloorEntryService } from '../../../core/services/scene/dungeon-floor-entry.service';
import { CONNECTION_HEALTH } from '../../../core/services/scene/connection-health';
import { SceneLoadCancelled } from '../../../core/scenes/base/scene-load-cancelled';
import {
    pmdBagSchema,
    pmdLocalSchema,
    pmdProfileSchema,
    pmdRunStateSchema,
    pmdRosterSchema,
    pmdStorageSchema,
    pmdTownRecordsSchema,
} from '../../../core/services/database/database.schema';

/**
 * A dungeon whose entry build fails (#6007): the floor card stalls with Try
 * again and Return to town, and the bag the run carried in is never lost.
 *
 * Driven through the REAL `onPreload` (the entry kind, the card), the real
 * `initTurnSystem` (a fresh entry: the carry and the entry save) and the real
 * `onShutdown`, over the real `SaveService`, `DatabaseService` (an in-memory
 * save), run store, `DungeonRunService`, `SceneLoadingService` and
 * `DungeonFloorEntryService`. The floor build is made to throw right after
 * the carry (`openAcquisitionRun`), as a failed sprite, ally or mission load
 * does; the failure reaches the curtain the way `BaseScene.create` sends it
 * (`SceneLoadingService.fail`). Everything else the scene reaches is an inert
 * stand-in (`standIn`), as in `entry-save.spec.ts`.
 */

const DUNGEON = DUNGEON_REGISTRY[0];
const SEED = 77;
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

/** Lets the writes a button started land (each is a few IndexedDB-memory round trips). */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

async function harness() {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    opened = await createRxDatabase({
        name: `load_recovery_${randomToken(10)}`,
        storage: validatedSaveStorage(getRxStorageMemory()),
        multiInstance: false,
    });
    await opened.addCollections({
        pmdProfile: { schema: pmdProfileSchema, migrationStrategies: identity(pmdProfileSchema.version) },
        pmdBag: { schema: pmdBagSchema, migrationStrategies: identity(pmdBagSchema.version) },
        pmdStorage: { schema: pmdStorageSchema, migrationStrategies: identity(pmdStorageSchema.version) },
        pmdLocal: { schema: pmdLocalSchema, migrationStrategies: identity(pmdLocalSchema.version) },
        pmdRunState: { schema: pmdRunStateSchema, migrationStrategies: identity(pmdRunStateSchema.version) },
        pmdTownRecords: { schema: pmdTownRecordsSchema, migrationStrategies: identity(pmdTownRecordsSchema.version) },
        pmdRoster: { schema: pmdRosterSchema, migrationStrategies: identity(pmdRosterSchema.version) },
    });
    const db = Object.assign(Object.create(DatabaseService.prototype), {
        database: opened,
        ready: Promise.resolve(),
        saveEpoch: signal(0),
        saveOperations: Promise.resolve(),
    }) as DatabaseService;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: db },
            { provide: CONNECTION_HEALTH, useValue: signal('good') },
        ],
    });
    const save = TestBed.inject(SaveService);
    vi.spyOn(save, 'getStorageCaps').mockResolvedValue({ kangaskhan: 500, home: 500, materials: 500 });
    await save.updateProfile({ money: 100, rankPoints: 0, storyFlags: {} });
    const store = TestBed.inject(DungeonTurnStore);
    store.endDungeon();
    const run = TestBed.inject(DungeonRunService);
    run.endRun();
    const loading = TestBed.inject(SceneLoadingService);
    const floorEntry = TestBed.inject(DungeonFloorEntryService);

    const reports: { where: string; error: unknown }[] = [];
    const crashReports = {
        reportRejection: (where: string) => (error: unknown) => {
            reports.push({ where, error });
        },
    };
    let looted: string[] = [];
    const changeScene = vi.fn();
    const restartVisit = vi.fn(() => true);
    const toMainMenu = vi.fn();
    const scene = standIn({
        db,
        saveService: save,
        dungeonTurnStore: store,
        crashReports,
        run,
        floorEntry,
        changeScene,
        restartVisit,
        player: { destroy: vi.fn() },
        leaderEntry: undefined,
        // Fields the scene declares without a value: unset, not inert
        pendingVitalsRestore: null,
        turnsOnFloorCarry: undefined,
        carriedBagCustody: undefined,
        retryEntryKind: undefined,
        loadEntryKind: 'fresh',
        sceneVisit: {},
        megaHintsShown: new Set(),
        floorWeatherController: { reset: vi.fn() },
        dungeonState: {
            markLooted: (tiles: string[]) => {
                looted = [...tiles];
            },
            getLootedTiles: () => looted,
            restoreTrapUses: vi.fn(),
            getTrapUses: () => ({}),
            getItemLocations: () => [],
        },
        drawVisibleTraps: vi.fn(),
        redrawFloorItems: vi.fn(),
        runDungeonName: () => 'Test Woods',
        // The preload's own loads are not the subject
        chooseVisitTileset: async () => 'TestTiles',
        resolveFirstClearCap: async () => null,
        resetSpriteCache: vi.fn(),
        // The next step of the floor build after the carry
        openAcquisitionRun: () => {
            throw BUILD_FAILED;
        },
        cleanupTurnSystem: vi.fn(),
    });

    /** `BaseScene.transitionToKey`'s curtain: Retry taken back, Main menu as the way out. */
    const handoff = () => loading.begin(Scenes.Dungeon, { title: null, retry: null, exit: toMainMenu });
    /** `BaseScene.init` then `preload`: a new visit, its kind read and its card titled. */
    const preload = async () => {
        method('onInit').call(scene);
        await method('onPreload').call(scene);
    };
    /** The entry's floor build, which throws right after the carry; `BaseScene.create` tells the curtain. */
    const buildFails = async () => {
        loading.markCreated(Scenes.Dungeon);
        await expect(method('initTurnSystem').call(scene, 4, 4, true)).rejects.toBe(BUILD_FAILED);
        loading.fail(Scenes.Dungeon);
    };
    /** Phaser restarting the scene (Try again's `restartVisit`). */
    const shutDown = () => method('onShutdown').call(scene);
    const homeBag = async () =>
        (await save.getBag()).map(({ itemId, qty, stickyQty }) => ({ itemId, qty, stickyQty }));
    const parked = () => db.getRunState(DUNGEON.id);
    const runBag = () => store.inventory().map(stack => ({ ...stack }));
    const kind = () => (scene as unknown as { loadEntryKind: string }).loadEntryKind;

    return {
        db, save, store, run, loading, scene, reports, changeScene, restartVisit, toMainMenu,
        handoff, preload, buildFails, shutDown, homeBag, parked, runBag, kind,
    };
}

afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    TestBed.inject(SceneLoadingService).clear();
    if (opened && !opened.closed) await opened.remove();
    opened = undefined;
});

/** A home bag with a stuck Reviver Seed, the pile a player stands to lose. */
async function stockHomeBag(save: SaveService): Promise<void> {
    await save.addToBag('oran_berry', 4);
    await save.addToBag('reviver_seed', 1);
    await save.markBagSticky('reviver_seed', 1);
}

describe('a dungeon whose entry build fails offers Try again and Return to town, with the bag intact (#6007)', () => {
    it('a build that throws after the carry stalls the card with both buttons', async () => {
        const h = await harness();
        await stockHomeBag(h.save);
        h.run.startRun(DUNGEON, SEED);

        h.handoff();
        await h.preload();
        await h.buildFails();

        expect(h.kind()).toBe('fresh');
        expect(h.loading.curtain()).toMatchObject({
            target: Scenes.Dungeon,
            stalled: true,
            canRetry: true,
            canExit: true,
            canReload: false,
            exitLabel: { key: 'story.loading.exit_town' },
            title: { place: { text: 'Test Woods' } },
        });
        // The way out is the dungeon's now, not the handoff's Main menu
        expect(h.toMainMenu).not.toHaveBeenCalled();
    });

    it('Return to town on a fresh entry puts the pre-entry bag back home, clears the saved run and enters the square', async () => {
        const h = await harness();
        await stockHomeBag(h.save);
        const before = await h.homeBag();
        h.run.startRun(DUNGEON, SEED);
        h.handoff();
        await h.preload();
        await h.buildFails();
        // The entry save holds the bag, and home is empty
        expect((await h.parked())?.inventory).toHaveLength(2);
        expect(await h.homeBag()).toEqual([]);

        h.loading.exit();
        await vi.waitFor(() => expect(h.changeScene).toHaveBeenCalledOnce());

        expect(await h.homeBag()).toEqual(before);
        expect(await h.parked()).toBeNull();
        expect(h.run.isActive()).toBe(false);
        expect(h.toMainMenu).not.toHaveBeenCalled();
        expect(h.reports).toEqual([]);

        // The scene shuts down on the way: nothing is given back twice
        h.shutDown();
        await settle();
        expect(await h.homeBag()).toEqual(before);
    });

    it('Try again rebuilds the dungeon from the saved run with the same bag, and nothing is duplicated', async () => {
        const h = await harness();
        await stockHomeBag(h.save);
        const before = await h.homeBag();
        h.run.startRun(DUNGEON, SEED);
        h.handoff();
        await h.preload();
        await h.buildFails();
        const savedAtEntry = await h.parked();

        h.loading.retry();
        await vi.waitFor(() => expect(h.restartVisit).toHaveBeenCalledOnce());
        // Same run: same seed, its saved floor armed as the resume
        expect(h.run.runSeed()).toBe(SEED);
        expect(h.run.hasResume()).toBe(true);
        expect(h.run.peekResumeFloor()).toBe(savedAtEntry?.floorNumber);

        // Phaser restarts the scene; the rebuild fails at the same step
        h.shutDown();
        await h.preload();
        expect(h.loading.curtain()).toMatchObject({ canRetry: true, canExit: true, stalled: false });
        await h.buildFails();

        // The run bag is the saved one, stack for stack; home stays empty and
        // the saved run holds the bag once
        expect(h.runBag()).toEqual([
            { itemKey: 'oran_berry', count: 4 },
            { itemKey: 'reviver_seed', count: 1, sticky: true },
        ]);
        expect(await h.homeBag()).toEqual([]);
        expect((await h.parked())?.inventory).toEqual(savedAtEntry?.inventory);
        expect((await h.parked())?.runSeed).toBe(SEED);

        // Still a fresh entry the player can back out of entirely
        expect(h.kind()).toBe('fresh');
        h.loading.exit();
        await vi.waitFor(() => expect(h.changeScene).toHaveBeenCalledOnce());
        expect(await h.homeBag()).toEqual(before);
        expect(await h.parked()).toBeNull();
        expect(h.reports).toEqual([]);
    });

    it("a resumed run's Return to town leaves the saved run as it was, its bag never merged", async () => {
        const h = await harness();
        await h.save.addToBag('oran_berry', 2);
        await h.db.saveRunState({
            dungeonId: DUNGEON.id,
            runSeed: SEED,
            floorNumber: 2,
            belly: 60,
            inventory: [{ itemKey: 'heal_seed', count: 2, sticky: false }],
            status: 'active',
            rescueJobId: null,
        });
        // The expedition board's Resume
        h.run.startRun(DUNGEON, SEED);
        h.run.setResume(parkedRunResume((await h.parked())!, 2));

        h.handoff();
        await h.preload();
        await h.buildFails();
        expect(h.kind()).toBe('resumed');
        expect(h.loading.curtain()).toMatchObject({ stalled: true, canRetry: true, canExit: true });
        const saved = await h.parked();
        expect(saved?.inventory).toEqual([
            { itemKey: 'heal_seed', count: 2, sticky: false },
            { itemKey: 'oran_berry', count: 2, sticky: false },
        ]);

        h.loading.exit();
        await vi.waitFor(() => expect(h.changeScene).toHaveBeenCalledOnce());

        expect(await h.parked()).toEqual(saved);
        expect(await h.homeBag()).toEqual([]);
        expect(h.run.isActive()).toBe(false);
    });

    it('a party follower is offered Return to town only, and its run stays saved (the Rest door)', async () => {
        const h = await harness();
        await stockHomeBag(h.save);
        h.run.notePartyPresence(true);
        h.run.startRun(DUNGEON, SEED);
        h.run.markFollowingParty();

        h.handoff();
        await h.preload();
        await h.buildFails();
        expect(h.kind()).toBe('follower');
        expect(h.loading.curtain()).toMatchObject({ stalled: true, canRetry: false, canExit: true });
        const saved = await h.parked();

        h.loading.exit();
        await vi.waitFor(() => expect(h.changeScene).toHaveBeenCalledOnce());
        expect(await h.parked()).toEqual(saved);
        expect(await h.homeBag()).toEqual([]);
        // …and this session is never pulled back into that run
        expect(h.run.leftThisSession(DUNGEON.id, SEED)).toBe(true);
    });

    it('a dojo bout keeps the handoff card: Main menu, no Try again', async () => {
        const h = await harness();
        h.run.startRun(DUNGEON, SEED);
        vi.spyOn(h.run, 'isDojo').mockReturnValue(true);

        h.handoff();
        await h.preload();
        h.loading.markCreated(Scenes.Dungeon);
        h.loading.fail(Scenes.Dungeon);

        expect(h.loading.curtain()).toMatchObject({ stalled: true, canRetry: false, canExit: true, exitLabel: null });
        h.loading.exit();
        expect(h.toMainMenu).toHaveBeenCalledOnce();
    });
});

describe('a hung entry build', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('stalls the card at the time limit instead of revealing a black floor', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: CONNECTION_HEALTH, useValue: signal('good') }] });
        const loading = TestBed.inject(SceneLoadingService);
        const floorEntry = TestBed.inject(DungeonFloorEntryService);
        const host = { restart: vi.fn(), toTown: vi.fn() } as unknown as DungeonLoadRecoveryHost;

        loading.begin(Scenes.Dungeon, { retry: null, exit: vi.fn() });
        floorEntry.begin('Test Woods', 1, DUNGEON.id, new DungeonLoadRecovery('fresh', host).actions());
        loading.markCreated(Scenes.Dungeon);

        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.timeLimitMs - 1);
        expect(loading.curtain()?.stalled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(loading.curtain()).toMatchObject({ stalled: true, revealing: false, canRetry: true, canExit: true });
        // …and it stays down: no later timer lifts it onto the black floor
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.timeLimitMs * 2);
        expect(loading.curtain()).toMatchObject({ stalled: true, revealing: false });
        loading.clear();
    });

    it('is superseded by Try again: the old build stops at its next await instead of landing on the new visit', async () => {
        let resolveBuild!: () => void;
        const loadInitialLeader = vi.fn(async () => undefined);
        const scene = standIn({
            sceneVisit: {},
            megaHintsShown: new Set(),
            visitTileset: Promise.resolve('TestTiles'),
            unstuck: { register: () => () => {} },
            cameras: { main: { setAlpha: vi.fn() } },
            debugTools: { canUseDevTools: () => false },
            run: { peekResumeFloor: () => 1 },
            // The hang: the first floor's tiles never come
            buildDungeon: () => new Promise<void>(resolve => { resolveBuild = resolve; }),
            loadInitialLeader,
        });
        const created = method('onCreate').call(scene) as Promise<void>;
        await vi.waitFor(() => expect(resolveBuild).toBeTypeOf('function'));

        // Try again restarts the scene: a new visit (`onInit`)
        method('onInit').call(scene);
        resolveBuild();

        await expect(created).rejects.toBeInstanceOf(SceneLoadCancelled);
        expect(loadInitialLeader).not.toHaveBeenCalled();
    });
});

describe('the recovery on its own', () => {
    function fakeHost(state: PmdRunState | null) {
        const calls: string[] = [];
        const host: DungeonLoadRecoveryHost = {
            savedRunId: () => DUNGEON.id,
            runSeed: () => SEED,
            getRunState: vi.fn(async () => state),
            clearRunState: vi.fn(async () => { calls.push('clear'); }),
            returnLootToBag: vi.fn(async () => { calls.push('return'); }),
            lootRound: vi.fn(async () => 2),
            settleCarry: vi.fn(async () => { calls.push('settle'); }),
            resumeSaved: vi.fn(() => { calls.push('resume'); }),
            restart: vi.fn(() => { calls.push('restart'); }),
            stallAgain: vi.fn(() => { calls.push('stall'); }),
            endRun: vi.fn(() => { calls.push('end'); }),
            toTown: vi.fn(() => { calls.push('town'); }),
            report: vi.fn(),
        };
        return { host, calls };
    }
    const saved = (overrides: Partial<PmdRunState> = {}): PmdRunState => ({
        id: DUNGEON.id,
        dungeonId: DUNGEON.id,
        runSeed: SEED,
        floorNumber: 1,
        belly: 100,
        inventory: [{ itemKey: 'oran_berry', count: 3 }],
        status: 'active',
        updatedAt: '2026-12-09T00:00:00.000Z',
        ...overrides,
    });

    it('reads the entry kind: a follower, a resume, or a fresh entry', () => {
        expect(dungeonEntryKind({ isFollowingParty: () => true, hasResume: () => true })).toBe('follower');
        expect(dungeonEntryKind({ isFollowingParty: () => false, hasResume: () => true })).toBe('resumed');
        expect(dungeonEntryKind({ isFollowingParty: () => false, hasResume: () => false })).toBe('fresh');
    });

    it('turns saved stacks back into home rows, stuck copies counted', () => {
        expect(savedBagRows([
            { itemKey: 'oran_berry', count: 10 },
            { itemKey: 'reviver_seed', count: 1, sticky: true },
            { itemKey: 'oran_berry', count: 2 },
            { itemKey: 'reviver_seed', count: 2 },
        ])).toEqual([
            { itemId: 'oran_berry', qty: 12, stickyQty: 0 },
            { itemId: 'reviver_seed', qty: 3, stickyQty: 1 },
        ]);
    });

    it('returns the bag before clearing the run, and never merges a run parked on another seed', async () => {
        const fresh = fakeHost(saved());
        await new DungeonLoadRecovery('fresh', fresh.host).exit();
        expect(fresh.calls).toEqual(['return', 'clear', 'end', 'town']);
        // What has no room is owed under the run, not only its seed
        expect(fresh.host.returnLootToBag).toHaveBeenCalledWith(expect.anything(), `load:${DUNGEON.id}:${SEED}#2`);

        const stranger = fakeHost(saved({ runSeed: SEED + 1 }));
        await new DungeonLoadRecovery('fresh', stranger.host).exit();
        expect(stranger.calls).toEqual(['end', 'town']);
    });

    it('goes to town even when the bag cannot go home, leaving the run saved', async () => {
        const failing = fakeHost(saved());
        const refused = new Error('bag write refused');
        vi.mocked(failing.host.returnLootToBag).mockRejectedValue(refused);
        await new DungeonLoadRecovery('fresh', failing.host).exit();
        expect(failing.host.clearRunState).not.toHaveBeenCalled();
        expect(failing.host.report).toHaveBeenCalledWith('dungeon/load-exit', refused);
        expect(failing.calls).toEqual(['end', 'town']);
    });

    it('Try again with no saved run is a fresh entry again; one that cannot be read starts nothing', async () => {
        const none = fakeHost(null);
        await new DungeonLoadRecovery('fresh', none.host).retry();
        expect(none.calls).toEqual(['settle', 'restart']);

        const unreadable = fakeHost(null);
        vi.mocked(unreadable.host.getRunState).mockRejectedValue(new Error('read failed'));
        await new DungeonLoadRecovery('fresh', unreadable.host).retry();
        expect(unreadable.calls).toEqual(['settle', 'stall']);
    });
});
