import { vi } from 'vitest';

// BaseScene needs Phaser.Scene as a base class and the EventBus needs a
// working emitter — mock the phaser entry with just those, so the spec
// exercises real EventBus on/off semantics without booting the engine.
vi.mock('phaser', () => {
    class EventEmitter {
        private readonly listeners = new Map<string, ((args: unknown) => void)[]>();

        on(event: string, fn: (args: unknown) => void): this {
            this.listeners.set(event, [...(this.listeners.get(event) ?? []), fn]);
            return this;
        }

        off(event: string, fn?: (args: unknown) => void): this {
            if (!fn) {
                this.listeners.delete(event);
                return this;
            }
            this.listeners.set(
                event,
                (this.listeners.get(event) ?? []).filter(listener => listener !== fn),
            );
            return this;
        }

        emit(event: string, args?: unknown): boolean {
            const list = this.listeners.get(event) ?? [];
            for (const fn of [...list]) fn(args);
            return list.length > 0;
        }

        removeAllListeners(event?: string): this {
            if (event) this.listeners.delete(event);
            else this.listeners.clear();
            return this;
        }
    }
    class Scene {
        constructor(_config?: unknown) {}
    }
    return { Scene, Events: { EventEmitter }, default: { Scene, Events: { EventEmitter } } };
});

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Injector, runInInjectionContext } from '@angular/core';
import { BaseScene } from './base.scene';
import { SceneService } from '../../services/scene/scene.service';
import { InjectableService } from '../../services/injectable/injectable.service';
import { LoggerService } from '../../services/logger/logger.service';
import { AppEvents, EventBus } from '../../../shared/events';
import type { EventMap } from '../../../shared/events';

class TestScene extends BaseScene {
    constructor() {
        super({ key: 'test' });
    }

    listen<K extends keyof EventMap>(event: K, fn: (args: EventMap[K]) => void): void {
        this.onBus(event, fn);
    }

    shutdownNow(): void {
        (this as unknown as { handleShutdown(): void }).handleShutdown();
    }
}

/**
 * Every scene this file has made, so teardown can shut down the ones a test
 * deliberately left alive.
 */
const liveScenes: TestScene[] = [];

function createScene(): TestScene {
    const injector = Injector.create({
        providers: [
            { provide: SceneService, useValue: { setCurrentScene: () => {} } },
            { provide: InjectableService, useValue: {} },
            { provide: LoggerService, useValue: { info: () => {} } },
        ],
    });
    const scene = runInInjectionContext(injector, () => new TestScene());
    // Stub the Phaser.Scene systems cleanupScene()/handleShutdown() touch.
    Object.assign(scene as unknown as Record<string, unknown>, {
        sound: { stopAll: () => {} },
        tweens: { killAll: () => {} },
        anims: { pauseAll: () => {} },
        time: { removeAllEvents: () => {} },
        children: { removeAll: () => {} },
        events: { on: () => {}, off: () => {} },
    });
    liveScenes.push(scene);
    return scene;
}

/**
 * Real on/off/emit for the EventBus singleton, for the length of this file.
 *
 * `vi.mock('phaser')` above is NOT enough on its own. `EventBus` is a module
 * singleton that extends `Phaser.Events.EventEmitter`, the Angular unit-test
 * builder bundles every spec, and eighteen OTHER spec files mock `phaser`
 * with a no-op emitter (`on() { return this }`, `emit() { return true }`).
 * Whichever mock the chunking hoists is the one `EventBus` inherits from —
 * so when a no-op wins, `emit` never calls a listener and these assertions
 * fail for a reason that has nothing to do with BaseScene. That is a
 * coin-flip on file COUNT, which every new spec file anywhere in the repo
 * re-tosses (it landed tails on 2026-09-09).
 *
 * Installing the emitter the assertions need directly on the singleton makes
 * this file's result depend on BaseScene and nothing else.
 */
const busListeners = new Map<string, ((args: unknown) => void)[]>();
const realBus = {
    on(event: string, fn: (args: unknown) => void) {
        busListeners.set(event, [...(busListeners.get(event) ?? []), fn]);
        return this;
    },
    off(event: string, fn?: (args: unknown) => void) {
        if (!fn) busListeners.delete(event);
        else busListeners.set(event, (busListeners.get(event) ?? []).filter(l => l !== fn));
        return this;
    },
    emit(event: string, args?: unknown) {
        const list = busListeners.get(event) ?? [];
        for (const fn of [...list]) fn(args);
        return list.length > 0;
    },
};

describe('BaseScene onBus cleanup', () => {
    const original: Record<string, unknown> = {};

    beforeAll(() => {
        // handleShutdown reads the Phaser UMD global for scene-event keys.
        (globalThis as { Phaser?: unknown }).Phaser = {
            Scenes: { Events: { SHUTDOWN: 'shutdown', DESTROY: 'destroy' } },
        };
        const bus = EventBus as unknown as Record<string, unknown>;
        for (const key of ['on', 'off', 'emit'] as const) {
            original[key] = bus[key];
            bus[key] = realBus[key];
        }
    });

    afterAll(() => {
        const bus = EventBus as unknown as Record<string, unknown>;
        for (const key of ['on', 'off', 'emit'] as const) bus[key] = original[key];
        busListeners.clear();
    });

    afterEach(() => {
        // Shut every scene down rather than clearing the bus wholesale.
        //
        // `EventBus.removeAllListeners()` was the obvious teardown and it made
        // this file depend on ANOTHER file's mock. Seventeen specs mock
        // `phaser` with an EventEmitter that has `on`/`off`/`emit` and no
        // `removeAllListeners`, and the Angular unit-test builder BUNDLES specs
        // — so `EventBus`, a module singleton, lands in a shared chunk and
        // binds to whichever mock the chunking happened to hoist. When that was
        // one of the seventeen, this teardown threw
        // `EventBus.removeAllListeners is not a function` as an unhandled
        // error: every test still reported green and the process still exited
        // non-zero, which is exactly as confusing as it sounds. It reproduced
        // on CI 2026-09-09 and intermittently under `turbo run test`.
        //
        // Shutting the scenes down asserts the same thing — no listener
        // survives a test — through `off`, which every one of those mocks does
        // provide. handleShutdown empties `busSubscriptions`, so shutting down
        // a scene a test already shut down is a no-op rather than a hazard.
        while (liveScenes.length > 0) liveScenes.pop()?.shutdownNow();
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
