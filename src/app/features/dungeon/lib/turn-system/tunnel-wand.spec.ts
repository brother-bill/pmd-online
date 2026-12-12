import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { BURIED_LOOT_TABLE } from '../../../../shared/config/buried-loot.config';
import { FLOOR_LOOT_POOL, ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import { TerrainType } from '../../../../shared/lib/floor-generator';
import type { Direction8, GridPosition } from '../../../../shared/types/grid';
import { dtefAtlasFrames, fakeTileScene, tilesFromRows } from '../../../../../testing/dungeon-tile-scene.fake';
import { SimpleDungeonRenderer } from '../dungeon-renderer/simple-dungeon-renderer';
import { DungeonStateManager } from '../dungeon-state';
import { applyWallBreak } from '../wall-break/apply-wall-break';
import { DungeonTurnStore } from './dungeon-turn.store';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import { ItemUseHandler } from './item-use-handler';
import { TurnEngine } from './turn-engine';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * The Tunnel Wand: used from the bag, it breaks the straight line of
 * breakable walls its user faces and stops at the first tile that is not one
 * (open ground, an unbreakable or impassable wall, the border). Each wall goes
 * through the engine's one break path (`TurnEngine.breakWallAt` →
 * `onWallBroken`), so it opens in the tiles, the renderer, the engine's
 * walkability and the store, and its buried item comes out onto the ground.
 *
 * Driven through the real ItemUseHandler, TurnEngine, renderer, data
 * manager, floor state and turn store; the hook is the scene's wiring.
 */

/**
 * Row 3 runs into an unbreakable wall at (5, 3), row 5 into an impassable one
 * at (7, 5), row 4 into the border. Column 1 is an open corridor.
 */
const MAP = [
    '##########',
    '#........#',
    '#.########',
    '#.###U####',
    '#.########',
    '#.#####X##',
    '#.########',
    '##########',
];

/** A wall, then open ground, then a wall: the line stops at the ground. */
const GAPPED = [
    '#######',
    '#.#.#.#',
    '#######',
];

/** Open ground, then an unbreakable wall straight away. */
const BEFORE_UNBREAKABLE = [
    '#####',
    '#.U.#',
    '#####',
];

interface FixtureOptions {
    map?: readonly string[];
    from: GridPosition;
    facing: Direction8;
    /** Wire the scene's hook (default true). Off is the Colosseum. */
    hook?: boolean;
    wands?: number;
}

function fixture(opts: FixtureOptions) {
    const tiles = tilesFromRows(opts.map ?? MAP);
    const fake = fakeTileScene('atlas', dtefAtlasFrames());
    const renderer = new SimpleDungeonRenderer(fake.scene, tiles.length, tiles[0].length, 'test', 'atlas');
    renderer.renderTiles(tiles);
    const store = TestBed.inject(DungeonTurnStore);
    store.setTerrainData(tiles.map(column => column.map(tile => tile.terrain_flags.terrain_type)));
    for (let i = 0; i < (opts.wands ?? 1); i++) store.addToInventory('tunnel_wand', 1);
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);

    const leader = {
        id: 'player',
        speciesName: 'Machop',
        pokemonId: '0066',
        position: { ...opts.from },
        direction: opts.facing,
        stats: createEntityStats('Machop', 10),
        moves: ['Low Kick'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
    } as unknown as DungeonEntity;
    const grid = new EntityGrid();
    grid.add(leader);
    const engine = new TurnEngine(store, grid, renderer.getDataManager(), leader as never, state);
    const keys: string[] = [];
    vi.spyOn(engine, 'addMessage').mockImplementation(key => {
        keys.push(typeof key === 'string' ? key : key.key);
    });

    const broken: GridPosition[] = [];
    if (opts.hook ?? true) {
        engine.onWallBroken = at => {
            broken.push(at);
            applyWallBreak({ tiles, renderer, store }, at);
        };
    }
    const handler = new ItemUseHandler(store, undefined, undefined, state);
    const wands = () => store.inventory().find(slot => slot.itemKey === 'tunnel_wand')?.count ?? 0;
    const terrainAt = (x: number, y: number) => tiles[x][y].terrain_flags.terrain_type;
    return {
        tiles,
        store,
        state,
        engine,
        leader,
        broken,
        keys,
        wands,
        terrainAt,
        use: () => handler.useItem('tunnel_wand', leader, engine),
    };
}

const WALL = TerrainType.TERRAIN_WALL;
const GROUND = TerrainType.TERRAIN_NORMAL;

describe('Tunnel Wand', () => {
    beforeEach(() => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
    });

    it('breaks the line of walls it faces and stops at an unbreakable wall', async () => {
        const f = fixture({ from: { x: 1, y: 3 }, facing: 'right' });

        expect(await f.use()).toBe(true);

        expect(f.broken).toEqual([{ x: 2, y: 3 }, { x: 3, y: 3 }, { x: 4, y: 3 }]);
        for (const x of [2, 3, 4]) {
            expect(f.terrainAt(x, 3), `${x},3`).toBe(GROUND);
            expect(f.engine.isWalkable({ x, y: 3 }), `${x},3`).toBe(true);
            expect(f.store.terrainData()![x][3], `${x},3`).toBe(GROUND);
        }
        expect(f.terrainAt(5, 3)).toBe(WALL);
        expect(f.tiles[5][3].terrain_flags.f_unbreakable).toBe(true);
        // The rows either side are untouched.
        for (const x of [2, 3, 4, 5]) {
            expect(f.terrainAt(x, 2)).toBe(WALL);
            expect(f.terrainAt(x, 4)).toBe(WALL);
        }
        expect(f.keys).toEqual(['dungeon.log.item.used', 'dungeon.log.item.tunnel-many']);
        expect(f.wands()).toBe(0);
    });

    it('stops at an impassable wall', async () => {
        const f = fixture({ from: { x: 1, y: 5 }, facing: 'right' });

        expect(await f.use()).toBe(true);

        expect(f.broken.map(at => at.x)).toEqual([2, 3, 4, 5, 6]);
        expect(f.terrainAt(7, 5)).toBe(WALL);
        expect(f.tiles[7][5].terrain_flags.f_impassable_wall).toBe(true);
        expect(f.terrainAt(8, 5)).toBe(WALL);
    });

    it('stops at the border, which never breaks', async () => {
        const f = fixture({ from: { x: 1, y: 4 }, facing: 'right' });

        expect(await f.use()).toBe(true);

        expect(f.broken.map(at => at.x)).toEqual([2, 3, 4, 5, 6, 7, 8]);
        expect(f.terrainAt(9, 4)).toBe(WALL);
    });

    it('runs down a column as well as along a row, to the border', async () => {
        const f = fixture({ from: { x: 3, y: 1 }, facing: 'down' });

        expect(await f.use()).toBe(true);

        expect(f.broken).toEqual([2, 3, 4, 5, 6].map(y => ({ x: 3, y })));
        expect(f.terrainAt(3, 7)).toBe(WALL);
    });

    it('stops at open ground, leaving the wall beyond it standing', async () => {
        const f = fixture({ map: GAPPED, from: { x: 1, y: 1 }, facing: 'right' });

        expect(await f.use()).toBe(true);

        expect(f.broken).toEqual([{ x: 2, y: 1 }]);
        expect(f.terrainAt(4, 1)).toBe(WALL);
        expect(f.keys).toEqual(['dungeon.log.item.used', 'dungeon.log.item.tunnel-one']);
    });

    it('digs out what was buried in the walls it broke, and costs no Belly', async () => {
        const f = fixture({ from: { x: 1, y: 3 }, facing: 'right' });
        f.state.restoreBuriedItem(3, 3, { itemKey: 'sitrus_berry', count: 1 });
        const belly = f.store.belly();

        await f.use();

        expect(f.state.hasBuriedItemAt(3, 3)).toBe(false);
        expect(f.state.getTileStateAt(3, 3)?.hasItem).toEqual({ itemKey: 'sitrus_berry', count: 1, pickedUp: false });
        expect(f.store.belly()).toBe(belly);
    });

    it('with nothing to dig, says so and is neither spent nor used', async () => {
        // Open ground ahead, the border ahead, an unbreakable wall ahead.
        for (const { map, from, facing } of [
            { map: MAP, from: { x: 1, y: 2 }, facing: 'down' as const },
            { map: MAP, from: { x: 1, y: 3 }, facing: 'left' as const },
            { map: BEFORE_UNBREAKABLE, from: { x: 1, y: 1 }, facing: 'right' as const },
        ]) {
            TestBed.resetTestingModule();
            TestBed.configureTestingModule({});
            const f = fixture({ map, from, facing });

            expect(await f.use(), `${from.x},${from.y} ${facing}`).toBe(false);

            expect(f.broken).toEqual([]);
            expect(f.wands()).toBe(1);
            expect(f.keys).toEqual(['dungeon.log.item.tunnel-nothing']);
        }
    });

    it('digs a diagonal only past open corners, the walking rule', async () => {
        // From the corridor's corner the first diagonal wall has two open
        // corners; the next one is boxed in by rock.
        const corner = fixture({ from: { x: 1, y: 1 }, facing: 'down-right' });
        expect(await corner.use()).toBe(true);
        expect(corner.broken).toEqual([{ x: 2, y: 2 }]);
        expect(corner.terrainAt(3, 3)).toBe(WALL);

        // Through solid rock a diagonal cuts a wall's corner at once.
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        const rock = fixture({ from: { x: 1, y: 4 }, facing: 'down-right' });
        expect(await rock.use()).toBe(false);
        expect(rock.broken).toEqual([]);
        expect(rock.wands()).toBe(1);
    });

    it('breaks nothing where no break hook is wired', async () => {
        const f = fixture({ from: { x: 1, y: 3 }, facing: 'right', hook: false });

        expect(await f.use()).toBe(false);

        expect(f.terrainAt(2, 3)).toBe(WALL);
        expect(f.wands()).toBe(1);
    });
});

describe('TurnEngine.breakWallAt: the buried item', () => {
    beforeEach(() => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
    });

    it("digs it out by default, and with buried: 'destroy' takes it out of the game", () => {
        const f = fixture({ from: { x: 1, y: 3 }, facing: 'right' });
        f.state.restoreBuriedItem(2, 3, { itemKey: 'zinc', count: 1 });
        f.state.restoreBuriedItem(3, 3, { itemKey: 'iron', count: 1 });

        expect(f.engine.breakWallAt({ x: 2, y: 3 }, f.leader)).toBe(true);
        expect(f.engine.breakWallAt({ x: 3, y: 3 }, f.leader, { buried: 'destroy' })).toBe(true);

        expect(f.state.getTileStateAt(2, 3)?.hasItem?.itemKey).toBe('zinc');
        expect(f.state.hasBuriedItemAt(3, 3)).toBe(false);
        expect(f.state.getTileStateAt(3, 3)?.hasItem).toBeUndefined();
        expect(f.terrainAt(3, 3)).toBe(GROUND);
        // A wall already broken is refused.
        expect(f.engine.breakWallAt({ x: 3, y: 3 }, f.leader)).toBe(false);
    });
});

describe('Tunnel Wand: where it comes from', () => {
    it('is never sold and never lies on the floor', () => {
        const wand = ITEM_REGISTRY['tunnel_wand'];
        expect(wand.effect).toEqual({ kind: 'tunnel' });
        expect(wand.shopWeight).toBe(0);
        expect(wand.stallWeight).toBeUndefined();
        expect(wand.floorLoot).toBeFalsy();
        expect(FLOOR_LOOT_POOL).not.toContain('tunnel_wand');
    });

    it('is dug out of a wall: a rare row, appended to the buried table', () => {
        const total = BURIED_LOOT_TABLE.reduce((sum, row) => sum + row.weight, 0);
        const row = BURIED_LOOT_TABLE.find(entry => entry.itemId === 'tunnel_wand');
        expect(row).toBeDefined();
        expect(row!.weight / total).toBeLessThanOrEqual(0.01);
        // Only rows appended later follow it (the Golden Apple, 2026-12-07).
        const after = BURIED_LOOT_TABLE.slice(BURIED_LOOT_TABLE.indexOf(row!) + 1).map(entry => entry.itemId);
        expect(after).toEqual(['golden_apple']);
    });
});
