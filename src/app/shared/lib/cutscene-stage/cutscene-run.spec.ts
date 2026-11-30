import { createRequire } from 'node:module';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { CutsceneCancelledError, SCENE_STATUS_SHUTDOWN, cutsceneRunFor, isCutsceneCancelled } from './cutscene-run';
import { CutsceneDirector, bodyGone } from './cutscene-director';
import { CutsceneStage, StageActor } from './cutscene-stage';
import { SceneLoadCancelled } from '../../../core/scenes/base/scene-load-cancelled';
import { bounded } from '../../../core/scenes/base/camera-fade';
import { setReducedMotionOverride } from '../motion/reduced-motion';
import type { PMDAnimationDriver } from '../pokemon-sprite/pmd-animation-driver';
import type { PokemonLoaderService } from '../pokemon-sprite/pokemon-loader.service';
import { CAMERA_FADE_EVENTS } from '../../../core/scenes/base/camera-fade-events';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

// The real bundle's scene states and scene events, from the vendor source
// (plain tables, no engine behind them), as `camera-rumble.spec.ts` reads it.
const require = createRequire(join(process.cwd(), 'package.json'));
const vendor = (path: string): unknown => require(join(process.cwd(), 'node_modules/phaser/src', path));
const SCENE_STATES = vendor('scene/const.js') as { SHUTDOWN: number };
const SCENE_EVENTS = vendor('scene/events/index.js') as { SHUTDOWN: string; DESTROY: string };

/**
 * Cutscenes interrupted by a scene change (Sentry, 2026-11-29, release
 * 2026.11.29+1c3040c): a cutscene step ran against a scene that had already
 * shut down. Phaser's camera manager has no `main` after a shutdown, so the
 * boss intro's whiteout read `fadeEffect` and `once` off undefined
 * (PMD-ONLINE-W and -V), and the boss reveal's "!" read the height of a
 * sprite whose texture frame had been destroyed (PMD-ONLINE-S). The square's
 * camera follow (PMD-ONLINE-T) is `district-story-interrupted.spec.ts`.
 *
 * The scene here is a hand-built stand-in that shuts down the way Phaser's
 * does, in the order that matters: its status goes to SHUTDOWN, the camera
 * manager drops `main`, then the event is emitted. Its tweens and timers
 * only finish when the spec says so, as a dead scene's never do.
 */

type Handlers = Record<string, (() => void)[]>;

function emitter() {
    const handlers: Handlers = {};
    const remove = (event: string, fn: () => void) => {
        handlers[event] = (handlers[event] ?? []).filter(h => h !== fn);
    };
    return {
        handlers,
        on: (event: string, fn: () => void) => void (handlers[event] ??= []).push(fn),
        once(event: string, fn: () => void) {
            const once = () => { remove(event, once); fn(); };
            (handlers[event] ??= []).push(once);
            // `off(event, fn)` must find the wrapped one, as Phaser's does.
            (once as { fn?: () => void }).fn = fn;
        },
        off(event: string, fn: () => void) {
            handlers[event] = (handlers[event] ?? []).filter(h => h !== fn && (h as { fn?: () => void }).fn !== fn);
        },
        emit: (event: string) => { for (const fn of [...(handlers[event] ?? [])]) fn(); },
        count: (event: string) => (handlers[event] ?? []).length,
    };
}

function liveScene() {
    const events = emitter();
    const camera = {
        ...emitter(),
        flashEffect: { alpha: 1, progress: 0, isRunning: false },
        fadeEffect: { alpha: 0, progress: 0, isRunning: false, direction: true },
        worldView: { x: 0, y: 0, width: 320, height: 180, right: 320, centerX: 160 },
        flash: vi.fn(),
        fadeIn: vi.fn(),
        fadeOut: vi.fn(),
        pan: vi.fn(),
        stopFollow: vi.fn(),
    };
    const timers: (() => void)[] = [];
    const tweens: { onComplete?: () => void }[] = [];
    const glyphs: { text: string; destroyed: boolean }[] = [];
    const cameras: { main?: typeof camera } = { main: camera };
    const sys = { settings: { status: 5 } };
    const scene = {
        events,
        sys,
        cameras,
        time: { delayedCall: (_ms: number, fn: () => void) => void timers.push(fn), now: 0 },
        tweens: { add: (config: { onComplete?: () => void }) => void tweens.push(config) },
        add: {
            text: (_x: number, _y: number, text: string) => {
                const glyph = {
                    text,
                    destroyed: false,
                    setText: () => glyph,
                    setOrigin: () => glyph,
                    setScale: () => glyph,
                    setDepth: () => glyph,
                    once: () => undefined,
                    destroy: () => void (glyph.destroyed = true),
                };
                glyphs.push(glyph);
                return glyph;
            },
            rectangle: () => ({ setDepth() { return this; }, destroy: vi.fn() }),
        },
    };
    /** Phaser's `Systems.shutdown`, as a cutscene sees it. */
    const shutdown = () => {
        sys.settings.status = SCENE_STATUS_SHUTDOWN;
        delete cameras.main;
        events.emit('shutdown');
    };
    /** The scene runs again (a restart, or the next visit). */
    const restart = () => {
        sys.settings.status = 5;
        cameras.main = camera;
    };
    return { scene: scene as unknown as Phaser.Scene, events, camera, timers, tweens, glyphs, shutdown, restart };
}

const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
};

/** Every unhandled rejection Node sees while `body` runs (a `void` step a scene cancelled must add none). */
async function unhandledDuring(body: () => Promise<void>): Promise<unknown[]> {
    const seen: unknown[] = [];
    const listener = (reason: unknown) => void seen.push(reason);
    process.on('unhandledRejection', listener);
    try {
        await body();
        // Node reports an unhandled rejection after the microtask queue drains.
        await new Promise(resolve => setTimeout(resolve, 0));
        await new Promise(resolve => setTimeout(resolve, 0));
    } finally {
        process.off('unhandledRejection', listener);
    }
    return seen;
}

afterEach(() => setReducedMotionOverride(undefined));

describe('the scene run (one abort signal per visit of a scene)', () => {
    it('reads the real bundle: the state a shut-down scene is in, and the two events it listens for', () => {
        expect(SCENE_STATUS_SHUTDOWN).toBe(SCENE_STATES.SHUTDOWN);
        expect([SCENE_EVENTS.SHUTDOWN, SCENE_EVENTS.DESTROY]).toEqual(['shutdown', 'destroy']);
    });

    it('is cancelled by the scene shutting down, and by it being destroyed', () => {
        const a = liveScene();
        const run = cutsceneRunFor(a.scene);
        expect(run.cancelled).toBe(false);
        a.shutdown();
        expect(run.cancelled).toBe(true);
        expect(() => run.check()).toThrow(CutsceneCancelledError);

        const b = liveScene();
        const destroyed = cutsceneRunFor(b.scene);
        b.events.emit('destroy');
        expect(destroyed.cancelled).toBe(true);
    });

    it('is ONE run for every director and stage of a visit, and a new one when the scene runs again', () => {
        const { scene, events, shutdown, restart } = liveScene();
        const first = new CutsceneDirector(scene);
        const second = new CutsceneDirector(scene);
        expect(first.run).toBe(second.run);
        expect(cutsceneRunFor(scene)).toBe(first.run);
        // One listener pair for the visit, however many directors (the lake makes one per bite).
        expect(events.count('shutdown')).toBe(1);
        shutdown();
        // Asked of the dead scene: the ended run, so a late step is cancelled at once.
        expect(new CutsceneDirector(scene).cancelled).toBe(true);
        expect(events.count('shutdown')).toBe(0);
        expect(events.count('destroy')).toBe(0);
        restart();
        const next = new CutsceneDirector(scene);
        expect(next.cancelled).toBe(false);
        expect(next.run).not.toBe(first.run);
    });

    it('is a scene-visit cancellation: what already reads SceneLoadCancelled reads this', () => {
        const error = new CutsceneCancelledError();
        expect(error).toBeInstanceOf(SceneLoadCancelled);
        expect(isCutsceneCancelled(error)).toBe(true);
        expect(isCutsceneCancelled(new SceneLoadCancelled())).toBe(false);
        expect(isCutsceneCancelled(new TypeError("Cannot read properties of undefined (reading 'fadeEffect')"))).toBe(false);
    });

    it('settles a step whose tween will never finish once the scene goes, and keeps a real fault a fault', async () => {
        const { scene, shutdown } = liveScene();
        const run = cutsceneRunFor(scene);
        const never = run.wait(new Promise<void>(() => undefined));
        const fault = run.wait(Promise.reject(new TypeError('a real bug')));
        await expect(fault).rejects.toThrow(TypeError);
        shutdown();
        await expect(never).rejects.toBeInstanceOf(CutsceneCancelledError);
    });

    it('leaves no unhandled rejection behind for a step nobody awaited (`void actor.walkTo`, `void bounded(pan)`)', async () => {
        const { scene, shutdown } = liveScene();
        const director = new CutsceneDirector(scene);
        const seen = await unhandledDuring(async () => {
            void director.panTo({ x: 1, y: 2 });
            void bounded(director.panTo({ x: 3, y: 4 }));
            void director.wait(500);
            shutdown();
            void director.fadeToWhite(400);
            await flush();
        });
        expect(seen).toEqual([]);
    });
});

describe('PMD-ONLINE-W / -V: the boss intro whiteout on a scene that has gone', () => {
    it('asked after the shutdown: no camera touched, rejected as cancelled rather than a TypeError', async () => {
        const { scene, camera, shutdown } = liveScene();
        const director = new CutsceneDirector(scene);
        shutdown();
        await expect(director.fadeToWhite(450)).rejects.toBeInstanceOf(CutsceneCancelledError);
        await expect(director.fadeFromWhite(700)).rejects.toBeInstanceOf(CutsceneCancelledError);
        await expect(director.flashWhite(1)).rejects.toBeInstanceOf(CutsceneCancelledError);
        await expect(director.stripeWipe(650)).rejects.toBeInstanceOf(CutsceneCancelledError);
        await expect(director.panTo({ x: 0, y: 0 })).rejects.toBeInstanceOf(CutsceneCancelledError);
        await expect(director.wait(250)).rejects.toBeInstanceOf(CutsceneCancelledError);
        expect(camera.fadeOut).not.toHaveBeenCalled();
        expect(camera.fadeIn).not.toHaveBeenCalled();
        expect(camera.flash).not.toHaveBeenCalled();
        expect(director.rumble('heavy', { reducedMotion: false })).toBe(0);
    });

    it('a camera with no `main` and no shutdown heard yet: the run ends there', async () => {
        const { scene } = liveScene();
        const director = new CutsceneDirector(scene);
        delete (scene.cameras as { main?: unknown }).main;
        await expect(director.fadeToWhite()).rejects.toBeInstanceOf(CutsceneCancelledError);
        expect(director.cancelled).toBe(true);
    });

    it('in flight when the scene goes: the promise waiting on the camera event settles, as cancelled', async () => {
        const { scene, camera, shutdown } = liveScene();
        const director = new CutsceneDirector(scene);
        const white = director.fadeToWhite(450);
        expect(camera.fadeOut).toHaveBeenCalledOnce();
        let settled = false;
        void white.catch(() => undefined).finally(() => { settled = true; });
        await flush();
        expect(settled).toBe(false);
        // FADE_OUT_COMPLETE never comes: the camera is destroyed with its scene.
        shutdown();
        await expect(white).rejects.toBeInstanceOf(CutsceneCancelledError);
    });

    it('a live camera still fades exactly as before', async () => {
        const { scene, camera } = liveScene();
        const director = new CutsceneDirector(scene);
        const white = director.fadeToWhite(450);
        camera.emit(CAMERA_FADE_EVENTS.outComplete);
        await expect(white).resolves.toBeUndefined();
        expect(camera.fadeOut).toHaveBeenCalledWith(450, 255, 255, 255);
    });
});

describe('PMD-ONLINE-S: the boss reveal "!" over a body that has gone', () => {
    it('a sprite whose texture frame was destroyed: no glyph, no sound, resolved (Frame.destroy leaves data null)', async () => {
        const { scene, glyphs } = liveScene();
        const onExclaim = vi.fn();
        const director = new CutsceneDirector(scene, { onExclaim });
        const boss = {
            x: 9, y: 4, scene, isDestroyed: false, frame: { data: null },
            get displayHeight(): number { throw new TypeError("Cannot read properties of null (reading 'sourceSize')"); },
        };
        await expect(director.exclaim(boss)).resolves.toBeUndefined();
        await expect(director.sparkle(boss)).resolves.toBeUndefined();
        expect(glyphs).toEqual([]);
        expect(onExclaim).not.toHaveBeenCalled();
    });

    it('a destroyed sprite (Phaser clears its scene) is gone too; a live one and a plain point are not', () => {
        expect(bodyGone({ x: 0, y: 0, scene: undefined, isDestroyed: true, frame: { data: {} } })).toBe(true);
        expect(bodyGone({ x: 0, y: 0, scene: undefined })).toBe(true);
        expect(bodyGone({ x: 0, y: 0, frame: null })).toBe(true);
        expect(bodyGone({ x: 0, y: 0, scene: {}, isDestroyed: false, frame: { data: { sourceSize: {} } } })).toBe(false);
        expect(bodyGone({ x: 0, y: 0, displayHeight: 30 })).toBe(false);
    });

    it('asked of a scene that has shut down: nothing drawn, resolved (a decoration never rejects)', async () => {
        const { scene, glyphs, shutdown } = liveScene();
        const director = new CutsceneDirector(scene);
        shutdown();
        await expect(director.exclaim({ x: 1, y: 2, displayHeight: 30 })).resolves.toBeUndefined();
        await expect(director.emote({ x: 1, y: 2 }, '…')).resolves.toBeUndefined();
        expect(glyphs).toEqual([]);
    });

    it('up when the scene goes: resolves then, though its tween and hold never finish', async () => {
        const { scene, glyphs, shutdown } = liveScene();
        const director = new CutsceneDirector(scene);
        const pop = director.exclaim({ x: 1, y: 2, displayHeight: 30 });
        expect(glyphs.map(glyph => glyph.text)).toEqual(['!']);
        shutdown();
        await expect(pop).resolves.toBeUndefined();
    });
});

describe('the stage on a scene that has gone', () => {
    function actorOn(scene: Phaser.Scene) {
        const driver = { playWalk: vi.fn(), setIdle: vi.fn() } as unknown as PMDAnimationDriver;
        const sprite = { x: 0, y: 0, displayWidth: 32, displayHeight: 32, setPosition: vi.fn() };
        return new StageActor(scene, driver, sprite as never, { setPosition: vi.fn() } as never);
    }

    it('a walk under way settles as cancelled, and one asked afterwards never starts', async () => {
        const { scene, tweens, shutdown } = liveScene();
        const actor = actorOn(scene);
        const walk = actor.walkTo({ x: 100, y: 0 });
        await flush();
        expect(tweens).toHaveLength(1);
        expect(actor.moving).toBe(true);
        shutdown();
        await expect(walk).rejects.toBeInstanceOf(CutsceneCancelledError);
        expect(actor.moving).toBe(false);
        await expect(actor.walkTo({ x: 0, y: 50 })).rejects.toBeInstanceOf(CutsceneCancelledError);
        await expect(actor.fadeTo(0, 300)).rejects.toBeInstanceOf(CutsceneCancelledError);
        expect(tweens).toHaveLength(1);
    });

    it('a spawn whose sprite finished loading after the shutdown builds nothing on the dead scene', async () => {
        const { scene, shutdown } = liveScene();
        let loaded!: (manager: unknown) => void;
        const loader = { loadPokemon: () => new Promise(resolve => { loaded = resolve; }) } as unknown as PokemonLoaderService;
        const stage = new CutsceneStage(scene, loader);
        const spawn = stage.spawn('Whiscash', { x: 10, y: 10 });
        await flush();
        shutdown();
        loaded({});
        await expect(spawn).rejects.toBeInstanceOf(CutsceneCancelledError);
        expect(stage.liveActors()).toEqual([]);
        expect(() => stage.offView({ side: 'west', y: 10 })).toThrow(CutsceneCancelledError);
    });
});
