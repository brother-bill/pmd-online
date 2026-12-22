import { vi } from 'vitest';
import Phaser from 'phaser';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { Injector, runInInjectionContext } from '@angular/core';
import { BaseScene, clearStaleIncomingTransition, type SceneFrameEvent } from './base.scene';
import { BALANCE } from '../../../shared/config/balance.config';
import { SceneService } from '../../services/scene/scene.service';
import { InjectableService } from '../../services/injectable/injectable.service';
import { SceneCatalog } from '../scene-catalog';
import { LoggerService } from '../../services/logger/logger.service';
import { CrashReportService } from '../../services/crash-report/crash-report.service';
import { AppEvents, EventBus } from '../../../shared/events';
import type { EventMap } from '../../../shared/events';
import { CutsceneCancelledError, cutsceneRunFor } from '../../../shared/lib/cutscene-stage/cutscene-run';
import { COLLIDER_MARKERS } from './collider-markers';

class TestScene extends BaseScene {
    /** Every teardown step this scene ran, in the order it ran them. */
    readonly teardown: string[] = [];

    constructor() {
        super({ key: 'test' });
    }

    listen<K extends keyof EventMap>(event: K, fn: (args: EventMap[K]) => void): void {
        this.onBus(event, fn);
    }

    frame(event: SceneFrameEvent, fn: () => void): () => void {
        return this.onFrame(event, fn);
    }

    track<T>(work: Promise<T>, label: string): Promise<T> {
        return this.trackDebugLifecycle(work, false, label);
    }

    restart(data?: object): boolean {
        return this.restartVisit(data);
    }

    get leaving(): boolean {
        return this.handingOff;
    }

    /** Set to make this scene's own teardown throw. */
    shutdownThrows = false;

    shutdownNow(): void {
        (this as unknown as { handleShutdown(): void }).handleShutdown();
    }

    destroyNow(): void {
        (this as unknown as { handleDestroy(): void }).handleDestroy();
    }

    protected override onShutdown(): void {
        this.teardown.push('onShutdown');
        if (this.shutdownThrows) throw new Error('teardown failed');
    }

    protected override onDestroy(): void {
        this.teardown.push('onDestroy');
    }
}

/**
 * Every scene this file has made, so teardown can shut down the ones a test
 * deliberately left alive.
 */
const liveScenes: TestScene[] = [];

function createScene(captureDegradation: CrashReportService['captureDegradation'] = () => undefined): TestScene {
    const injector = Injector.create({
        providers: [
            { provide: SceneService, useValue: { setCurrentScene: () => {} } },
            { provide: InjectableService, useValue: {} },
            { provide: SceneCatalog, useValue: new SceneCatalog() },
            { provide: LoggerService, useValue: { info: () => {}, warn: () => {} } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined, captureDegradation } },
        ],
    });
    const scene = runInInjectionContext(injector, () => new TestScene());
    // Stub the Phaser.Scene systems cleanupScene()/handleShutdown() touch.
    // The display list records itself so a test can see WHEN it was emptied.
    Object.assign(scene as unknown as Record<string, unknown>, {
        sound: { stopAll: () => {} },
        tweens: { killAll: () => {} },
        anims: { pauseAll: () => {} },
        time: { removeAllEvents: () => {} },
        children: {
            list: [] as { destroy(): void }[],
            removeAll(destroyChild?: boolean) {
                scene.teardown.push('cleanupScene');
                if (destroyChild) for (const child of this.list.splice(0)) child.destroy();
            },
        },
        events: { on: () => {}, off: () => {}, removeAllListeners: () => {} },
    });
    liveScenes.push(scene);
    return scene;
}

describe('BaseScene onBus cleanup', () => {
    /**
     * Two of the three assertions below are NEGATIVE — "this listener did not
     * run after shutdown" — and nothing can fail on an emitter that calls
     * nobody. They therefore say something only because the shared
     * `phaser.mock.ts` factory gives `EventBus` real delivery; this file used
     * to patch `on`/`off`/`emit` onto the singleton itself to get that.
     */
    afterEach(() => {
        // Shut down whatever a test left alive, then clear the bus so a
        // listener can never leak into the next test.
        while (liveScenes.length > 0) liveScenes.pop()?.shutdownNow();
        EventBus.removeAllListeners();
    });

    it('keeps the incoming scene’s listeners when the outgoing scene shuts down', () => {
        // During a Phaser transition both scenes are alive: B inits before A
        // shuts down. A's shutdown must not strip B's shared-event listeners.
        const sceneA = createScene();
        const sceneB = createScene();
        const fnA = vi.fn();
        const fnB = vi.fn();
        sceneA.listen(AppEvents.DUNGEON_CHANGED, fnA);
        sceneB.listen(AppEvents.DUNGEON_CHANGED, fnB);

        sceneA.shutdownNow();
        EventBus.emit(AppEvents.DUNGEON_CHANGED, { mapName: 'tiny-woods' });

        expect(fnA).not.toHaveBeenCalled();
        expect(fnB).toHaveBeenCalledTimes(1);
        expect(fnB).toHaveBeenCalledWith({ mapName: 'tiny-woods' });
    });

    it('still removes a scene’s own listeners on its shutdown', () => {
        const scene = createScene();
        const fn = vi.fn();
        scene.listen(AppEvents.DUNGEON_CHANGED, fn);

        scene.shutdownNow();
        EventBus.emit(AppEvents.DUNGEON_CHANGED, { mapName: 'tiny-woods' });

        expect(fn).not.toHaveBeenCalled();
    });

    it('cleans up every subscription, including several on the same event', () => {
        const scene = createScene();
        const first = vi.fn();
        const second = vi.fn();
        scene.listen(AppEvents.DUNGEON_CHANGED, first);
        scene.listen(AppEvents.DUNGEON_CHANGED, second);
        scene.listen(AppEvents.RETURN_TO_HUB, first);

        scene.shutdownNow();
        EventBus.emit(AppEvents.DUNGEON_CHANGED, { mapName: 'tiny-woods' });

        expect(first).not.toHaveBeenCalled();
        expect(second).not.toHaveBeenCalled();
    });
});

/**
 * A scene is reused across visits (`ensureScene`, and
 * transitions with `remove: false`), so a frame listener a visit adds has to
 * go when that visit does, or the next visit runs it twice (audit PMD-03).
 * These give the scene a real emitter, since the subject is what is left on it.
 */
describe('BaseScene onFrame cleanup', () => {
    afterEach(() => {
        while (liveScenes.length > 0) liveScenes.pop()?.shutdownNow();
    });

    function withEmitter(): { scene: TestScene; events: Phaser.Events.EventEmitter } {
        const scene = createScene();
        const events = new Phaser.Events.EventEmitter();
        (scene as unknown as { events: Phaser.Events.EventEmitter }).events = events;
        return { scene, events };
    }

    it('removes every frame listener of the visit on its shutdown, and only those', () => {
        const { scene, events } = withEmitter();
        const tick = vi.fn();
        const follow = vi.fn();
        const pre = vi.fn();
        // Somebody else's listener on the same emitter (a layer that owns it).
        const layer = vi.fn();
        events.on('update', layer);
        scene.frame('update', tick);
        scene.frame('postupdate', follow);
        scene.frame('preupdate', pre);

        scene.shutdownNow();
        for (const event of ['preupdate', 'update', 'postupdate']) events.emit(event, 0, 16);

        expect(tick).not.toHaveBeenCalled();
        expect(follow).not.toHaveBeenCalled();
        expect(pre).not.toHaveBeenCalled();
        expect(layer).toHaveBeenCalledTimes(1);
    });

    it('a second visit adding the same listeners runs each once a frame', () => {
        const { scene, events } = withEmitter();
        const tick = vi.fn();
        scene.frame('update', tick);
        scene.shutdownNow();
        scene.frame('update', tick);

        events.emit('update', 0, 16);

        expect(tick).toHaveBeenCalledTimes(1);
        expect(events.listenerCount('update')).toBe(1);
    });

    it('takes them off even when the scene\'s own teardown throws', () => {
        const { scene, events } = withEmitter();
        scene.frame('update', vi.fn());
        scene.shutdownThrows = true;

        expect(() => scene.shutdownNow()).toThrow('teardown failed');
        expect(events.listenerCount('update')).toBe(0);
        scene.shutdownThrows = false;
    });

    it('the handle removes one listener early, once, and never a later visit\'s', () => {
        const { scene, events } = withEmitter();
        const tick = vi.fn();
        const stop = scene.frame('update', tick);
        stop();
        stop();
        expect(events.listenerCount('update')).toBe(0);

        const stale = scene.frame('update', tick);
        scene.shutdownNow();
        scene.frame('update', tick);
        stale();

        events.emit('update', 0, 16);
        expect(tick).toHaveBeenCalledTimes(1);
    });
});

/**
 * The ordering every scene's `onShutdown` is written against: its own
 * objects are still alive while it tears itself down, and `cleanupScene()`
 * — whose `children.removeAll(true)` destroys the entire display list — is
 * the sweep-up afterwards. Reversed (as it was until 2026-09-20), a
 * teardown that touches a destroyed object throws, and the throw skips the
 * rest of that scene's teardown. See `BaseScene.handleShutdown`.
 */
describe('BaseScene teardown ordering', () => {
    afterEach(() => {
        while (liveScenes.length > 0) liveScenes.pop()?.shutdownNow();
        EventBus.removeAllListeners();
    });

    it('runs the scene’s own shutdown before emptying the display list', () => {
        const scene = createScene();

        scene.shutdownNow();

        expect(scene.teardown).toEqual(['onShutdown', 'cleanupScene']);
    });

    it('leaves the game’s animations alone on the way out', () => {
        // `scene.anims` is the GAME's manager. Pausing it from a teardown froze
        // whatever the incoming scene had just made in its create (a 0ms
        // transition creates it first) — the beach cold open's water, on the
        // menu's shutdown — and nothing ever resumed it.
        const scene = createScene();
        const anims = (scene as unknown as { anims: { pauseAll: () => void } }).anims;
        const pauseAll = vi.spyOn(anims, 'pauseAll');

        scene.shutdownNow();
        scene.destroyNow();

        expect(pauseAll).not.toHaveBeenCalled();
    });

    it('runs the scene’s own destroy before emptying the display list', () => {
        const scene = createScene();

        scene.destroyNow();

        expect(scene.teardown).toEqual(['onDestroy', 'cleanupScene']);
    });

    it('leaves a scene’s objects usable throughout its teardown', () => {
        // The 2026-09-20 crash in miniature: Phaser's `Sprite.preDestroy()`
        // is `this.anims.destroy(); this.anims = undefined`, so a sprite the
        // display list has destroyed throws on `anims.stop()` — and the
        // throw is what cost the teardown the `roomWatcher.destroy()` below.
        const sprite = {
            anims: { stop: vi.fn() } as { stop: () => void } | undefined,
            destroy() {
                this.anims = undefined;
            },
        };
        const watcher = { destroy: vi.fn() };
        const scene = createScene();
        (scene as unknown as { children: { list: unknown[] } }).children.list.push(sprite);
        let already = false; // afterEach shuts every scene down a second time
        Object.assign(scene as unknown as Record<string, unknown>, {
            onShutdown() {
                if (already) return;
                already = true;
                const anims = sprite.anims;
                // What Phaser throws here, thrown the same way: a teardown
                // holding a destroyed sprite does not get to stop it.
                if (!anims) throw new TypeError('anims is undefined');
                anims.stop();
                watcher.destroy();
                scene.teardown.push('onShutdown');
            },
        });

        expect(() => scene.shutdownNow()).not.toThrow();
        expect(scene.teardown).toEqual(['onShutdown', 'cleanupScene']);
        expect(sprite.anims).toBeUndefined(); // the sweep-up still ran
        expect(watcher.destroy).toHaveBeenCalledTimes(1);
    });
});


describe('BaseScene debug rebuild readiness', () => {
    afterEach(() => { while (liveScenes.length) liveScenes.pop()?.shutdownNow(); });

    it('does not treat init publication or CREATE as async visit readiness', async () => {
        const scene = createScene();
        let finish!: () => void;
        Object.assign(scene, {
            scene: { key: 'test' },
            onCreate: () => new Promise<void>(resolve => (finish = resolve)),
        });
        const debug = scene as unknown as { debugLifecyclePending?: boolean; settleDebugLifecycle(): Promise<void> };
        scene.init();
        expect(debug.debugLifecyclePending).toBe(true);
        scene.create();
        let done = false;
        const ready = debug.settleDebugLifecycle().then(() => { done = true; });
        await Promise.resolve();
        expect(done).toBe(false);
        finish();
        await ready;
        expect(debug.debugLifecyclePending).toBe(false);
    });

    it('waits for the old continuation before restart and the new async create after CREATE', async () => {
        const scene = createScene();
        let finishOld!: () => void;
        let finishNew!: () => void;
        const old = new Promise<void>(resolve => (finishOld = resolve));
        const fresh = new Promise<void>(resolve => (finishNew = resolve));
        let inputLocked = true;
        const continuation = vi.fn();
        let visit = 0;
        Object.assign(scene, {
            events: new Phaser.Events.EventEmitter(),
            scene: {
                key: 'test',
                restart: vi.fn(() => {
                    inputLocked = true;
                    scene.create();
                    scene.events.emit(Phaser.Scenes.Events.CREATE);
                }),
            },
            onCreate: async () => {
                await (visit++ === 0 ? old : fresh);
                continuation();
                inputLocked = false;
            },
        });
        scene.create();
        let done = false;
        const rebuild = scene.rebuildDebugScene().then(() => { done = true; });
        await Promise.resolve();
        expect(scene.scene.restart).not.toHaveBeenCalled();
        finishOld();
        for (let i = 0; i < 10; i++) await Promise.resolve();
        expect(scene.scene.restart).toHaveBeenCalledOnce();
        expect(done).toBe(false);
        expect(inputLocked).toBe(true);
        expect(continuation).toHaveBeenCalledOnce();
        finishNew();
        await rebuild;
        expect(inputLocked).toBe(false);
        expect(continuation).toHaveBeenCalledTimes(2);
    });
});


describe('BaseScene abandoned and failed visit readiness', () => {
    afterEach(() => { while (liveScenes.length) liveScenes.pop()?.shutdownNow(); });

    it('reports the captured task visit when an outgoing create resolves after re-entry', async () => {
        const scene = createScene();
        const events = new Phaser.Events.EventEmitter();
        const changes: { event: string; visit: number }[] = [];
        events.on('debug-lifecycle', (change: { event: string; visit: number }) => changes.push(change));
        let finish!: () => void;
        const oldCreate = new Promise<void>(resolve => { finish = resolve; });
        let creates = 0;
        Object.assign(scene, {
            events, scene: { key: 'test' },
            onCreate: () => ++creates === 1 ? oldCreate : undefined,
        });
        scene.init();
        scene.create();
        scene.shutdownNow();
        scene.init();
        scene.create();
        for (let i = 0; i < 5; i++) await Promise.resolve();
        expect(scene.debugLifecycleVisit).toBe(2);
        expect(scene.debugLifecycleTaskOwners).toEqual([
            { label: 'pre-create', visit: 1 }, { label: 'create', visit: 1 },
        ]);
        finish();
        await scene.settleDebugLifecycle();
        expect(scene.debugLifecycleTaskOwners).toEqual([]);
        expect(changes).toContainEqual({ event: 'shutdown', visit: 1 });
        expect(changes).toContainEqual({ event: 'resolved: create', visit: 1 });
        expect(changes).toContainEqual({ event: 'resolved: create', visit: 2 });
    });

    it('settles a shutdown during preload without waiting for a CREATE that will never fire', async () => {
        const scene = createScene();
        Object.assign(scene, { scene: { key: 'test' } });
        scene.init();
        const ready = scene.settleDebugLifecycle();
        scene.shutdownNow();
        await ready;
        expect(scene.debugLifecyclePending).toBe(false);
        scene.init();
        expect(scene.debugLifecyclePending).toBe(true);
        scene.create();
        await scene.settleDebugLifecycle();
        expect(scene.debugLifecyclePending).toBe(false);
    });

    it('a debug rebuild ends a story still waiting on its line, rather than waiting for a reader who is not coming', async () => {
        const scene = createScene();
        const events = new Phaser.Events.EventEmitter();
        const restart = vi.fn(() => events.emit(Phaser.Scenes.Events.CREATE));
        Object.assign(scene, { events, scene: { key: 'test', restart } });
        const run = cutsceneRunFor(scene as unknown as Phaser.Scene);
        // A story's line in the box: it settles when read, or when its run ends.
        const story = scene.track(run.wait(new Promise<void>(() => undefined)), 'story');
        void story.catch(() => undefined);
        await scene.rebuildDebugScene();
        expect(restart).toHaveBeenCalledOnce();
        await expect(story).rejects.toBeInstanceOf(CutsceneCancelledError);
        // The rebuilt visit gets a run of its own.
        expect(cutsceneRunFor(scene as unknown as Phaser.Scene).cancelled).toBe(false);
    });

    it('a story its scene cancelled is not a lifecycle failure: the reset that shut it down settles (cutscene-run.ts)', async () => {
        const scene = createScene();
        const events = new Phaser.Events.EventEmitter();
        const changes: string[] = [];
        events.on('debug-lifecycle', (change: { event: string }) => changes.push(change.event));
        Object.assign(scene, { events, scene: { key: 'test' } });
        const story = scene.track(Promise.reject(new CutsceneCancelledError()), 'story');
        // The production caller still sees the cancellation, and ends on it.
        await expect(story).rejects.toBeInstanceOf(CutsceneCancelledError);
        await expect(scene.settleDebugLifecycle()).resolves.toBeUndefined();
        expect(changes).toContain('cancelled: story');

        // A real fault in the same seat still fails the settle.
        void scene.track(Promise.reject(new Error('scene broke')), 'story').catch(() => undefined);
        await Promise.resolve();
        await expect(scene.settleDebugLifecycle()).rejects.toThrow('scene broke');
    });

    it('reports preload failure without leaving a readiness promise waiting for CREATE', async () => {
        const scene = createScene();
        Object.assign(scene, { onPreload: () => { throw new Error('preload failed'); } });
        scene.init();
        expect(() => scene.preload()).toThrow('preload failed');
        await expect(scene.settleDebugLifecycle()).rejects.toThrow('preload failed');
        expect(scene.debugLifecyclePending).toBe(false);
    });

    it('records synchronous create failure and rejects readiness instead of deadlocking', async () => {
        const scene = createScene();
        const failure = new Error('create failed');
        Object.assign(scene, { scene: { key: 'test' }, onCreate: () => { throw failure; } });
        scene.init();
        expect(() => scene.create()).toThrow('create failed');
        await expect(scene.settleDebugLifecycle()).rejects.toThrow('create failed');
        await Promise.resolve();
        expect(scene.debugLifecyclePending).toBe(false);
    });
});

describe('BaseScene preload request bound (nightly run 44364007468)', () => {
    afterEach(() => { while (liveScenes.length) liveScenes.pop()?.shutdownNow(); });

    it('gives every file the preload queued a request bound, and keeps one a file already has', () => {
        const scene = createScene();
        const painting = { xhrSettings: { timeout: 0 } };
        const bounded = { xhrSettings: { timeout: 5_000 } };
        Object.assign(scene, { load: { list: new Set([painting, bounded]) } });
        scene.preload();
        expect(painting.xhrSettings.timeout).toBe(BALANCE.sceneLoading.fileTimeoutMs);
        expect(bounded.xhrSettings.timeout).toBe(5_000);
    });
});

describe('BaseScene restart during a handoff', () => {
    afterEach(() => { while (liveScenes.length) liveScenes.pop()?.shutdownNow(); });

    function withSystems(scene: TestScene, systems: { incoming: boolean; outgoing: boolean }) {
        const restarts: unknown[] = [];
        Object.assign(scene, {
            sys: {
                settings: { isTransition: systems.incoming },
                isTransitioning: () => systems.incoming || systems.outgoing,
            },
            scene: { key: 'test', restart: (data?: object) => restarts.push(data) },
        });
        return restarts;
    }

    it('restarts a scene that is not leaving', () => {
        const scene = createScene();
        const restarts = withSystems(scene, { incoming: false, outgoing: false });
        expect(scene.restart({ from: 'hub' })).toBe(true);
        expect(restarts).toEqual([{ from: 'hub' }]);
    });

    it('still restarts a scene something is transitioning INTO (a first-frame restage)', () => {
        const scene = createScene();
        const restarts = withSystems(scene, { incoming: true, outgoing: false });
        expect(scene.leaving).toBe(false);
        expect(scene.restart({})).toBe(true);
        expect(restarts).toHaveLength(1);
    });

    it('drops a restart while Phaser\'s transition OUT is pending: it would drop the transition', () => {
        const scene = createScene();
        const restarts = withSystems(scene, { incoming: false, outgoing: true });
        expect(scene.leaving).toBe(true);
        expect(scene.restart({})).toBe(false);
        expect(restarts).toEqual([]);
    });

    it('drops a restart while transitionTo is still resolving its target, and allows one after', async () => {
        const scene = createScene();
        const restarts = withSystems(scene, { incoming: false, outgoing: false });
        let arrive!: (value: never) => void;
        const chunk = new Promise<never>(resolve => { arrive = resolve; });
        const events = new Phaser.Events.EventEmitter();
        Object.assign(scene, {
            events,
            load: { state: 0 },
            sceneCatalog: { resolve: () => chunk },
        });
        const handoff = scene.transitionTo('elsewhere' as never);
        expect(scene.leaving).toBe(true);
        expect(scene.restart({})).toBe(false);
        // The visit ends (a shutdown cancels it): the hold goes with it.
        events.emit('shutdown');
        await handoff;
        expect(scene.leaving).toBe(false);
        expect(scene.restart({})).toBe(true);
        expect(restarts).toHaveLength(1);
        void arrive;
    });
});

describe('BaseScene handing off: its objects stop stepping (Sentry PMD-ONLINE-J)', () => {
    afterEach(() => { while (liveScenes.length) liveScenes.pop()?.shutdownNow(); });

    /**
     * Phaser's update list as it stands on a running scene: `UpdateList.start`
     * puts `sceneUpdate` (every sprite's `preUpdate`, and with it each
     * animation's next frame) on the scene's UPDATE.
     */
    function running(scene: TestScene) {
        const events = new Phaser.Events.EventEmitter();
        const stepped: string[] = [];
        const updateList = { sceneUpdate() { stepped.push('objects'); } };
        Object.assign(scene, { events, scene: { key: 'test' }, sys: { updateList } });
        events.on('update', updateList.sceneUpdate, updateList);
        events.on('update', () => stepped.push('transition step'));
        return { events, stepped, updateList };
    }

    it('takes the update list off UPDATE the moment the handoff out begins, and leaves the transition stepping', () => {
        // The next scene's entry sweeps every sheet but its own
        // (`unloadAllExcept`) before this one's last step, and an animation
        // stepping onto a swept frame threw reading `frame.texture.key`.
        const scene = createScene();
        const { events, stepped } = running(scene);
        scene.init();
        events.emit('update');
        expect(stepped).toEqual(['objects', 'transition step']);
        stepped.length = 0;
        events.emit('transitionout');
        events.emit('update');
        expect(stepped).toEqual(['transition step']);
    });

    it('does nothing to a scene that never hands off, and its listener goes at shutdown', () => {
        const scene = createScene();
        const { events, stepped } = running(scene);
        scene.init();
        events.emit('update');
        expect(stepped).toEqual(['objects', 'transition step']);
        expect(events.listenerCount('transitionout')).toBe(1);
        scene.shutdownNow();
        expect(events.listenerCount('transitionout')).toBe(0);
    });
});

describe('BaseScene handing off: its pointer input stops (R73)', () => {
    afterEach(() => { while (liveScenes.length) liveScenes.pop()?.shutdownNow(); });

    /**
     * A running scene with Phaser's input plugin as far as this reads it.
     * `outgoing` stands for Phaser's transition out being pending.
     */
    function withInput(scene: TestScene) {
        const events = new Phaser.Events.EventEmitter();
        const input = { enabled: true };
        const systems = { outgoing: false };
        Object.assign(scene, {
            events,
            input,
            load: { state: 0 },
            scene: { key: 'test' },
            sys: {
                settings: { isTransition: false },
                isTransitioning: () => systems.outgoing,
                isActive: () => true,
            },
        });
        return { events, input, systems };
    }

    it('stops hearing the pointer the moment transitionTo begins, before the target resolves', async () => {
        // The next scene's entry sweeps every sheet but its own, and the
        // square's click cursor read a swept keeper's bounds ("Cannot read
        // properties of null (reading 'sourceSize')").
        const scene = createScene();
        const { input, systems } = withInput(scene);
        let resolveTarget!: (value: unknown) => void;
        Object.assign(scene, {
            sceneCatalog: { resolve: () => new Promise(resolve => { resolveTarget = resolve; }) },
            handOff: async () => { systems.outgoing = true; },
        });
        const handoff = scene.transitionTo('elsewhere' as never);
        expect(input.enabled).toBe(false);
        resolveTarget(class {});
        await handoff;
        // Handed to Phaser: it stays off, and the scene stops.
        expect(input.enabled).toBe(false);
    });

    it('gives the pointer back when the handoff never reached Phaser', async () => {
        const scene = createScene();
        const { input } = withInput(scene);
        // Refused: Phaser never started a transition out.
        Object.assign(scene, { sceneCatalog: { resolve: () => class {} }, handOff: async () => undefined });
        await scene.transitionTo('elsewhere' as never);
        expect(input.enabled).toBe(true);
    });

    it('turns it off at Phaser\'s transition out as well', async () => {
        const scene = createScene();
        const { events, input } = withInput(scene);
        scene.init();
        await readyVisit(scene);
        expect(input.enabled).toBe(true);
        events.emit('transitionout');
        expect(input.enabled).toBe(false);
    });
});

/** Run this visit's create to its end (`onCreate` settled). */
async function readyVisit(scene: TestScene): Promise<void> {
    Object.assign(scene, { sceneLoading: null });
    scene.create();
    await (scene as unknown as { debugCreation: Promise<void> }).debugCreation;
}

describe('BaseScene ignores input until the visit is ready (owner 2026-12-06, dec7)', () => {
    afterEach(() => { while (liveScenes.length) liveScenes.pop()?.shutdownNow(); });

    function loading(scene: TestScene) {
        const input = { enabled: true };
        Object.assign(scene, {
            events: new Phaser.Events.EventEmitter(),
            input,
            load: { state: 0 },
            scene: { key: 'test' },
            sys: { settings: { isTransition: false }, isTransitioning: () => false, isActive: () => true },
        });
        return { input };
    }

    it('holds the pointer and acceptsInput from init until onCreate settles', async () => {
        // The town froze for players who walked before it had loaded: the
        // walker moved through a map still staging its colliders and exits.
        const scene = createScene();
        const { input } = loading(scene);
        let finish!: () => void;
        Object.assign(scene, { onCreate: () => new Promise<void>(resolve => { finish = resolve; }) });
        scene.init();
        expect(scene.acceptsInput).toBe(false);
        expect(input.enabled).toBe(false);
        Object.assign(scene, { sceneLoading: null });
        scene.create();
        await Promise.resolve();
        expect(scene.acceptsInput).toBe(false);
        finish();
        await (scene as unknown as { debugCreation: Promise<void> }).debugCreation;
        expect(scene.acceptsInput).toBe(true);
        expect(input.enabled).toBe(true);
    });

    it('is ready when it lifts its own curtain, before onCreate settles (the Colosseum)', () => {
        const scene = createScene();
        const { input } = loading(scene);
        scene.init();
        void (scene as unknown as { liftCurtain(): Promise<boolean> }).liftCurtain();
        expect(scene.acceptsInput).toBe(true);
        expect(input.enabled).toBe(true);
    });

    it('takes none while it hands off, and a scene never started (a spec double) takes it', () => {
        const scene = createScene();
        expect(scene.acceptsInput).toBe(true);
        loading(scene);
        scene.init();
        void (scene as unknown as { liftCurtain(): Promise<boolean> }).liftCurtain();
        Object.assign(scene, { sys: { settings: { isTransition: false }, isTransitioning: () => true, isActive: () => true } });
        expect(scene.acceptsInput).toBe(false);
    });
});

describe('BaseScene hands off by stopping itself before the target starts (owner 2026-12-06, dec7)', () => {
    afterEach(() => { while (liveScenes.length) liveScenes.pop()?.shutdownNow(); });

    /**
     * A scene on a manager that records what the handoff queued, in order:
     * Phaser's `ScenePlugin.start` queues this scene's stop, then the target's start.
     */
    function onManager(scene: TestScene, target: { active?: boolean; incoming?: boolean } | null) {
        const queued: string[] = [];
        const events = new Phaser.Events.EventEmitter();
        const heard: string[] = [];
        events.on('transitionout', () => heard.push('transitionout'));
        const live = target && {
            sys: {
                isActive: () => !!target.active,
                isTransitioning: () => !!target.incoming,
                // Its source is still transitioning, so the flag is live, not stale.
                settings: target.incoming
                    ? { isTransition: true, transitionFrom: { sys: { isTransitioning: () => true } } }
                    : {},
            },
        };
        Object.assign(scene, {
            events,
            input: { enabled: true },
            sys: { settings: { isTransition: false }, isTransitioning: () => false, isActive: () => true },
            scene: {
                key: 'from',
                manager: {
                    getScene: () => live,
                    moveAbove: (a: string, b: string) => queued.push(`moveAbove ${a} ${b}`),
                },
                start: (key: string, data: object) => queued.push(`stop from, start ${key} ${JSON.stringify(data)}`),
            },
        });
        const go = (key: string, data?: object) =>
            (scene as unknown as { transitionToKey(key: string, data?: object): boolean }).transitionToKey(key, data);
        return { queued, heard, go };
    }

    it('queues this scene\'s stop and then the target\'s start, drawn above, and says it is leaving', () => {
        const scene = createScene();
        const { queued, heard, go } = onManager(scene, {});
        go('target', { from: 'plot' });
        expect(queued).toEqual(['moveAbove from target', 'stop from, start target {"from":"plot"}']);
        expect(heard).toEqual(['transitionout']);
        expect(scene.leaving).toBe(true);
        expect(scene.acceptsInput).toBe(false);
    });

    it('refuses, queuing nothing, a target running or on its way in, a missing one, or a second handoff', () => {
        for (const target of [{ active: true }, { incoming: true }, null]) {
            const scene = createScene();
            const { queued, go } = onManager(scene, target);
            go('target');
            expect(queued).toEqual([]);
            expect(scene.leaving).toBe(false);
        }
        const scene = createScene();
        const { queued, go } = onManager(scene, {});
        go('target');
        go('elsewhere');
        expect(queued).toHaveLength(2);
    });

    it('answers true for a queued handoff, and reports nothing', () => {
        const degradation = vi.fn();
        const { go } = onManager(createScene(degradation), {});
        expect(go('target')).toBe(true);
        expect(degradation).not.toHaveBeenCalled();
    });

    it.each([
        { why: 'running', target: { active: true }, tags: { targetExists: 'true', targetActive: 'true' } },
        { why: 'incoming', target: { incoming: true }, tags: { targetExists: 'true', targetIncoming: 'true' } },
        { why: 'missing', target: null, tags: { targetExists: 'false', targetActive: 'undefined' } },
    ])('answers false for a $why target, and reports it once', ({ target, tags }) => {
        const degradation = vi.fn();
        const { go } = onManager(createScene(degradation), target);
        expect(go('target')).toBe(false);
        expect(degradation).toHaveBeenCalledExactlyOnceWith(
            'scene/transition-refused',
            'Scene transition refused',
            expect.objectContaining({ from: 'from', to: 'target', sourceTransitioning: 'false', ...tags }),
        );
        const sent = degradation.mock.calls[0][2] as Record<string, unknown>;
        expect(Object.keys(sent).sort()).toEqual([
            'from', 'sourceTransitioning', 'targetActive', 'targetExists', 'targetIncoming', 'targetStatus', 'to',
        ]);
        expect(Object.values(sent).every(value => typeof value === 'string')).toBe(true);
    });

    it('answers false for a second handoff while leaving, and does not report the double press', () => {
        const degradation = vi.fn();
        const { go } = onManager(createScene(degradation), {});
        expect(go('target')).toBe(true);
        expect(go('target')).toBe(false);
        expect(go('elsewhere')).toBe(false);
        expect(degradation).not.toHaveBeenCalled();
    });

    it('still answers on a scene whose field initializers never ran (a spec double)', () => {
        const scene = createScene();
        const { go } = onManager(scene, null);
        Object.assign(scene, { crashReports: undefined });
        expect(go('target')).toBe(false);
    });

    it('a new visit of this scene is not leaving any more', () => {
        const scene = createScene();
        const { go } = onManager(scene, {});
        go('target');
        expect(scene.leaving).toBe(true);
        Object.assign(scene, { load: { state: 0 } });
        scene.init();
        expect(scene.leaving).toBe(false);
    });
});

describe('BaseScene.ensureCampScene (owner prod 2026-11-28)', () => {
    afterEach(() => { while (liveScenes.length) liveScenes.pop()?.shutdownNow(); });

    it('registers the square before the camp, so a camp reached from the beach has a road home', async () => {
        const scene = createScene();
        const asked: string[] = [];
        Object.assign(scene, {
            ensureScene: async (key: string) => { asked.push(key); return key; },
        });
        const target = await (scene as unknown as { ensureCampScene(): Promise<string> }).ensureCampScene();
        expect(asked).toEqual(['HubWorldScene', 'PlotScene']);
        expect(target).toBe('PlotScene');
    });
});

describe('clearStaleIncomingTransition', () => {
    const sceneWith = (settings: Record<string, unknown>, transitioning = false) =>
        ({ sys: { settings, isTransitioning: () => transitioning } }) as unknown as Phaser.Scene;

    it('clears a flag whose source is no longer transitioning (it was restarted mid-handoff)', () => {
        const from = sceneWith({ isTransition: false }, false);
        const settings = { isTransition: true, transitionFrom: from };
        expect(clearStaleIncomingTransition(sceneWith(settings))).toBe(true);
        expect(settings).toEqual({ isTransition: false, transitionFrom: null });
    });

    it('clears a flag with no source left', () => {
        const settings = { isTransition: true, transitionFrom: null };
        expect(clearStaleIncomingTransition(sceneWith(settings))).toBe(true);
        expect(settings.isTransition).toBe(false);
    });

    it('leaves a live transition alone', () => {
        const from = sceneWith({ isTransition: false }, true);
        const settings = { isTransition: true, transitionFrom: from };
        expect(clearStaleIncomingTransition(sceneWith(settings))).toBe(false);
        expect(settings.isTransition).toBe(true);
    });

    it('does nothing for a scene with no transition, or none at all', () => {
        expect(clearStaleIncomingTransition(sceneWith({ isTransition: false }))).toBe(false);
        expect(clearStaleIncomingTransition(undefined)).toBe(false);
    });
});


describe('BaseScene collider markers outside a dev build', () => {
    /** A world as Arcade builds it with the game config's `debug: false`: no graphic. */
    function world(): { drawDebug: boolean; debugGraphic: { clear(): void } | null; createDebugGraphic(): unknown } {
        const w = {
            drawDebug: false,
            debugGraphic: null as { clear(): void } | null,
            createDebugGraphic() {
                w.debugGraphic = { clear: vi.fn() };
                w.drawDebug = true;
                return w.debugGraphic;
            },
        };
        return w;
    }

    function sceneWith(markers: boolean, physicsWorld: ReturnType<typeof world>): BaseScene {
        const injector = Injector.create({
            providers: [
                { provide: SceneService, useValue: { setCurrentScene: () => {} } },
                { provide: InjectableService, useValue: {} },
                { provide: SceneCatalog, useValue: new SceneCatalog() },
                { provide: LoggerService, useValue: { info: () => {}, warn: () => {} } },
                { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
                { provide: COLLIDER_MARKERS, useValue: () => markers },
            ],
        });
        const scene = runInInjectionContext(injector, () => new BaseScene({ key: 'markers' }));
        Object.assign(scene as unknown as Record<string, unknown>, { physics: { world: physicsWorld } });
        return scene;
    }

    const apply = (scene: BaseScene): void => (scene as unknown as { applyPhysicsDebug(): void }).applyPhysicsDebug();

    it('makes the graphic Arcade clears every frame before it draws (the switch stopped the loop in the e2e build)', () => {
        const w = world();
        apply(sceneWith(true, w));
        expect(w.debugGraphic).not.toBeNull();
        expect(w.drawDebug).toBe(true);
    });

    it('makes nothing while the switch is off', () => {
        const w = world();
        apply(sceneWith(false, w));
        expect(w.debugGraphic).toBeNull();
        expect(w.drawDebug).toBe(false);
    });

    it('keeps a dev build\'s own graphic and clears it when the switch goes off', () => {
        const w = world();
        w.createDebugGraphic();
        const graphic = w.debugGraphic!;
        apply(sceneWith(true, w));
        expect(w.debugGraphic).toBe(graphic);
        apply(sceneWith(false, w));
        expect(w.drawDebug).toBe(false);
        expect(graphic.clear).toHaveBeenCalled();
    });
});
