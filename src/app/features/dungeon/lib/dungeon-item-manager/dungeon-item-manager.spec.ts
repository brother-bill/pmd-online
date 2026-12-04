import { TestBed } from '@angular/core/testing';
import type { Scene } from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getItemDef } from '../../../../shared/config/item-registry';
import { ITEM_CONFIGS } from '../../../../shared/types/dungeon-item-types';
import { DungeonItemManager } from './dungeon-item-manager';
import { floorItemArt } from './floor-item-art';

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

/**
 * A furniture piece on the floor shows its own art, the bag's picture
 * (`floor-item-art.ts`), not the `item/` stand-in it shares with other loot.
 */
describe('DungeonItemManager furniture art', () => {
    const CRATE_ART = floorItemArt('crate')!;
    const CRATE_STAND_IN = getItemDef('crate')!.texture;

    interface FakeSprite {
        texture: string;
        frame?: string;
        scale: number;
        active: boolean;
        x: number;
        y: number;
        depth: number;
        setScale(s: number): FakeSprite;
        setDepth(d: number): FakeSprite;
        setOrigin(): FakeSprite;
        setTexture(key: string, frame?: string): FakeSprite;
        destroy(): void;
    }

    /** A scene whose loader holds files until the test settles them. */
    function liveScene(preloaded: string[] = []) {
        const loaded = new Map<string, { width: number; height: number }>(preloaded.map(k => [k, { width: 16, height: 16 }]));
        const listeners = new Map<string, { fn: (...args: unknown[]) => void; once: boolean }[]>();
        const emit = (event: string, ...args: unknown[]): void => {
            const handlers = listeners.get(event) ?? [];
            listeners.set(event, handlers.filter(h => !h.once));
            for (const h of handlers) h.fn(...args);
        };
        const queued: QueuedFile[] = [];
        let loading = false;
        const load = {
            list: queued,
            started: 0,
            image: vi.fn((key: string) => {
                queued.push({ key, xhrSettings: { timeout: 0 } });
            }),
            on: (event: string, fn: (...args: unknown[]) => void) => {
                listeners.set(event, [...(listeners.get(event) ?? []), { fn, once: false }]);
            },
            once: (event: string, fn: (...args: unknown[]) => void) => {
                listeners.set(event, [...(listeners.get(event) ?? []), { fn, once: true }]);
            },
            off: (event: string, fn: (...args: unknown[]) => void) => {
                listeners.set(event, (listeners.get(event) ?? []).filter(h => h.fn !== fn));
            },
            isLoading: () => loading,
            start: () => {
                load.started++;
                loading = true;
            },
        };
        /** Finish the pass: `ok` files load at the given size, the rest 404. */
        const finish = (sizes: Record<string, { width: number; height: number }>): void => {
            for (const file of queued.splice(0)) {
                const size = sizes[file.key];
                if (size) {
                    loaded.set(file.key, size);
                    emit(`filecomplete-image-${file.key}`, file.key, 'image');
                } else {
                    emit('loaderror', { key: file.key });
                }
            }
            loading = false;
            emit('complete');
        };
        const sprites: FakeSprite[] = [];
        const scene = {
            load,
            textures: {
                exists: (key: string) => loaded.has(key),
                get: (key: string) => ({ source: [loaded.get(key)], has: () => false, add: vi.fn() }),
            },
            add: {
                sprite: (x: number, y: number, texture: string) => {
                    const sprite: FakeSprite = {
                        texture, scale: 1, active: true, x, y, depth: 0,
                        setScale(s) { this.scale = s; return this; },
                        setDepth(d) { this.depth = d; return this; },
                        setOrigin() { return this; },
                        setTexture(key, frame) { this.texture = key; this.frame = frame; return this; },
                        destroy() { this.active = false; },
                    };
                    sprites.push(sprite);
                    return sprite;
                },
            },
        };
        return { scene, load, finish, sprites, listeners };
    }

    const allItemTextures = (): string[] => Object.values(ITEM_CONFIGS).map(c => c.texture);
    const crateAt = { x: 2, y: 3, itemKey: 'crate', count: 1 };

    it('loads the art of the furniture on the floor with the floor build, and draws it fitted to an item sprite', async () => {
        const fake = liveScene(allItemTextures());
        const manager = managerFor(fake.scene);

        const ready = manager.ensureItemTexturesLoaded(['oran_berry', 'crate']);
        expect(fake.load.image).toHaveBeenCalledOnce();
        expect(fake.load.image.mock.calls[0]![0]).toBe(CRATE_ART.key);
        expect(fake.load.started).toBe(1);
        fake.finish({ [CRATE_ART.key]: { width: 24, height: 24 } });
        await ready;

        manager.renderItems([crateAt, { x: 4, y: 4, itemKey: 'oran_berry', count: 1 }]);
        const [crate, berry] = fake.sprites;
        expect(crate).toMatchObject({ texture: CRATE_ART.key, scale: 16 / 24 });
        expect(berry).toMatchObject({ texture: getItemDef('oran_berry')!.texture, scale: 1 });
    });

    it('shows a piece dropped mid-floor on its stand-in, then swaps to its art when it loads', () => {
        const fake = liveScene(allItemTextures());
        const manager = managerFor(fake.scene);

        manager.renderItems([crateAt]);
        const [crate] = fake.sprites;
        expect(crate!.texture).toBe(CRATE_STAND_IN);
        expect(fake.load.started).toBe(1);
        // A redraw before it lands asks for nothing twice.
        manager.renderItems([crateAt]);
        expect(fake.load.image).toHaveBeenCalledOnce();

        fake.finish({ [CRATE_ART.key]: { width: 24, height: 24 } });
        expect(crate!.active).toBe(false);
        expect(fake.sprites[1]).toMatchObject({ texture: CRATE_ART.key, scale: 16 / 24 });
        expect([...fake.listeners.values()].flat()).toEqual([]);
    });

    it('keeps the stand-in when the art fails, and does not ask again this floor', () => {
        const fake = liveScene(allItemTextures());
        const manager = managerFor(fake.scene);

        manager.renderItems([crateAt]);
        fake.finish({});
        expect(fake.sprites[0]).toMatchObject({ texture: CRATE_STAND_IN, scale: 1 });

        manager.renderItems([crateAt]);
        expect(fake.load.image).toHaveBeenCalledOnce();
        expect(fake.sprites[1]).toMatchObject({ texture: CRATE_STAND_IN, scale: 1 });
        expect([...fake.listeners.values()].flat()).toEqual([]);
    });

    it('settles on another file\'s error without giving up its own', () => {
        const fake = liveScene(allItemTextures());
        const manager = managerFor(fake.scene);

        manager.renderItems([crateAt]);
        for (const { fn } of fake.listeners.get('loaderror') ?? []) fn({ key: 'someone-else' });
        fake.finish({ [CRATE_ART.key]: { width: 24, height: 24 } });
        expect(fake.sprites[0]).toMatchObject({ texture: CRATE_ART.key });
    });
});
