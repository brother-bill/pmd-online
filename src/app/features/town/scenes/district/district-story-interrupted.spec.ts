import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { LandingScene } from './landing.scene';
import { DistrictScene } from './district.scene';
import { DistrictLightingVisit } from '../../../../core/scenes/district-kit/district-lighting';
import { CutsceneCancelledError, SCENE_STATUS_SHUTDOWN, cutsceneRunFor } from '../../../../shared/lib/cutscene-stage/cutscene-run';
import { StoryScript } from '../../../story/lib/story-script';
import type Phaser from 'phaser';

/**
 * PMD-ONLINE-T (Sentry, 2026-11-29): "Cannot read properties of undefined
 * (reading 'startFollow')" at restoreCameraFollow < restoreCamera <
 * runStoryScene < playingBeat < maybePlayPondUnlock < playArrival. The pond's
 * unlock scene was playing on the Landing when the scene shut down under it
 * (the story browser jumped, the player was pulled to another scene). Its
 * story box closed with the scene, the script went on, and its last step put
 * the camera back on a walker through a camera manager that no longer had a
 * `main`.
 *
 * Played for real over a hand-built Landing (a real district needs a Phaser
 * game): `maybePlayPondUnlock`, `runStoryScene`, the pond's own script
 * (`playPondUnlock`, its dialog-only form, since the stand-in's loader has no
 * sprite to give) and `DistrictScene.onShutdown`, shut down the way Phaser
 * does. Only the box and the scene's engine are stand-ins.
 */

const proto = LandingScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
const districtProto = DistrictScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;

function emitter() {
    const handlers = new Map<string, Set<(...args: unknown[]) => void>>();
    const api = {
        on: (event: string, fn: (...args: unknown[]) => void) => {
            if (!handlers.has(event)) handlers.set(event, new Set());
            handlers.get(event)!.add(fn);
            return api;
        },
        once: (event: string, fn: (...args: unknown[]) => void) => {
            const once = (...args: unknown[]) => { api.off(event, once); fn(...args); };
            (once as { fn?: unknown }).fn = fn;
            return api.on(event, once);
        },
        off: (event: string, fn: (...args: unknown[]) => void) => {
            for (const h of [...(handlers.get(event) ?? [])]) {
                if (h === fn || (h as { fn?: unknown }).fn === fn) handlers.get(event)!.delete(h);
            }
            return api;
        },
        emit: (event: string, ...args: unknown[]) => {
            for (const fn of [...(handlers.get(event) ?? [])]) fn(...args);
        },
        count: (event: string) => handlers.get(event)?.size ?? 0,
    };
    return api;
}

function landing() {
    const events = emitter();
    const camera = {
        ...emitter(),
        // The white flash's shaper listens on the camera's scene (`white-flash.ts`).
        scene: { events },
        flashEffect: { alpha: 1, progress: 0, isRunning: false },
        fadeEffect: { alpha: 0, progress: 0, isRunning: false, direction: true },
        flash: vi.fn(),
        startFollow: vi.fn(),
        followOffset: { x: 0, y: 0 },
        zoom: 1,
        worldView: { x: 0, y: 0, width: 640, height: 360 },
    };
    const cameras: { main?: typeof camera } = { main: camera };
    const sys = { settings: { status: 5 } };
    const status: { inCutscene?: number }[] = [];
    const reported: unknown[] = [];
    // The story box: a line stays open until the player reads it, or until
    // something closes the box (the scene's shutdown does, `onShutdown`).
    let closeBox: (() => void) | undefined;
    const lines: string[][] = [];
    const storySay = {
        currentSpeaker: () => null,
        say: vi.fn((batch: { text: string }[]) => {
            lines.push(batch.map(line => line.text));
            return new Promise<object>(resolve => { closeBox = () => { closeBox = undefined; resolve({}); }; });
        }),
        close: vi.fn(() => closeBox?.()),
    };
    const walker = { x: 300, y: 400, displayHeight: 32, scene: {}, setVisible: vi.fn(), destroy: vi.fn() };
    const player = { sprite: walker, shadow: { setVisible: vi.fn() }, inputLocked: false, destroy: vi.fn() };
    const recordStoryBeat = vi.fn(async () => undefined);
    const healPond = vi.fn(async () => undefined);
    const script = new StoryScript(
        { instant: (key: string) => key },
        { hero: { rosterId: 'hero', dexNo: 25, name: 'Pikachu', species: 'Pikachu' }, partner: { rosterId: 'p', dexNo: 4, name: 'Charmander', species: 'Charmander' } },
    );
    const scene = Object.assign(Object.create(LandingScene.prototype) as object, {
        scene: { key: 'DistrictSouth', isActive: () => sys.settings.status < SCENE_STATUS_SHUTDOWN },
        sys,
        events,
        cameras,
        game: { canvas: null },
        time: { delayedCall: (_ms: number, fn: () => void) => void fn(), now: 0 },
        tweens: { add: (config: { onComplete?: () => void }) => void config.onComplete?.() },
        lightingVisit: new DistrictLightingVisit(),
        player,
        cutsceneActive: false,
        beatInPlay: null,
        scoreClaim: null,
        pondUnlocked: false,
        pokemonLoader: { loadPokemon: async () => undefined },
        storySay,
        session: { updateLocalStatus: (next: { inCutscene?: number }) => void status.push(next) },
        portraits: { preloadPortraitsFor: async () => undefined },
        storyState: { cast: async () => null, speciesName: (species: string) => species },
        battleSfx: { play: vi.fn(async () => undefined) },
        crashReports: { reportRejection: () => (error: unknown) => void reported.push(error) },
        effectiveReducedMotion: () => true,
        storyScoreRow: () => undefined,
        hasPondBeat: async () => false,
        isPondOpen: async () => true,
        buildStoryScript: async () => script,
        stationAt: () => ({ x: 252, y: 476 }),
        districtStations: () => [],
        setStationSittersVisible: vi.fn(),
        refreshStationTints: vi.fn(),
        recordStoryBeat,
        healPond,
        // What `onShutdown` clears besides the story; none of it is this spec's.
        clickWalkState: { cancel: vi.fn() },
        districtLabels: new Set(),
        stationNpcs: new Map(),
        stationSitters: new Map(),
        swappableKeepers: new Set(),
        closePeerCard: vi.fn(),
        hideClickMarker: vi.fn(),
        clearInteractables: vi.fn(),
        placeSound: { stop: vi.fn(), isClaimed: () => false },
    });
    const self = scene as Record<string, unknown>;
    /** Phaser's `Systems.shutdown`, as the story sees it: the status, the camera manager, then the event. */
    const shutdown = () => {
        sys.settings.status = SCENE_STATUS_SHUTDOWN;
        delete cameras.main;
        events.emit('shutdown');
        districtProto['onShutdown'].call(scene);
    };
    const playPond = () => proto['maybePlayPondUnlock'].call(scene, null) as Promise<void>;
    return { scene, self, camera, cameras, events, status, reported, storySay, lines, player, recordStoryBeat, healPond, shutdown, playPond, readLine: () => closeBox?.() };
}

/** Until the scene has put its first line in the box (portraits, the flash and the cast load come first). */
const firstLine = (h: { lines: string[][] }) => vi.waitFor(() => expect(h.lines).toHaveLength(1));

describe('PMD-ONLINE-T: the pond unlock scene, cut short by its scene shutting down', () => {
    it('stops at the open line: no camera call on the dead scene, nothing reported but the cancellation', async () => {
        const h = landing();
        const playing = h.playPond();
        await firstLine(h);
        // The dialog-only form is up: the narrator and Whiscash's four lines.
        expect(h.lines).toHaveLength(1);
        expect(h.self['cutsceneActive']).toBe(true);
        expect(h.player.inputLocked).toBe(true);

        h.shutdown();
        await playing;

        // The old failure: `restoreCameraFollow` read `startFollow` off a camera manager with no `main`.
        expect(h.reported.every(error => error instanceof CutsceneCancelledError)).toBe(true);
        expect(h.camera.startFollow).not.toHaveBeenCalled();
        // No line after the one that was open, and no heal waited for on the dead scene.
        expect(h.lines).toHaveLength(1);
    });

    it('leaves nothing stuck: the beat stays due, the box is shut, the party bit is down, the run is let go', async () => {
        const h = landing();
        const playing = h.playPond();
        await firstLine(h);
        h.shutdown();
        await playing;

        // Story flags: the scene did not play, so its beat is not recorded and the pond plays it next visit.
        expect(h.recordStoryBeat).not.toHaveBeenCalled();
        expect(h.self['pondUnlocked']).toBe(false);
        expect(h.self['refreshStationTints']).not.toHaveBeenCalled();
        // The box is not left up over the next scene.
        expect(h.storySay.close).toHaveBeenCalled();
        // Input and the party's "in a scene" bit.
        expect(h.self['cutsceneActive']).toBe(false);
        expect(h.status.at(-1)).toEqual({ inCutscene: 0 });
        // The run's lines and the talk staging's frame listener went with it.
        expect(h.self['storyRunInPlay']).toBeUndefined();
        expect(h.events.count('update')).toBe(0);
        expect(h.self['beatInPlay']).toBeNull();
    });

    it('ended by a debug rebuild while the map still stands: the box shut, input and camera back, the beat still due', async () => {
        const h = landing();
        const playing = h.playPond();
        await firstLine(h);
        // `BaseScene.rebuildDebugScene` ends the visit's run before it restarts the scene.
        cutsceneRunFor(h.scene as unknown as Phaser.Scene).cancel();
        await playing;

        expect(h.reported.every(error => error instanceof CutsceneCancelledError)).toBe(true);
        expect(h.storySay.close).toHaveBeenCalled();
        expect(h.recordStoryBeat).not.toHaveBeenCalled();
        expect(h.self['cutsceneActive']).toBe(false);
        expect(h.player.inputLocked).toBe(false);
        expect(h.status.at(-1)).toEqual({ inCutscene: 0 });
        expect(h.camera.startFollow).toHaveBeenCalledWith(h.player.sprite, true, 0.1, 0.1, 0, 0);
    });

    it('the same scene played to the end on a live map still records its beat and gives the camera back', async () => {
        const h = landing();
        const playing = h.playPond();
        await firstLine(h);
        h.readLine();
        await playing;
        expect(h.reported).toEqual([]);
        expect(h.recordStoryBeat).toHaveBeenCalledWith(null, 'square.pond');
        expect(h.camera.startFollow).toHaveBeenCalledWith(h.player.sprite, true, 0.1, 0.1, 0, 0);
        expect(h.self['cutsceneActive']).toBe(false);
        expect(h.player.inputLocked).toBe(false);
        expect(h.status.at(-1)).toEqual({ inCutscene: 0 });
    });
}, 10_000);

describe('restoreCameraFollow on a scene that has gone', () => {
    it('does nothing once the camera manager has no main camera, or the walker is destroyed', () => {
        const h = landing();
        delete h.cameras.main;
        expect(() => districtProto['restoreCameraFollow'].call(h.scene)).not.toThrow();

        const live = landing();
        (live.player.sprite as { scene?: unknown }).scene = undefined;
        districtProto['restoreCameraFollow'].call(live.scene);
        expect(live.camera.startFollow).not.toHaveBeenCalled();
    });
});
