import { vi } from 'vitest';

// A real TurnEngine wraps a Phaser EventEmitter in its EventBus; the shared
// factory stands in for the package.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { DmaType } from '../dungeon-renderer/dungeon-tile-selector';
import { DungeonGenerator, floorGenerationProps } from '../dungeon-generator/dungeon-generator';
import { groundRegion, type GridPoint } from '../dungeon-generator/floor-reachability';
import { DungeonStateManager } from '../dungeon-state';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { TurnEngine } from './turn-engine';
import { CombatResolver } from './combat-resolver';
import type { DungeonEntity } from './entity-types';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * A warp lands only where a walker can reach the stairs from (player
 * report 2026-12-04): a Water-type leader stepped on a Warp Trap and came
 * down in a room of water walled in on every side, with no way out. The
 * warp picked any tile the warped Pokémon could stand on, and the
 * generator's rivers leave walled-in water all over the deeper floors (a
 * sweep of DL 8 x seeds 1-300 found it on most of them). It now picks only
 * plain ground in the stairs' walking region, whoever is warped.
 */

/** The generator's DmaType for a tile, as the renderer stores it. */
const DMA: Partial<Record<number, number>> = {
    [TerrainType.TERRAIN_WALL]: DmaType.WALL,
    [TerrainType.TERRAIN_SECONDARY]: DmaType.SECONDARY,
    [TerrainType.TERRAIN_NORMAL]: DmaType.FLOOR,
    [TerrainType.TERRAIN_CHASM]: DmaType.SECONDARY,
};

function realFloor(dl: number, seed: number) {
    const { result } = DungeonGenerator.generateReachableFloor({
        seed,
        floorProperties: floorGenerationProps(dl),
    });
    const step = result.generationSteps[result.generationSteps.length - 1];
    const info = step.dungeon_generation_info;
    return {
        tiles: step.dungeon_data.list_tiles,
        spawn: { x: info.player_spawn_x, y: info.player_spawn_y },
        stairs: { x: info.stairs_spawn_x, y: info.stairs_spawn_y },
    };
}

function makeEntity(species: string, pos: GridPoint, isPlayer: boolean): DungeonEntity {
    return {
        id: isPlayer ? 'player' : species,
        speciesName: species,
        pokemonId: '0007',
        position: { ...pos },
        direction: 'right',
        stats: createEntityStats(species, 10),
        moves: ['Tackle'],
        isPlayer,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        warpTo(this: DungeonEntity, to: GridPoint) {
            this.position = { ...to };
        },
    } as DungeonEntity;
}

function makeEngine(tiles: Tile[][], spawn: GridPoint, species: string) {
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    const store = {
        floorNumber: () => 1,
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        setOnShopCarpet: vi.fn(),
        terrainData: () => null,
        turnNumber: () => 1,
    };
    const dataManager = {
        getTileAt: (x: number, y: number) => {
            const tile = tiles[x]?.[y];
            return tile ? { type: DMA[tile.terrain_flags.terrain_type] ?? -1 } : undefined;
        },
    };
    const player = makeEntity(species, spawn, true);
    const grid = new EntityGrid();
    grid.add(player);
    const engine = new TurnEngine(store as never, grid, dataManager as never, player as never, state as never);
    return { engine, player };
}

const isWater = (tiles: Tile[][], p: GridPoint) =>
    tiles[p.x][p.y].terrain_flags.terrain_type === TerrainType.TERRAIN_SECONDARY;
const isGround = (tiles: Tile[][], x: number, y: number) =>
    tiles[x]?.[y]?.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL;

/** Warp `entity` `times` times and return where it landed each time. */
function landings(engine: TurnEngine, entity: DungeonEntity, times: number): GridPoint[] {
    const out: GridPoint[] = [];
    for (let i = 0; i < times; i++) {
        expect(engine.warpEntity(entity)).toBe(true);
        out.push({ ...entity.position });
    }
    return out;
}

describe('a warp never lands in a sealed region', () => {
    it('a Water-type leader on DL 8 seed 2 (a walled-in pond of 60 water tiles) lands on the stairs side, on ground', () => {
        const { tiles, spawn, stairs } = realFloor(8, 2);
        // The reproduction holds: this floor has water a swimmer can stand
        // in that no tile path, swimming included, joins to the stairs.
        const swimmable = groundRegion(
            tiles.length,
            (x, y) => isGround(tiles, x, y) || tiles[x]?.[y]?.terrain_flags.terrain_type === TerrainType.TERRAIN_SECONDARY,
            [stairs],
        );
        let sealedWater = 0;
        for (let x = 0; x < tiles.length; x++) {
            for (let y = 0; y < tiles[x].length; y++) {
                if (isWater(tiles, { x, y }) && !swimmable.has(x, y)) sealedWater++;
            }
        }
        expect(sealedWater).toBeGreaterThanOrEqual(60);

        const { engine, player } = makeEngine(tiles, spawn, 'Squirtle');
        expect(engine.isWalkableFor(player, { x: 50, y: 15 })).toBe(true); // the pond, to a swimmer
        const walkable = groundRegion(tiles.length, (x, y) => isGround(tiles, x, y), [stairs]);
        for (const at of landings(engine, player, 300)) {
            expect(isWater(tiles, at), `${at.x},${at.y}`).toBe(false);
            expect(walkable.has(at.x, at.y), `${at.x},${at.y}`).toBe(true);
        }
    });

    it('a walker on DL 1 seed 48 (4 ground tiles walled off) never lands in that pocket', () => {
        // Seed 210 had an 11-tile pocket until generator 18, whose own stairs
        // check rebuilt that layout.
        const { tiles, spawn, stairs } = realFloor(1, 48);
        const walkable = groundRegion(tiles.length, (x, y) => isGround(tiles, x, y), [stairs]);
        const pocket: GridPoint[] = [];
        for (let x = 0; x < tiles.length; x++) {
            for (let y = 0; y < tiles[x].length; y++) {
                if (isGround(tiles, x, y) && !walkable.has(x, y)) pocket.push({ x, y });
            }
        }
        expect(pocket.length).toBe(4);

        const { engine, player } = makeEngine(tiles, spawn, 'Pikachu');
        for (const at of landings(engine, player, 300)) {
            expect(walkable.has(at.x, at.y), `${at.x},${at.y}`).toBe(true);
        }
    });

    it('the Teleport move lands by the same rule (DL 8 seed 2, a Water-type caster)', () => {
        // Discord #chat 2026-12-05: Teleport put the player on special
        // tiles. The move goes through the engine's own `warpEntity`.
        const { tiles, spawn, stairs } = realFloor(8, 2);
        const { engine, player } = makeEngine(tiles, spawn, 'Squirtle');
        const walkable = groundRegion(tiles.length, (x, y) => isGround(tiles, x, y), [stairs]);
        for (let i = 0; i < 100; i++) {
            const [result] = CombatResolver.resolve(
                player,
                { type: 'attack', moveName: 'Teleport', direction: player.direction },
                engine,
            );
            expect(result.targetId).toBe(player.id);
            const at = player.position;
            expect(isWater(tiles, at), `${at.x},${at.y}`).toBe(false);
            expect(walkable.has(at.x, at.y), `${at.x},${at.y}`).toBe(true);
        }
    });

    it('a floor with no stairs (a boss arena) keeps the old rule: any tile the Pokémon can stand on', () => {
        // A 56x32 floor (the size the warp draws over) of wall, with one
        // room: ground on its left half, water on its right, no staircase.
        const tiles: Tile[][] = [];
        for (let x = 0; x < 56; x++) {
            tiles[x] = [];
            for (let y = 0; y < 32; y++) {
                const tile = new Tile();
                const inRoom = x >= 10 && x < 40 && y >= 8 && y < 24;
                tile.terrain_flags.terrain_type = !inRoom
                    ? TerrainType.TERRAIN_WALL
                    : x < 25
                      ? TerrainType.TERRAIN_NORMAL
                      : TerrainType.TERRAIN_SECONDARY;
                tiles[x][y] = tile;
            }
        }
        const { engine, player } = makeEngine(tiles, { x: 12, y: 10 }, 'Squirtle');
        // With no stairs to flood from, the water takes the swimmer too.
        expect(landings(engine, player, 40).some(at => isWater(tiles, at))).toBe(true);
    });
});
