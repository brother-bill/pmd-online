import { describe, expect, it, vi } from 'vitest';
import Phaser from 'phaser';

import { DungeonScene } from './dungeon.scene';

/**
 * A second trip into the dungeon does not run the first trip's frame
 * listeners again (audit PMD-03, 2026-11).
 *
 * The scene is made once (`ensureScene`) and every handoff
 * keeps it (`remove: false`), so each visit runs `onCreate` again on the SAME
 * `events` emitter. Its eight `update`/`postupdate` listeners were raw
 * `this.events.on` closures that nothing removed before `handleDestroy`, so
 * after N entries every frame ran N copies of the party-presence sync, the
 * darkness mask and the weather overlay (which then animated N times as
 * fast). They go through `BaseScene.onFrame` now, and `handleShutdown`
 * takes them off.
 *
 * These drive the real `onCreate` and the real `BaseScene.handleShutdown`,
 * twice, over a fake scene built on the prototype (as
 * `story-run-tileset.spec.ts` does) with a real emitter from the Phaser
 * stub. What `onCreate` builds besides the listeners is not the subject: the
 * floor build, the leader and the turn system are stubs, and so are the
 * scene's own teardown and the base class's sweep-up.
 */
type FrameEvent = 'update' | 'postupdate';

function fakeScene() {
    const events = new Phaser.Events.EventEmitter();
    const frameWork = {
        syncPartyPresence: vi.fn(),
        syncDarknessLayer: vi.fn(),
        updateTurnClocks: vi.fn(),
    };
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        events,
        busSubscriptions: [],
        logger: { info: () => {} },
        // ── what onCreate reads ──
        unstuck: { register: () => () => {} },
        cameras: { main: { setAlpha: vi.fn(), setZoom: vi.fn(), zoom: 1 } },
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        currentMapName: 'TinyWoods',
        run: { peekResumeFloor: () => null, isActive: () => false },
        buildDungeon: vi.fn(async () => undefined),
        leaderSpriteVariant: () => ({}),
        pokemonLoader: { unloadAllExcept: vi.fn() },
        loadInitialLeader: vi.fn(async () => undefined),
        particleLoader: { initFromCache: vi.fn() },
        sheetLoader: { initFromCache: vi.fn() },
        dungeonGenerationResult: {
            generationSteps: [{ dungeon_generation_info: { player_spawn_x: 3, player_spawn_y: 4 } }],
        },
        resolveMpSpawn: (x: number, y: number) => ({ x, y }),
        spawnLeader: vi.fn(),
        followLeader: vi.fn(),
        input: { on: vi.fn(), off: vi.fn(), pointer1: undefined, pointer2: undefined },
        // The pinch check asks whether both fingers came down on the canvas
        // (pinchingOnCanvas), so the frame reads the game's canvas.
        game: { canvas: document.createElement('canvas') },
        battleSfx: { preload: vi.fn() },
        initTurnSystem: vi.fn(async () => undefined),
        announceFloorEntry: vi.fn(),
        setupEventHandlers: vi.fn(),
        // ── what one frame of those listeners reads ──
        // `bossFloor` and `floorEncounter` are lazy getters on the prototype;
        // the two `…Controller` fields are what they read.
        bossFloorController: { bossScene: null, pollHiding: vi.fn() },
        zoomUnlocked: () => true,
        syncPartyPresence: frameWork.syncPartyPresence,
        syncDarknessLayer: frameWork.syncDarknessLayer,
        updateTurnClocks: frameWork.updateTurnClocks,
        dungeonTurnStore: { currentWeather: () => null, mapWalkRequest: () => null },
        // The Mega glow's frame reads the clock (`syncMegaGlows`).
        time: { now: 0 },
        // The weather's frame asks whether this is a party floor (floor-weather.ts).
        session: { isActive: () => false },
        // The walk-up prompt's frame keeps the ground menu's Stairs row in step;
        // the buffered-action cancel (owner 2026-12-06) reads the slot.
        dungeonActionService: {
            setStairsOffer: vi.fn(),
            setStairsHere: vi.fn(),
            buffered: () => null,
            cancelled: () => null,
            cancelBuffered: () => null,
        },
        // …and its Fish row (doc 27 §2.3).
        floorFishingController: { hereNow: () => false },
        fishingSpot: { setHere: vi.fn() },
        pollMonsterHouseCleared: vi.fn(),
        floorEncounterController: { poll: vi.fn() },
        pollTutorialMoments: vi.fn(),
        frameDetourRoom: vi.fn(),
        frameHudBar: vi.fn(),
        // ── the teardown that is not the subject ──
        onShutdown: vi.fn(),
        cleanupScene: vi.fn(),
    }) as unknown as DungeonScene;
    const phases = scene as unknown as {
        onCreate(): Promise<void>;
        handleShutdown(): void;
        weatherOverlay?: { update(delta: number): void };
        pointerWalk?: { tick(): void; dispose(): void };
        bufferCancel?: { tick(): void; dispose(): void };
    };
    return { scene, phases, events, frameWork };
}

const count = (events: Phaser.Events.EventEmitter, event: FrameEvent) => events.listenerCount(event);

describe('the dungeon scene\'s frame listeners belong to one visit (audit PMD-03)', () => {
    it('a visit adds the same listeners as the one before it, and its shutdown takes them all off', async () => {
        const { phases, events } = fakeScene();

        await phases.onCreate();
        const first = { update: count(events, 'update'), postupdate: count(events, 'postupdate') };
        // The pinch, the click walk's cancel poll, the buffered-action cancel
        // and the minimap ask (#4540, one listener), the walk-up
        // prompt, the presence, the Mega glow (`syncMegaGlows`), the room
        // poll, the weather, the darkness, a wild shiny's first sight and the
        // detour framing; the bubbles' glue and the turn clocks.
        expect(first).toEqual({ update: 10, postupdate: 2 });

        phases.handleShutdown();
        expect(count(events, 'update')).toBe(0);
        expect(count(events, 'postupdate')).toBe(0);

        await phases.onCreate();
        expect({ update: count(events, 'update'), postupdate: count(events, 'postupdate') }).toEqual(first);

        phases.handleShutdown();
        expect(count(events, 'update')).toBe(0);
        expect(count(events, 'postupdate')).toBe(0);
        phases.pointerWalk?.dispose();
        phases.bufferCancel?.dispose();
    });

    it('after two trips a frame runs each piece of per-frame work once', async () => {
        const { phases, events, frameWork } = fakeScene();
        await phases.onCreate();
        phases.handleShutdown();
        await phases.onCreate();
        // The weather overlay this visit built is the one the frame steps.
        const step = vi.spyOn(phases.weatherOverlay!, 'update');
        const tick = vi.spyOn(phases.pointerWalk!, 'tick');
        const cancelTick = vi.spyOn(phases.bufferCancel!, 'tick');

        events.emit('update', 1000, 16);
        events.emit('postupdate', 1000, 16);

        expect(frameWork.syncPartyPresence).toHaveBeenCalledTimes(1);
        expect(frameWork.syncDarknessLayer).toHaveBeenCalledTimes(1);
        expect(frameWork.updateTurnClocks).toHaveBeenCalledTimes(1);
        // Time-integrating work at the frame's own rate, not twice as fast.
        expect(step).toHaveBeenCalledExactlyOnceWith(16);
        // The click walk this visit built is polled once a frame, and the
        // last visit's is gone.
        expect(tick).toHaveBeenCalledOnce();
        // So is the buffered-action cancel.
        expect(cancelTick).toHaveBeenCalledOnce();
        phases.handleShutdown();
        // `onShutdown` is stubbed here; the real one disposes both, taking
        // their window listeners off.
        phases.pointerWalk?.dispose();
        phases.bufferCancel?.dispose();
    });
});
