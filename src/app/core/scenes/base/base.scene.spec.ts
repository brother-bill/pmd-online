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

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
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
    return scene;
}

describe('BaseScene onBus cleanup', () => {
    beforeAll(() => {
        // handleShutdown reads the Phaser UMD global for scene-event keys.
        (globalThis as { Phaser?: unknown }).Phaser = {
            Scenes: { Events: { SHUTDOWN: 'shutdown', DESTROY: 'destroy' } },
        };
    });

    afterEach(() => {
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
