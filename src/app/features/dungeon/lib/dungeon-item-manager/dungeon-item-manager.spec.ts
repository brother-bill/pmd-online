import { TestBed } from '@angular/core/testing';
import type { Scene } from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ITEM_CONFIGS } from '../../../../shared/types/dungeon-item-types';
import { DungeonItemManager } from './dungeon-item-manager';

/**
 * A floor build awaits `ensureItemTexturesLoaded` (`DungeonScene.buildDungeon`),
 * so a missing item icon must never stop it (docs/ios-compat-audit.md, F1).
 */

interface QueuedFile {
    key: string;
    xhrSettings: { timeout?: number };
}

/** A loader that fails every file it is given, then completes, as Phaser's does. */
function failingScene(opts: { loaded?: (key: string) => boolean } = {}) {
    const listeners = new Map<string, (() => void)[]>();
    const list = new Set<QueuedFile>();
    const emit = (event: string): void => {
        const handlers = listeners.get(event) ?? [];
        listeners.delete(event);
        for (const handler of handlers) handler();
    };
    const load = {
        list,
        started: 0,
        image: (key: string) => {
            list.add({ key, xhrSettings: { timeout: 0 } });
        },
        once: (event: string, handler: () => void) => {
            listeners.set(event, [...(listeners.get(event) ?? []), handler]);
        },
        start: () => {
            load.started++;
            // Every file errors first; COMPLETE comes after the last one settles.
            queueMicrotask(() => {
                for (const _file of list) emit('loaderror');
                list.clear();
                emit('complete');
            });
        },
    };
    const scene = {
        load,
        textures: { exists: (key: string) => opts.loaded?.(key) ?? false },
    };
    return { scene, load, list };
}

function managerFor(scene: unknown): DungeonItemManager {
    return TestBed.runInInjectionContext(() => new DungeonItemManager(scene as Scene));
}

describe('DungeonItemManager.ensureItemTexturesLoaded', () => {
    beforeEach(() => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    it('resolves when an icon fails to load, so the floor build goes on', async () => {
        const { scene, load } = failingScene();
        const manager = managerFor(scene);

        await expect(manager.ensureItemTexturesLoaded()).resolves.toBeUndefined();
        expect(load.started).toBe(1);
    });

    it('bounds every request it queues with the scene-loading timeout', async () => {
        const { scene, load } = failingScene();
        const timeouts: (number | undefined)[] = [];
        const start = load.start;
        load.start = () => {
            for (const file of load.list) timeouts.push(file.xhrSettings.timeout);
            start();
        };
        const manager = managerFor(scene);

        await manager.ensureItemTexturesLoaded();

        expect(timeouts.length).toBe(Object.keys(ITEM_CONFIGS).length);
        expect(new Set(timeouts)).toEqual(new Set([BALANCE.sceneLoading.fileTimeoutMs]));
    });

    it('starts no pass when every icon is already loaded', async () => {
        const { scene, load } = failingScene({ loaded: () => true });
        const manager = managerFor(scene);

        await manager.ensureItemTexturesLoaded();

        expect(load.started).toBe(0);
    });
});
