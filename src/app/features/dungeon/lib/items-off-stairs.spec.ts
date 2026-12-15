import { afterEach, describe, expect, it, vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { Tile, TerrainType } from '../../../shared/lib/floor-generator';
import { DungeonStateManager, tileRefusesFloorItem } from './dungeon-state';
import { DungeonGenerator } from './dungeon-generator/dungeon-generator';
import { TurnEngine } from './turn-system/turn-engine';
import { EntityGrid } from './turn-system/entity-grid';
import { createEntityStats } from './turn-system/entity-stats-factory';
import { EventBus } from '../../../shared/events/event-bus';
import { AppEvents } from '../../../shared/events/event-types';
import { dungeonLevel, getDungeonById } from '../../../shared/config/dungeon-registry';
import { floorSeedFrom, resetGameplayRng } from '../../../shared/lib/util/rng';
import type { GridPosition } from '../../../shared/types/grid';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';

/**
 * Items never land on the stairs (#5850, player report 2026-12-06): an item
 * there can only be picked up by stepping onto the way down. Three layers
 * keep them apart: the floor generator never flags an item spawn on the
 * stairs, the floor state never builds one there, and every run-time drop
 * (the scatter behind the Trip trap, Collector's box and enemy drops; a
 * throw's landing) walks past the stairs to another tile.
 */

afterEach(() => resetGameplayRng());

const SIZE = 7;
const LEADER = { x: 3, y: 3 };

/** A 7×7 room ringed by wall, with stairs wherever the test puts them. */
function roomTiles(stairs: GridPosition, items: readonly GridPosition[] = []): Tile[][] {
    const tiles: Tile[][] = [];
    for (let x = 0; x < SIZE; x++) {
        tiles[x] = [];
        for (let y = 0; y < SIZE; y++) {
            const tile = new Tile();
            const edge = x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1;
            tile.terrain_flags.terrain_type = edge
                ? TerrainType.TERRAIN_WALL
                : TerrainType.TERRAIN_NORMAL;
            tile.room_index = edge ? 0xff : 0;
            tiles[x][y] = tile;
        }
    }
    tiles[stairs.x][stairs.y].spawn_or_visibility_flags.f_stairs = true;
    for (const at of items) tiles[at.x][at.y].spawn_or_visibility_flags.f_item = true;
    return tiles;
}

describe('the floor state builds no item on the stairs', () => {
    it('drops an item flag that shares the stairs tile, and keeps the stairs', () => {
        const stairs = { x: 2, y: 2 };
        const state = new DungeonStateManager();
        state.processGenerationResult(roomTiles(stairs, [stairs, { x: 4, y: 4 }]), NEUTRAL_LOOT_KEY);
        expect(state.getTileStateAt(stairs.x, stairs.y)?.hasItem).toBeUndefined();
        expect(state.getTileStateAt(stairs.x, stairs.y)?.hasStairs?.direction).toBe('down');
        expect(state.getTileStateAt(4, 4)?.hasItem?.pickedUp).toBe(false);
    });

    it('refuses a new floor item on any staircase, or on a live item', () => {
        expect(tileRefusesFloorItem(undefined)).toBe(false);
        expect(tileRefusesFloorItem({})).toBe(false);
        expect(tileRefusesFloorItem({ hasStairs: { hidden: true } })).toBe(true);
        expect(tileRefusesFloorItem({ hasItem: { pickedUp: false } })).toBe(true);
        expect(tileRefusesFloorItem({ hasItem: { pickedUp: true } })).toBe(false);
    });
});

describe('a drop on or beside the stairs lands on another tile (TurnEngine.scatterItem)', () => {
    function dropFrom(state: DungeonStateManager): {
        landed: GridPosition[];
        fromBag: (true | undefined)[];
        ok: boolean;
    } {
        const store = {
            floorNumber: () => 3,
            looseCount: () => 1,
            removeFromInventory: vi.fn(() => 1),
            addMessage: vi.fn(),
            syncEntities: vi.fn(),
            markExplored: vi.fn(),
            setMinimapPois: vi.fn(),
            terrainData: () => null,
        };
        const player = {
            id: 'player',
            speciesName: 'Piplup',
            pokemonId: '0393',
            position: { ...LEADER },
            direction: 'down' as const,
            stats: createEntityStats('Piplup', 10),
            moves: ['Pound'],
            isPlayer: true,
            isAlly: false,
            statuses: [],
        };
        const engine = new TurnEngine(
            store as never,
            new EntityGrid(),
            {
                getTileAt: (x: number, y: number) => {
                    const edge = x <= 0 || y <= 0 || x >= SIZE - 1 || y >= SIZE - 1;
                    return { type: edge ? 0 : 1, roomIndex: edge ? 0xff : 0 };
                },
            } as never,
            player as never,
            state,
        );
        const landed: GridPosition[] = [];
        const fromBag: (true | undefined)[] = [];
        const onDrop = (at: { x: number; y: number; fromBag?: true }) => {
            landed.push({ x: at.x, y: at.y });
            fromBag.push(at.fromBag);
        };
        EventBus.on(AppEvents.ITEM_DROPPED, onDrop);
        try {
            const ok = engine.debugDropFloorItem('oran_berry');
            return { landed, fromBag, ok };
        } finally {
            EventBus.off(AppEvents.ITEM_DROPPED, onDrop);
        }
    }

    it('a drop by a leader standing ON the stairs goes next door', () => {
        const state = new DungeonStateManager();
        state.processGenerationResult(roomTiles(LEADER), NEUTRAL_LOOT_KEY);
        const { landed, fromBag, ok } = dropFrom(state);
        expect(ok).toBe(true);
        expect(landed).toHaveLength(1);
        // The debug drop took it out of the bag: marked for a co-op refund (#6482)
        expect(fromBag).toEqual([true]);
        expect(landed[0]).not.toEqual(LEADER);
        expect(state.getTileStateAt(LEADER.x, LEADER.y)?.hasItem).toBeUndefined();
        const item = state.getTileStateAt(landed[0].x, landed[0].y)?.hasItem;
        expect(item?.itemKey).toBe('oran_berry');
    });

    it('a drop that spills off a taken tile walks past the stairs beside it', () => {
        // The leader's own tile is taken, and the stairs sit on the FIRST
        // neighbor the scatter tries (up), so before #5850 the drop landed
        // there.
        const stairs = { x: LEADER.x, y: LEADER.y - 1 };
        const state = new DungeonStateManager();
        state.processGenerationResult(roomTiles(stairs, [LEADER]), NEUTRAL_LOOT_KEY);
        const { landed } = dropFrom(state);
        expect(landed).toHaveLength(1);
        expect(landed[0]).not.toEqual(stairs);
        expect(landed[0]).not.toEqual(LEADER);
        expect(state.getTileStateAt(stairs.x, stairs.y)?.hasItem).toBeUndefined();
    });

    it('a hidden staircase nobody has seen is skipped too', () => {
        const stairs = { x: LEADER.x, y: LEADER.y - 1 };
        const state = new DungeonStateManager();
        state.processGenerationResult(roomTiles(stairs, [LEADER]), NEUTRAL_LOOT_KEY, stairs);
        expect(state.getTileStateAt(stairs.x, stairs.y)?.hasStairs?.hidden).toBe(true);
        const { landed } = dropFrom(state);
        expect(landed[0]).not.toEqual(stairs);
        expect(state.getTileStateAt(stairs.x, stairs.y)?.hasItem).toBeUndefined();
    });
});

describe('the floor generator spawns no item on the stairs', () => {
    // The normal-item loop and the monster house's item/trap loop each
    // picked from lists that never looked at the stairs. Before #5850,
    // `floorSeedFrom(0xabc, 2)` put an item on the stairs in each of these
    // dungeons (11 of 600 floors across the first 40 dungeons, 15 seeds
    // each); the rest of the sweep is there so a fix that only moves the
    // collision elsewhere still fails.
    const DUNGEONS = ['great-canyon', 'miracle-sea', 'mt-steel-depths'];
    const SEEDS = Array.from({ length: 20 }, (_, i) => floorSeedFrom(0xabc, i + 1));

    it.each(DUNGEONS)('%s: no generated tile holds both', id => {
        const def = getDungeonById(id);
        if (!def) throw new Error(`no dungeon ${id}`);
        const dl = dungeonLevel(def.index);
        const collisions: string[] = [];
        let stairsSeen = 0;
        for (const seed of SEEDS) {
            const { result } = DungeonGenerator.generateReachableFloor({
                storeAllSteps: false,
                seed,
                dungeonLevel: dl,
                dungeon: def,
            });
            const tiles =
                result.generationSteps[result.generationSteps.length - 1].dungeon_data.list_tiles;
            for (let x = 0; x < tiles.length; x++) {
                for (let y = 0; y < tiles[x].length; y++) {
                    const flags = tiles[x][y].spawn_or_visibility_flags;
                    if (!flags.f_stairs) continue;
                    stairsSeen++;
                    if (flags.f_item) collisions.push(`seed ${seed} at ${x},${y}`);
                }
            }
        }
        expect(stairsSeen).toBeGreaterThanOrEqual(SEEDS.length);
        expect(collisions).toEqual([]);
    });
});
