import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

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

describe('BaseScene onBus cleanup', () => {
    beforeAll(() => {
        // handleShutdown reads the Phaser UMD global for scene-event keys.
        (globalThis as { Phaser?: unknown }).Phaser = {
            Scenes: { Events: { SHUTDOWN: 'shutdown', DESTROY: 'destroy' } },
        };
    });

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
