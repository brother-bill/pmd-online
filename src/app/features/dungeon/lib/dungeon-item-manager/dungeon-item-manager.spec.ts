import { TestBed } from '@angular/core/testing';
import type { Scene } from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import { getItemDef } from '../../../../shared/config/item-registry';
import { ITEM_CONFIGS } from '../../../../shared/types/dungeon-item-types';
import { DungeonStateManager } from '../dungeon-state';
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

        // An item with no sprite on the CDN at all is not asked for (Ogerpon's masks).
        expect(timeouts.length).toBe(Object.values(ITEM_CONFIGS).filter(config => config.texture).length);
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
        // A redraw before it lands asks for nothing twice, and keeps the
        // sprite that already draws the tile's item.
        manager.renderItems([crateAt]);
        expect(fake.load.image).toHaveBeenCalledOnce();
        expect(fake.sprites).toEqual([crate]);

        fake.finish({ [CRATE_ART.key]: { width: 24, height: 24 } });
        expect(crate).toMatchObject({ active: true, texture: CRATE_ART.key, scale: 16 / 24 });
        expect([...fake.listeners.values()].flat()).toEqual([]);
    });

    it('keeps the stand-in when the art fails, and does not ask again this floor', () => {
        const fake = liveScene(allItemTextures());
        const manager = managerFor(fake.scene);

        manager.renderItems([crateAt]);
        fake.finish({});
        expect(fake.sprites[0]).toMatchObject({ texture: CRATE_STAND_IN, scale: 1 });

        // Drawn again from scratch (a floor build's `clear()` first): still
        // the stand-in, and no second request.
        manager.clear();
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

/**
 * The drawn items are the tile state's live items, one per tile
 * (`floor-item-sprites.spec.ts` drives the scene's paths into it). A sprite
 * that outlived its tile's item showed an item the minimap and pickup knew
 * nothing of (Discord report, 2026-12-07).
 */
describe('DungeonItemManager.renderItems follows the tile state', () => {
    interface Drawn {
        x: number;
        y: number;
        key: string;
        text?: string;
        active: boolean;
        depth: number;
        destroy(): void;
        setScale(): Drawn;
        setDepth(depth: number): Drawn;
        setOrigin(): Drawn;
        setTexture(key: string): Drawn;
        setText(text: string): Drawn;
    }

    function drawingScene() {
        const objects: Drawn[] = [];
        const make = (x: number, y: number, key: string, text?: string): Drawn => {
            const drawn: Drawn = {
                x, y, key, text, active: true, depth: 0,
                destroy: () => { drawn.active = false; },
                setScale: () => drawn,
                setDepth: depth => { drawn.depth = depth; return drawn; },
                setOrigin: () => drawn,
                setTexture: textureKey => { drawn.key = textureKey; return drawn; },
                setText: value => { drawn.text = value; return drawn; },
            };
            objects.push(drawn);
            return drawn;
        };
        const scene = {
            add: {
                sprite: (x: number, y: number, key: string) => make(x, y, key),
                text: (x: number, y: number, text: string) => make(x, y, '', text),
            },
            textures: { exists: (key: string) => !key.startsWith('floor-art:') },
            load: { list: new Set(), image() {}, once() {}, on() {}, off() {}, start() {}, isLoading: () => false },
            cameras: { main: { zoom: 1 } },
        };
        const live = () => objects.filter(o => o.active);
        return {
            scene,
            sprites: () => live().filter(o => o.text === undefined),
            labels: () => live().filter(o => o.text !== undefined).map(o => o.text),
        };
    }

    const TILE = DungeonConfig.TILE.TILE_SIZE;
    const BERRY = ITEM_CONFIGS['oran_berry']!.texture;
    const PECHA = ITEM_CONFIGS['pecha_berry']!.texture;

    it('keeps a sprite that still draws its tile\'s item, and takes down one whose item is gone', () => {
        const { scene, sprites } = drawingScene();
        const manager = managerFor(scene);
        manager.renderItems([
            { x: 1, y: 1, itemKey: 'oran_berry', count: 1 },
            { x: 2, y: 1, itemKey: 'pecha_berry', count: 1 },
        ]);
        const [kept] = sprites();

        manager.renderItems([{ x: 1, y: 1, itemKey: 'oran_berry', count: 1 }]);

        expect(sprites()).toEqual([kept]);
    });

    it('replaces the sprite and count label of a tile whose item changed', () => {
        const { scene, sprites, labels } = drawingScene();
        const manager = managerFor(scene);
        manager.renderItems([{ x: 3, y: 2, itemKey: 'oran_berry', count: 3 }]);
        expect(labels()).toEqual(['3']);

        // A swap laid another stack on the same tile.
        manager.renderItems([{ x: 3, y: 2, itemKey: 'pecha_berry', count: 1 }]);
        expect(sprites().map(s => s.key)).toEqual([PECHA]);
        expect(labels()).toEqual([]);

        // The same item at a new count is redrawn with its new label.
        manager.renderItems([{ x: 3, y: 2, itemKey: 'pecha_berry', count: 2 }]);
        expect(sprites().map(s => s.key)).toEqual([PECHA]);
        expect(labels()).toEqual(['2']);
    });

    it('draws a live item again whose sprite something else destroyed', () => {
        const { scene, sprites } = drawingScene();
        const manager = managerFor(scene);
        const items = [{ x: 4, y: 4, itemKey: 'oran_berry', count: 1 }];
        manager.renderItems(items);
        sprites()[0]!.destroy();

        manager.renderItems(items);

        expect(sprites().map(s => [s.key, s.x, s.y])).toEqual([[BERRY, 4.5 * TILE, 4.5 * TILE]]);
    });

    it('never leaves two sprites on one tile, nor one on a tile with no live item', () => {
        const { scene, sprites } = drawingScene();
        const manager = managerFor(scene);
        const floors = [
            [{ x: 1, y: 1, itemKey: 'oran_berry', count: 1 }, { x: 2, y: 2, itemKey: 'pecha_berry', count: 2 }],
            [{ x: 1, y: 1, itemKey: 'pecha_berry', count: 1 }],
            [],
            [{ x: 2, y: 2, itemKey: 'oran_berry', count: 1 }, { x: 5, y: 1, itemKey: 'oran_berry', count: 4 }],
        ];
        for (const floor of floors) {
            manager.renderItems(floor);
            const drawn = sprites().map(s => `${s.x},${s.y}:${s.key}`).sort();
            const wanted = floor
                .map(i => `${(i.x + 0.5) * TILE},${(i.y + 0.5) * TILE}:${ITEM_CONFIGS[i.itemKey]!.texture}`)
                .sort();
            expect(drawn).toEqual(wanted);
        }
    });

    /**
     * Every display object a floor item makes (its sprite and its stack
     * count) goes with the item, whichever way the item leaves (Discord
     * "Phantom Items" 2026-12-12: a picked-up item's sprite and count stayed
     * drawn, and stayed after a floor change). The scene redraws from tile
     * state after each of these (`DungeonScene.redrawFloorItems`), so each
     * case is the state change followed by that redraw.
     */
    describe('takes every display object of an item down with it', () => {
        /** A board with its item manager, redrawn from its own tile state. */
        function board() {
            const drawn = drawingScene();
            const state = new DungeonStateManager();
            const manager = managerFor(drawn.scene);
            const redraw = () => manager.renderItems(state.getItemLocations());
            return { ...drawn, state, manager, redraw };
        }

        it('a pickup removes the sprite and the stack count', () => {
            const { state, redraw, sprites, labels } = board();
            state.setItemAt(3, 2, 'oran_berry', 3);
            state.setItemAt(5, 5, 'pecha_berry', 1);
            redraw();
            expect(sprites()).toHaveLength(2);
            expect(labels()).toEqual(['3']);

            state.pickUpItem(3, 2);
            redraw();

            expect(sprites().map(s => [s.x, s.y])).toEqual([[5.5 * TILE, 5.5 * TILE]]);
            expect(labels()).toEqual([]);
        });

        it('a ware taken off Kecleon\'s carpet, bought or stolen, leaves nothing drawn', () => {
            const { state, redraw, sprites, labels } = board();
            state.setShopItemAt(2, 2, 'oran_berry', 2, 80);
            redraw();
            expect(labels()).toEqual(['2']);

            // Held for purchase or taken from a hostile shop: the same pickup.
            state.pickUpItem(2, 2);
            redraw();

            expect(sprites()).toEqual([]);
            expect(labels()).toEqual([]);
        });

        it('a teammate\'s pickup removes the sprite and count from the other player\'s floor', () => {
            const picker = board();
            const other = board();
            for (const player of [picker, other]) {
                player.state.setItemAt(4, 1, 'oran_berry', 5);
                player.redraw();
                expect(player.labels()).toEqual(['5']);
            }

            picker.state.pickUpItem(4, 1);
            picker.redraw();
            // The claim reaches the other client (`retireClaimedTile`).
            expect(other.state.retireClaimedItem(4, 1)).toBe(true);
            other.redraw();

            for (const player of [picker, other]) {
                expect(player.sprites()).toEqual([]);
                expect(player.labels()).toEqual([]);
            }
        });

        it('a floor advance leaves no display object of the old floor', () => {
            const { manager, sprites, labels } = board();
            const oldFloor = [
                { x: 1, y: 1, itemKey: 'oran_berry', count: 3 },
                { x: 6, y: 2, itemKey: 'pecha_berry', count: 2 },
                { x: 3, y: 7, itemKey: 'oran_berry', count: 1 },
            ];
            manager.renderItems(oldFloor);
            const oldObjects = [...sprites()];
            expect(labels()).toEqual(['3', '2']);

            // `buildDungeon`: the new floor's state, the old sprites cleared,
            // the new floor drawn.
            const newFloor = [{ x: 9, y: 9, itemKey: 'pecha_berry', count: 4 }];
            manager.clear();
            manager.renderItems(newFloor);

            expect(oldObjects.every(o => !o.active)).toBe(true);
            expect(sprites().map(s => [s.key, s.x, s.y])).toEqual([[PECHA, 9.5 * TILE, 9.5 * TILE]]);
            expect(labels()).toEqual(['4']);
        });

        it('a label that throws while it is set up is still taken down with its item', () => {
            const drawn = drawingScene();
            const add = drawn.scene.add;
            const text = add.text;
            add.text = (x: number, y: number, value: string) => {
                const label = text(x, y, value);
                label.setOrigin = () => {
                    throw new Error('no canvas');
                };
                return label;
            };
            const manager = managerFor(drawn.scene);

            expect(() => manager.renderItems([{ x: 2, y: 3, itemKey: 'oran_berry', count: 3 }])).toThrow('no canvas');
            add.text = text;
            manager.renderItems([]);

            expect(drawn.sprites()).toEqual([]);
            expect(drawn.labels()).toEqual([]);
        });
    });
});
