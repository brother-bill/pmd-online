import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { DungeonScene } from './dungeon.scene';
import { AssetService } from '../../../core/services/asset.service';
import { SceneLoadCancelled } from '../../../core/scenes/base/scene-load-cancelled';
import { CONNECTION_HEALTH } from '../../../core/services/scene/connection-health';
import { DungeonFloorEntryService } from '../../../core/services/scene/dungeon-floor-entry.service';
import { SceneLoadingService } from '../../../core/services/scene/scene-loading.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { Scenes } from '../../../shared/enums/scenes';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import { DungeonLoaderService, TILESET_STAND_IN } from '../lib/dungeon-renderer/dungeon-loader.service';

/**
 * The network drops while a floor is loading and Tiny Woods was never
 * fetched (error reports read 2026-12-23: "Tileset not found: MtThunder, and
 * no stand-in loaded", ten since 2026-12-19). The build threw. At a run's
 * entry the card offered Try again; at the stairs, in a dojo bout and in the
 * tutorial nothing did, and the time limit then lifted the card off a black
 * floor.
 *
 * The scene is the prototype over the fake Phaser scene with the REAL
 * loader, floor card and curtain; what stands the floor up afterwards is
 * stubbed. A Pit rest floor and a dojo mat are the shortest builds.
 */

const OWN = 'MtThunder';
const WAITS = BALANCE.sceneLoading.tilesetRetryDelaysMs;
const ALL_WAITS = WAITS.reduce((sum, ms) => sum + ms, 0);

/** Every property another one, every call returns one, and never a thenable. */
const inert: unknown = new Proxy(function inertFn() { /* inert */ }, {
    get: (_target, key) => (key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : inert),
    apply: () => inert,
});

function harness(opts: { dojo?: boolean } = {}) {
    let online = false;
    vi.stubGlobal('fetch', vi.fn(async () => {
        if (!online) throw new TypeError('Failed to fetch');
        return { ok: true };
    }));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } },
            { provide: CONNECTION_HEALTH, useValue: signal('good') },
        ],
    });
    const loading = TestBed.inject(SceneLoadingService);
    const fake = fakePhaserScene(makeSpriteManifest(['Idle']));
    const bag = [{ itemKey: 'oran_berry', count: 3 }];
    const store = {
        floorNumber: () => 4,
        advanceFloor: vi.fn(),
        resetForNewFloor: vi.fn(),
        inventory: () => bag,
    };
    const run = {
        dungeon: () => getDungeonById('tiny-woods'),
        floorTileset: () => OWN,
        isActive: () => true,
        isDojo: () => opts.dojo ?? false,
        isTutorial: () => false,
        isPit: () => false,
        isRestFloor: () => true,
        raidWeekKey: () => null,
        endRun: vi.fn(),
    };
    const crashReports = { captureDegradation: vi.fn(), reportRejection: () => () => undefined };
    const built = vi.fn(async (_mapName: string) => undefined);
    const changeScene = vi.fn();
    const restartVisit = vi.fn(() => true);
    const own: Record<string, unknown> = {
        load: Object.assign(fake.scene.load, { state: 0 }),
        textures: fake.scene.textures,
        events: fake.scene.events,
        currentMapName: OWN,
        sceneVisit: {},
        loadEntryKind: 'fresh',
        detourPending: undefined,
        run,
        crashReports,
        changeScene,
        restartVisit,
        dungeonTurnStore: store,
        dungeonLoader: TestBed.inject(DungeonLoaderService),
        floorEntry: TestBed.inject(DungeonFloorEntryService),
        saveService: { returnLootToBag: vi.fn() },
        db: { getRunState: vi.fn(async () => null), clearRunState: vi.fn() },
        carriedBagCustody: undefined,
        // Around the build, not the subject.
        fadeToBlack: async () => true,
        persistLeader: async () => undefined,
        runDungeonName: () => 'Mt. Thunder',
        clearTutorialCoach: vi.fn(),
        clearBazaarStalls: vi.fn(),
        captureCarryOver: vi.fn(),
        cleanupTurnSystem: vi.fn(),
        buildRestFloor: built,
        buildDojoFloor: built,
        builtFloorSpawn: () => ({ x: 1, y: 1 }),
        resolveMpSpawn: () => ({ x: 1, y: 1 }),
        spawnLeader: vi.fn(),
        followLeader: vi.fn(),
        initTurnSystem: async () => undefined,
        announceFloorEntry: vi.fn(),
        recheckRescueReward: async () => undefined,
    };
    const target = Object.assign(Object.create(DungeonScene.prototype) as object, own);
    const scene = new Proxy(target, {
        get: (t, key, receiver) => (key in t ? Reflect.get(t, key, receiver) as unknown : inert),
    }) as object;
    const call = (method: string, ...args: unknown[]) =>
        (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[method].call(scene, ...args);
    /** The scene goes: Phaser's shutdown, which `onShutdown` marks as another visit. */
    const leave = () => {
        Object.assign(target, { sceneVisit: {} });
        fake.fireSceneEvent('shutdown');
    };
    return {
        loading, run, store, bag, crashReports, built, changeScene, restartVisit, call, leave,
        goOnline: () => { online = true; },
    };
}

/** A promise's outcome so far, without waiting on it. */
function watch(work: Promise<unknown>) {
    const seen: { state: 'pending' | 'done' | 'failed'; error?: unknown } = { state: 'pending' };
    work.then(() => { seen.state = 'done'; }, (error: unknown) => { seen.state = 'failed'; seen.error = error; });
    return seen;
}

describe('no tileset at all: the network dropped while a floor was loading', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
    });

    afterEach(() => {
        TestBed.inject(SceneLoadingService).clear();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('asks again after a short wait, and a link that came back builds the floor with nothing said', async () => {
        const h = harness();
        const advance = watch(h.call('advanceFloor'));
        await vi.advanceTimersByTimeAsync(WAITS[0] - 1);
        expect(h.built).not.toHaveBeenCalled();
        h.goOnline();
        await vi.advanceTimersByTimeAsync(1);

        expect(h.built).toHaveBeenCalledExactlyOnceWith(OWN, 5);
        expect(advance.state).toBe('done');
        expect(h.crashReports.captureDegradation).not.toHaveBeenCalled();
    });

    it('at the stairs, stalls the card with a Try again that builds the same floor, the run and bag as they were', async () => {
        const h = harness();
        const advance = watch(h.call('advanceFloor'));
        await vi.advanceTimersByTimeAsync(ALL_WAITS);

        expect(h.loading.status()).toBe('stalled');
        expect(h.loading.curtain()).toMatchObject({
            target: Scenes.Dungeon, stalled: true, canRetry: true, canExit: true,
            title: { place: { text: 'Mt. Thunder' }, detail: { params: { floor: 5 } } },
            exitLabel: { key: 'story.loading.exit_town' },
        });
        expect(h.crashReports.captureDegradation).toHaveBeenCalledExactlyOnceWith(
            'dungeon/tileset-missing',
            `Tileset ${OWN} did not load, and no stand-in did`,
            { 'run.id': 'tiny-woods', 'tileset.missing': OWN },
        );

        // Never lifted off the black floor by the time limit.
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.timeLimitMs * 2);
        expect(h.loading.curtain()?.stalled).toBe(true);
        expect(advance.state).toBe('pending');
        expect(h.store.advanceFloor).not.toHaveBeenCalled();

        // Still down: the same question again.
        h.loading.retry();
        expect(h.loading.curtain()?.stalled).toBe(false);
        await vi.advanceTimersByTimeAsync(ALL_WAITS);
        expect(h.loading.curtain()).toMatchObject({ stalled: true, canRetry: true, canExit: true });

        h.goOnline();
        h.loading.retry();
        await vi.advanceTimersByTimeAsync(0);
        expect(advance.state).toBe('done');
        expect(h.built).toHaveBeenCalledExactlyOnceWith(OWN, 5);
        expect(h.store.advanceFloor).toHaveBeenCalledOnce();
        expect(h.run.endRun).not.toHaveBeenCalled();
        expect(h.bag).toEqual([{ itemKey: 'oran_berry', count: 3 }]);
        // Its work is done: a later stall must not offer a dead button.
        expect(h.loading.curtain()).toMatchObject({ canRetry: false, canExit: true });
    });

    it('at the stairs, Return to town ends the wait quietly and leaves the saved run alone', async () => {
        const h = harness();
        const advance = watch(h.call('advanceFloor'));
        await vi.advanceTimersByTimeAsync(ALL_WAITS);

        h.changeScene.mockImplementation(h.leave);
        h.loading.exit();
        await vi.advanceTimersByTimeAsync(0);

        expect(h.run.endRun).toHaveBeenCalledOnce();
        expect(h.changeScene).toHaveBeenCalledOnce();
        expect(advance.state).toBe('done');
        expect(h.built).not.toHaveBeenCalled();
        expect(h.store.advanceFloor).not.toHaveBeenCalled();
    });

    it("entering a run, stalls the card on the run's own Try again and ends this build without an error", async () => {
        const h = harness();
        const recovery = await Promise.resolve(h.call('entryRecovery'));
        await h.call('beginFloorEntry', 1, recovery);
        h.loading.markCreated(Scenes.Dungeon);
        const build = watch(h.call('buildDungeon', OWN, 1, true));
        await vi.advanceTimersByTimeAsync(ALL_WAITS);

        expect(build.state).toBe('failed');
        expect(build.error).toBeInstanceOf(SceneLoadCancelled);
        expect(h.loading.curtain()).toMatchObject({ stalled: true, canRetry: true, canExit: true });
        h.loading.retry();
        await vi.advanceTimersByTimeAsync(0);
        expect(h.restartVisit).toHaveBeenCalledOnce();
    });

    it('a dojo bout, whose card had only Main menu, gets Try again beside it', async () => {
        const h = harness({ dojo: true });
        const toMainMenu = vi.fn();
        h.loading.begin(Scenes.Dungeon, { retry: null, exit: toMainMenu });
        h.loading.markCreated(Scenes.Dungeon);
        const build = watch(h.call('buildDungeon', OWN, 1, true));
        await vi.advanceTimersByTimeAsync(ALL_WAITS);
        expect(h.loading.curtain()).toMatchObject({ stalled: true, canRetry: true, canExit: true, exitLabel: null });

        h.goOnline();
        h.loading.retry();
        await vi.advanceTimersByTimeAsync(0);
        expect(build.state).toBe('done');
        expect(h.built).toHaveBeenCalledExactlyOnceWith(OWN);
        h.loading.exit();
        expect(toMainMenu).toHaveBeenCalledOnce();
    });

    it('a player who left while the floor was loading is no missing tileset', async () => {
        const h = harness();
        const build = watch(h.call('buildDungeon', OWN, 1, true));
        h.leave();
        await vi.advanceTimersByTimeAsync(ALL_WAITS);

        expect(build.error).toBeInstanceOf(SceneLoadCancelled);
        expect(h.crashReports.captureDegradation).not.toHaveBeenCalled();
        expect(h.loading.curtain()).toBeNull();
    });

    it('wears the stand-in when that is what came back', async () => {
        const h = harness();
        vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: url.includes(TILESET_STAND_IN) })));
        const advance = watch(h.call('advanceFloor'));
        await vi.advanceTimersByTimeAsync(0);
        expect(advance.state).toBe('done');
        expect(h.built).toHaveBeenCalledExactlyOnceWith(TILESET_STAND_IN, 5);
    });
});
