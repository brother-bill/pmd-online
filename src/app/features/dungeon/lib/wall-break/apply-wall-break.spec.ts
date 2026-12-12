import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TerrainType, type Tile } from '../../../../shared/lib/floor-generator';
import { dtefAtlasFrames, fakeTileScene, tilesFromRows } from '../../../../../testing/dungeon-tile-scene.fake';
import { SimpleDungeonRenderer } from '../dungeon-renderer/simple-dungeon-renderer';
import { DungeonStateManager } from '../dungeon-state';
import { DungeonTurnStore } from '../turn-system/dungeon-turn.store';
import { EntityGrid } from '../turn-system/entity-grid';
import { createEntityStats } from '../turn-system/entity-stats-factory';
import { TurnEngine } from '../turn-system/turn-engine';
import { applyWallBreak } from './apply-wall-break';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * `applyWallBreak`: the one call that breaks a wall everywhere it lives —
 * the generator's tiles, the renderer (and through its data manager, the
 * turn engine's walkability), and the store's terrain, which the minimap's
 * wall layer is cached on by identity.
 */

const CORRIDOR = [
    '#######',
    '#######',
    '#.....#',
    '###U###',
    '#######',
];

/** The store's terrain grid, the shape the dungeon scene builds it in. */
function terrainOf(tiles: Tile[][]): number[][] {
    return tiles.map(column => column.map(tile => tile.terrain_flags.terrain_type));
}

function setup() {
    const tiles = tilesFromRows(CORRIDOR);
    const fake = fakeTileScene('atlas', dtefAtlasFrames());
    const renderer = new SimpleDungeonRenderer(fake.scene, tiles.length, tiles[0].length, 'test', 'atlas');
    renderer.renderTiles(tiles);
    const store = TestBed.inject(DungeonTurnStore);
    store.setTerrainData(terrainOf(tiles));

    // The turn engine reads walkability off the renderer's data manager.
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    const player = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 2 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 10),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
    };
    const engine = new TurnEngine(store, new EntityGrid(), renderer.getDataManager(), player as never, state);
    return { tiles, renderer, store, engine };
}

describe('applyWallBreak', () => {
    beforeEach(() => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
    });

    it('breaks the wall: the turn engine can walk onto it, and the store has it as ground', () => {
        const { tiles, renderer, store, engine } = setup();
        const at = { x: 3, y: 1 };
        expect(engine.isWalkable(at)).toBe(false);

        expect(applyWallBreak({ tiles, renderer, store }, at)).toBe(true);

        expect(engine.isWalkable(at)).toBe(true);
        expect(tiles[3][1].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_NORMAL);
        expect(store.terrainData()![3][1]).toBe(TerrainType.TERRAIN_NORMAL);
        expect(store.terrainData()).toEqual(terrainOf(tiles));
    });

    it('hands the minimap a new terrain array', () => {
        const { tiles, renderer, store } = setup();
        const before = store.terrainData();

        applyWallBreak({ tiles, renderer, store }, { x: 3, y: 1 });

        expect(store.terrainData()).not.toBe(before);
        // The old array is untouched: whoever cached it still holds the old floor.
        expect(before![3][1]).toBe(TerrainType.TERRAIN_WALL);
    });

    it('refuses unbreakable, impassable and border walls, touching nothing', () => {
        const { tiles, store, engine } = setup();
        tiles[2][1].terrain_flags.f_impassable_wall = true;
        const renderer = { retileAround: vi.fn() };
        const before = store.terrainData();

        for (const at of [{ x: 3, y: 3 }, { x: 2, y: 1 }, { x: 0, y: 2 }, { x: 3, y: 4 }]) {
            expect(applyWallBreak({ tiles, renderer, store }, at), `${at.x},${at.y}`).toBe(false);
            expect(engine.isWalkable(at)).toBe(false);
        }
        expect(renderer.retileAround).not.toHaveBeenCalled();
        expect(store.terrainData()).toBe(before);
    });

    it('is a no-op the second time', () => {
        const { tiles, renderer, store } = setup();
        expect(applyWallBreak({ tiles, renderer, store }, { x: 3, y: 1 })).toBe(true);
        const once = store.terrainData();
        const retile = vi.spyOn(renderer, 'retileAround');

        expect(applyWallBreak({ tiles, renderer, store }, { x: 3, y: 1 })).toBe(false);
        expect(retile).not.toHaveBeenCalled();
        expect(store.terrainData()).toBe(once);
    });
});

describe('DungeonTurnStore.setTerrainAt', () => {
    beforeEach(() => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
    });

    it('patches a new array and a new column, leaving the old ones as they were', () => {
        const store = TestBed.inject(DungeonTurnStore);
        const terrain = [[0, 0], [0, 0], [1, 1]];
        store.setTerrainData(terrain);

        store.setTerrainAt(1, 0, TerrainType.TERRAIN_NORMAL);

        const next = store.terrainData()!;
        expect(next).not.toBe(terrain);
        expect(next[1]).not.toBe(terrain[1]);
        expect(next[0]).toBe(terrain[0]); // untouched columns are shared
        expect(next).toEqual([[0, 0], [1, 0], [1, 1]]);
        expect(terrain).toEqual([[0, 0], [0, 0], [1, 1]]);
    });

    it('keeps the same array when nothing changes: no terrain, off the map, or the same terrain', () => {
        const store = TestBed.inject(DungeonTurnStore);
        store.setTerrainAt(0, 0, TerrainType.TERRAIN_NORMAL);
        expect(store.terrainData()).toBeNull();

        const terrain = [[0, 1]];
        store.setTerrainData(terrain);
        store.setTerrainAt(0, 1, TerrainType.TERRAIN_NORMAL);
        store.setTerrainAt(5, 0, TerrainType.TERRAIN_NORMAL);
        store.setTerrainAt(0, 9, TerrainType.TERRAIN_NORMAL);
        expect(store.terrainData()).toBe(terrain);
    });
});
