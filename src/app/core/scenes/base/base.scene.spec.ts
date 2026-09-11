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

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

    /**
     * Give this file a working EventBus, whatever mock won the bundle.
     *
     * `vi.mock` is documented as file-scoped, but the Angular unit-test builder
     * BUNDLES specs — the build emits `spec-*.js` entries over shared
     * `chunk-*.js`. `EventBus` is a module singleton
     * (`export const EventBus = new AppTypedEventEmitter()`), so it lands in a
     * shared chunk and is constructed from whichever file's `phaser` mock was
     * active when `event-bus.ts` was first evaluated. Seventeen other specs
     * mock it with an INERT emitter — `on` records nothing, `emit` calls
     * nobody, and there is no `removeAllListeners`.
     *
     * When one of those won, this file failed two different ways and neither
     * named the cause. Teardown threw `EventBus.removeAllListeners is not a
     * function` as an unhandled error (every test green, process exit 1), or —
     * once that was fixed — the one positive assertion here failed while the
     * two negative ones passed VACUOUSLY, because nothing can be called on a
     * bus that calls nobody. Both reproduced on CI and intermittently under
     * `turbo run test`.
     *
     * So the file stops depending on the ambient mock and installs the emitter
     * semantics it needs, per test. This is not making the test forgiving: what
     * is under test is `BaseScene.onBus`'s BOOKKEEPING — which listeners it
     * registers and which it removes on shutdown — and that is asserted exactly
     * as before, now against a bus this file controls instead of one it merely
     * hoped for. A fresh listener map per test also makes leakage between tests
     * impossible, which is what the old teardown was for.
     *
     * Own properties shadow the prototype methods, so restoring means DELETING
     * them rather than assigning the originals back — an assignment would leave
     * this file's copies on the shared singleton for every spec after it.
     *
     * The seventeen inert mocks are still wrong and still make other specs
     * assert less than they appear to. That is ticket #158, and it changes what
     * those specs exercise, so it is not this fix.
     */
    beforeEach(() => {
        const listeners = new Map<string, ((args: unknown) => void)[]>();
        Object.assign(EventBus, {
            on(event: string, fn: (args: unknown) => void) {
                listeners.set(event, [...(listeners.get(event) ?? []), fn]);
                return EventBus;
            },
            off(event: string, fn?: (args: unknown) => void) {
                if (!fn) listeners.delete(event);
                else
                    listeners.set(
                        event,
                        (listeners.get(event) ?? []).filter(listener => listener !== fn),
                    );
                return EventBus;
            },
            emit(event: string, args?: unknown) {
                const list = listeners.get(event) ?? [];
                for (const fn of [...list]) fn(args);
                return list.length > 0;
            },
        });
    });

    afterEach(() => {
        // Shut the scenes down first — while the bus this file installed is
        // still in place, so `handleShutdown`'s `EventBus.off` calls land
        // somewhere real rather than on whatever the ambient mock is.
        while (liveScenes.length > 0) liveScenes.pop()?.shutdownNow();
        // Then hand the singleton back exactly as it was found.
        for (const method of ['on', 'off', 'emit'] as const) {
            delete (EventBus as unknown as Record<string, unknown>)[method];
        }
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
