import { afterEach, describe, expect, it, vi } from 'vitest';

// EventBus wraps a Phaser emitter, so the package comes from the ONE shared
// factory (`phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import type { Scene } from 'phaser';
import { DungeonScene } from './dungeon.scene';
import { DungeonItemManager } from '../lib/dungeon-item-manager/dungeon-item-manager';
import { DungeonStateManager } from '../lib/dungeon-state';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import { DungeonConfig } from '../../../shared/lib/floor-generator/tile-config';
import { ITEM_CONFIGS } from '../../../shared/types/dungeon-item-types';
import { AppEvents } from '../../../shared/events/event-types';
import { dtefAtlasFrames, fakeTileScene } from '../../../../testing/dungeon-tile-scene.fake';

/**
 * The floor's item sprites are a function of its tile state (Discord report,
 * gatorman 2026-12-07: an item drawn on the floor that was not on the minimap
 * and could not be picked up, beside one on the same spot that was).
 *
 * The minimap (`TurnEngine.syncMinimapPois`) and pickup
 * (`TileInteractionHandler.pickUpTileItem`) both read tile state, so an item
 * that shows and cannot be taken is a SPRITE whose tile holds no live item.
 * The paths that left one:
 *
 * - a floor build reset the state to the new floor (`processGenerationResult`)
 *   and then awaited the item art with the old floor's sprites still drawn,
 *   so for as long as the art took, the last floor's items stood over the
 *   new one;
 * - a pickup took one sprite down by tile (`removeItem`) rather than
 *   redrawing from state;
 * - a teammate's drop or claim changed the state and the sprites, and the
 *   minimap waited for the leader's next step to hear of it.
 *
 * Every assertion here is "the drawn sprites ARE the live items", and, where
 * the minimap is in play, "the minimap's items ARE the live items".
 */

const TILE = DungeonConfig.TILE.TILE_SIZE;

interface FakeObject {
    x: number;
    y: number;
    depth: number;
    active: boolean;
    texture: { key: string };
    destroy(): void;
    setScale(): FakeObject;
    setDepth(depth: number): FakeObject;
    setOrigin(): FakeObject;
    setTexture(key: string): FakeObject;
}

function fakeObject(x = 0, y = 0, key = ''): FakeObject {
    const object: FakeObject = {
        x,
        y,
        depth: 0,
        active: true,
        texture: { key },
        destroy: () => {
            object.active = false;
        },
        setScale: () => object,
        setDepth: depth => {
            object.depth = depth;
            return object;
        },
        setOrigin: () => object,
        setTexture: textureKey => {
            object.texture = { key: textureKey };
            return object;
        },
    };
    return object;
}

/** The slice of a Phaser scene the item manager draws into, keeping every sprite it made. */
function itemScene() {
    const sprites: FakeObject[] = [];
    const scene = {
        add: {
            sprite: (x: number, y: number, key: string) => {
                const sprite = fakeObject(x, y, key);
                sprites.push(sprite);
                return sprite;
            },
            // A handful's count label (`updateStackDisplay`): drawn, but not
            // an item sprite, so it is kept out of `sprites`. A floor build
            // that rolls a throwable draws one (the treasure room below does
            // since generator v16).
            text: (x: number, y: number) => {
                const label = fakeObject(x, y);
                return Object.assign(label, { setText: () => label });
            },
        },
        // Item icons are loaded; a furniture piece's own art is not, and
        // its request goes nowhere (`floor-item-art.ts`).
        textures: { exists: (key: string) => !key.startsWith('floor-art:') },
        load: {
            list: new Set(),
            image: () => undefined,
            once: () => undefined,
            on: () => undefined,
            off: () => undefined,
            start: () => undefined,
            isLoading: () => false,
        },
        cameras: { main: { zoom: 1 } },
    };
    return { scene: scene as unknown as Scene, sprites };
}

/** "x,y" of every sprite still on screen, sorted. */
function drawnTiles(sprites: readonly FakeObject[]): string[] {
    return sprites
        .filter(sprite => sprite.active)
        .map(sprite => `${sprite.x / TILE - 0.5},${sprite.y / TILE - 0.5}`)
        .sort();
}

/** "x,y" of every live floor item in tile state, sorted. */
function liveTiles(state: DungeonStateManager): string[] {
    return state.getItemLocations().map(loc => `${loc.x},${loc.y}`).sort();
}

function newManager(scene: Scene): DungeonItemManager {
    return TestBed.runInInjectionContext(() => new DungeonItemManager(scene));
}

/** A turn engine over `state` whose store records what the minimap is given. */
function minimapEngine(state: DungeonStateManager) {
    const setMinimapPois = vi.fn();
    const store = {
        floorNumber: () => 2,
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois,
        terrainData: () => null,
        addToInventory: () => true,
    };
    const player = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 10),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
    };
    const engine = new TurnEngine(
        store as never,
        new EntityGrid(),
        { getTileAt: () => ({ type: 2, roomIndex: 0xff }) } as never,
        player as never,
        state as never,
    );
    // The sync the leader's every step runs (`markTilesAroundPlayer`).
    const step = () => (engine as unknown as { syncMinimapPois(): void }).syncMinimapPois();
    const minimapItems = (): string[] =>
        ((setMinimapPois.mock.lastCall?.[1] ?? []) as { x: number; y: number }[])
            .map(loc => `${loc.x},${loc.y}`)
            .sort();
    return { engine, step, minimapItems };
}

type Handler = (data: unknown) => void;

/**
 * A `DungeonScene` with only what the item paths read, its bus handlers
 * captured by event rather than subscribed (`setupEventHandlers`).
 */
function floorScene() {
    const { scene, sprites } = itemScene();
    const state = new DungeonStateManager();
    const itemManager = newManager(scene);
    const minimap = minimapEngine(state);
    const handlers = new Map<string, Handler[]>();
    const stand = Object.assign(Object.create(DungeonScene.prototype) as object, {
        dungeonState: state,
        itemManager,
        turnEngine: minimap.engine,
        session: { isActive: () => false },
        floorSync: { isHosting: () => false },
        pickupSfx: { pickedUp: vi.fn() },
        activeMissions: [],
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        dialogService: { hasOpenDialogs: () => false },
        onBus: (event: string, handler: Handler) => {
            handlers.set(event, [...(handlers.get(event) ?? []), handler]);
        },
    });
    const call = (name: string, ...args: unknown[]): unknown =>
        (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[name].apply(stand, args);
    const emit = (event: string, data: unknown) => {
        for (const handler of handlers.get(event) ?? []) handler(data);
    };
    return { stand, call, emit, state, itemManager, sprites, scene, ...minimap };
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe('floor item sprites follow the floor state', () => {
    it('a floor build takes the last floor\'s items down before it waits on the item art', async () => {
        const { state, itemManager, sprites } = floorScene();
        // The floor being left: an item on a tile the next floor's room
        // does not reach.
        state.setItemAt(60, 40, 'oran_berry');
        itemManager.renderItems(state.getItemLocations());
        expect(drawnTiles(sprites)).toEqual(['60,40']);

        // A furniture piece's art on a slow edge: the build waits on it.
        let releaseArt!: () => void;
        vi.spyOn(itemManager, 'ensureItemTexturesLoaded').mockImplementation(
            () => new Promise<void>(resolve => (releaseArt = resolve)),
        );
        // The build draws the room's tiles into the scene it runs on.
        const tileScene = fakeTileScene('atlas', dtefAtlasFrames()).scene as unknown as object;
        const stand = Object.assign(Object.create(DungeonScene.prototype) as object, tileScene, {
            dojoArena: undefined,
            bazaarStalls: [],
            clearBazaarStalls: () => undefined,
            run: {
                isActive: () => true,
                dungeon: () => ({ id: 'tiny-woods', themeTags: [] }),
                isTutorial: () => false,
                isPit: () => false,
                dl: () => 3,
                floorSeed: () => 0x5eed,
                floorContentsSeed: () => 0xc0de,
                contentsSalt: () => null,
            },
            dungeonState: state,
            dungeonRenderer: undefined,
            dungeonLoader: { atlasKey: () => 'atlas', unloadAllExcept: vi.fn() },
            itemManager,
            placeStairSprites: vi.fn(),
        });
        const build = (DungeonScene.prototype as unknown as {
            buildDetourFloor(this: unknown, map: string, floor: number, detour: string): Promise<void>;
        }).buildDetourFloor.call(stand, 'tiny_woods', 4, 'room');

        // The state is the treasure room's now. Nothing of the last floor
        // may stand over it while the art loads.
        expect(itemManager.ensureItemTexturesLoaded).toHaveBeenCalledOnce();
        expect(liveTiles(state)).not.toContain('60,40');
        expect(drawnTiles(sprites)).not.toContain('60,40');
        expect(drawnTiles(sprites).every(tile => liveTiles(state).includes(tile))).toBe(true);

        releaseArt();
        await build;
        expect(drawnTiles(sprites)).toEqual(liveTiles(state));
        // What lies behind a staircase's own door is never Trawl's (doc 95 §4.1).
        expect(liveTiles(state).length).toBeGreaterThan(0);
        expect(state.getLyingItems()).toEqual([]);
    });

    it('a teammate\'s claim takes the item off the floor and off the minimap at once', () => {
        const { call, state, itemManager, sprites, step, minimapItems } = floorScene();
        state.setItemAt(3, 1, 'oran_berry');
        state.setItemAt(5, 1, 'pecha_berry');
        itemManager.renderItems(state.getItemLocations());
        step();
        expect(minimapItems()).toEqual(['3,1', '5,1']);

        call('retireClaimedTile', 3, 1);

        expect(drawnTiles(sprites)).toEqual(['5,1']);
        expect(minimapItems()).toEqual(['5,1']);
    });

    it('a teammate\'s drop is drawn and on the minimap before the leader takes a step', () => {
        const { call, emit, state, sprites, step, minimapItems } = floorScene();
        call('setupEventHandlers');
        step();
        expect(minimapItems()).toEqual([]);

        // What `landPeerDrop` does when the throw lands here.
        state.setItemAt(4, 1, 'oran_berry');
        emit(AppEvents.ITEM_DROPPED, { x: 4, y: 1, itemKey: 'oran_berry', count: 1, replicated: true });

        expect(drawnTiles(sprites)).toEqual(['4,1']);
        expect(minimapItems()).toEqual(['4,1']);
    });

    it('a pickup with no step (the ground menu\'s Pick up) clears the sprite and the minimap', () => {
        const { call, emit, state, itemManager, sprites, step, minimapItems } = floorScene();
        call('setupEventHandlers');
        state.setItemAt(1, 1, 'oran_berry');
        state.setItemAt(2, 1, 'pecha_berry');
        itemManager.renderItems(state.getItemLocations());
        step();

        // `TurnEngine` 7348: the state first, then the event.
        state.pickUpItem(1, 1);
        emit(AppEvents.ITEM_PICKED_UP, { x: 1, y: 1, itemKey: 'oran_berry', count: 1 });

        expect(drawnTiles(sprites)).toEqual(['2,1']);
        expect(minimapItems()).toEqual(['2,1']);
    });

    it.each(['pickup', 'unseen-pickup', 'reinforcement', 'blast'] as const)(
        'an item the leader did not take (%s) clears the sprite and the minimap',
        cause => {
            const { call, emit, state, itemManager, sprites, step, minimapItems } = floorScene();
            call('setupEventHandlers');
            state.setItemAt(3, 1, 'oran_berry');
            state.setItemAt(5, 1, 'pecha_berry');
            itemManager.renderItems(state.getItemLocations());
            step();

            // An ally's Pickup or a wild, a wild out of sight, a Pokémon
            // trap, an explosion: the state first, then the event.
            state.pickUpItem(3, 1);
            emit(AppEvents.FLOOR_ITEMS_CONSUMED, { tiles: [{ x: 3, y: 1, itemKey: 'oran_berry', count: 1 }], cause });

            expect(drawnTiles(sprites)).toEqual(['5,1']);
            expect(minimapItems()).toEqual(['5,1']);
        },
    );

    it('a full-bag swap leaves one sprite on the tile, the dropped item\'s', () => {
        const { call, emit, state, itemManager, sprites } = floorScene();
        call('setupEventHandlers');
        state.setItemAt(1, 1, 'oran_berry');
        itemManager.renderItems(state.getItemLocations());

        // `TurnEngine` runs the swap: pick up, lay the dropped stack, then
        // ITEM_PICKED_UP and ITEM_DROPPED for the same tile, in that order.
        state.pickUpItem(1, 1);
        state.setItemAt(1, 1, 'pecha_berry', 1);
        emit(AppEvents.ITEM_PICKED_UP, { x: 1, y: 1, itemKey: 'oran_berry', count: 1 });
        emit(AppEvents.ITEM_DROPPED, { x: 1, y: 1, itemKey: 'pecha_berry', count: 1 });

        const live = sprites.filter(sprite => sprite.active);
        expect(live.map(sprite => sprite.texture.key)).toEqual([ITEM_CONFIGS['pecha_berry'].texture]);
        expect(drawnTiles(sprites)).toEqual(liveTiles(state));
    });
});

/**
 * Phantom items (Discord "Phantom Items" 2026-12-12, "funny lil tile bug"
 * 2026-12-13): a picked-up item's sprite and stack count stayed drawn, and
 * stayed on every later floor.
 *
 * Phaser never awaits an async preload, so `onCreate` starts at
 * `onPreload`'s first await and builds floor 1 at once when the tileset is
 * already cached (any repeat visit). The scene object is reused across
 * visits, and the item manager used to be made AFTER the preload's leader
 * read, so that build drew floor 1 with the LAST visit's manager, which the
 * preload then replaced. Nothing owned those sprites and counts any more:
 * a pickup redrew through the new manager and left them, and no floor build
 * cleared them.
 */
describe('a visit\'s floor items are drawn by that visit\'s item manager', () => {
    /**
     * A `DungeonScene` on a repeat visit, its `onPreload` held at its first
     * await (the tileset choice) until `chooseTileset` lets it go on to the
     * end, every load and read after it answered at once.
     */
    function revisitedScene() {
        const floor = floorScene();
        const lastVisit = floor.itemManager;
        let chooseTileset!: (mapName: string) => void;
        const tileset = new Promise<string>(resolve => {
            chooseTileset = resolve;
        });
        // The scene draws into itself (`createInjectableClass(DungeonItemManager, [this])`).
        const { add, textures, load, cameras } = floor.scene as unknown as Record<string, unknown>;
        Object.assign(floor.stand, {
            add,
            textures,
            load: Object.assign(load as object, { spritesheet: () => undefined, audio: () => undefined }),
            cameras,
            sceneVisit: {},
            run: {
                dungeon: () => ({ tileset: 'TinyWoods' }),
                // A run's tileset for a floor, read by the preload once a run
                // can change tileset partway down (#3045).
                floorTileset: () => 'TinyWoods',
                peekResumeFloor: () => undefined,
                isJoiningInProgress: () => false,
                isPit: () => false,
                isSeeded: () => false,
                isDojo: () => false,
            },
            chooseVisitTileset: () => tileset,
            beginFloorEntry: vi.fn(),
            entryRecovery: () => undefined,
            resolveFirstClearCap: () => Promise.resolve(null),
            bossFloorController: { beginRun: vi.fn() },
            saveService: { getLeader: () => Promise.resolve(null) },
            particleLoader: { preloadManifest: vi.fn() },
            sheetLoader: { preloadManifests: vi.fn() },
            assetService: { getAssetUrl: (path: string) => path },
            resetSpriteCache: vi.fn(),
            loadVisitTilesets: () => Promise.resolve(),
            injectableService: {
                createInjectableClass: (cls: new (scene: Scene) => DungeonItemManager, [scene]: [Scene]) =>
                    TestBed.runInInjectionContext(() => new cls(scene)),
            },
        });
        const manager = () => (floor.stand as { itemManager: DungeonItemManager }).itemManager;
        return { ...floor, lastVisit, manager, chooseTileset };
    }

    it('has this visit\'s manager in place before the preload first waits, the last one retired', () => {
        const { call, state, lastVisit, manager, sprites } = revisitedScene();
        // The last visit left an item drawn (its display list then went with
        // the scene's shutdown).
        state.setItemAt(7, 7, 'oran_berry', 2);
        lastVisit.renderItems(state.getItemLocations());
        const leftOver = sprites.filter(sprite => sprite.active);

        void call('onPreload');

        expect(manager()).not.toBe(lastVisit);
        expect(leftOver.every(sprite => !sprite.active)).toBe(true);
    });

    it('floor 1, built before the preload is done, is taken down by a pickup and by the next floor', async () => {
        const { call, emit, state, manager, sprites, chooseTileset } = revisitedScene();
        call('setupEventHandlers');
        const preload = call('onPreload') as Promise<void>;

        // `onCreate` → `buildDungeon` while `onPreload` waits (`buildDungeon`
        // reads `this.itemManager` as it draws).
        state.setItemAt(1, 1, 'oran_berry', 3);
        state.setItemAt(2, 1, 'pecha_berry');
        manager().clear();
        manager().renderItems(state.getItemLocations());

        // …and only then does the preload run to its end.
        chooseTileset('TinyWoods');
        await preload;

        state.pickUpItem(1, 1);
        emit(AppEvents.ITEM_PICKED_UP, { x: 1, y: 1, itemKey: 'oran_berry', count: 3 });
        expect(drawnTiles(sprites)).toEqual(['2,1']);

        // The next floor's build.
        const next = new DungeonStateManager();
        next.setItemAt(5, 5, 'pecha_berry');
        manager().clear();
        manager().renderItems(next.getItemLocations());
        expect(drawnTiles(sprites)).toEqual(['5,5']);
    });
});
