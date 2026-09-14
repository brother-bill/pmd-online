import { describe, expect, it } from 'vitest';
import { Tile, TerrainType } from '../../dungeon-mystery';
import { carveGroundPath, isReachableOnFoot } from './floor-reachability';
import { DungeonGenerator, floorGenerationProps } from './dungeon-generator';
import { floorSeedFrom } from '../rng';

/** Build a tile grid from rows of characters: '.' ground, '#' wall, '~' water, 'v' chasm. */
function grid(rows: string[]): Tile[][] {
    const height = rows.length;
    const width = rows[0].length;
    const tiles: Tile[][] = [];
    for (let x = 0; x < width; x++) {
        tiles[x] = [];
        for (let y = 0; y < height; y++) {
            const tile = new Tile();
            tile.terrain_flags.terrain_type = {
                '.': TerrainType.TERRAIN_NORMAL,
                '#': TerrainType.TERRAIN_WALL,
                '~': TerrainType.TERRAIN_SECONDARY,
                v: TerrainType.TERRAIN_CHASM,
            }[rows[y][x]]!;
            tiles[x][y] = tile;
        }
    }
    return tiles;
}

describe('isReachableOnFoot', () => {
    it('finds a plain-ground path', () => {
        const tiles = grid([
            '.....',
            '.###.',
            '.....',
        ]);
        expect(isReachableOnFoot(tiles, { x: 0, y: 0 }, { x: 4, y: 2 })).toBe(true);
    });

    it('water fully splitting the floor blocks the stairs (the reported bug)', () => {
        const tiles = grid([
            '..~..',
            '..~..',
            '..~..',
        ]);
        expect(isReachableOnFoot(tiles, { x: 0, y: 1 }, { x: 4, y: 1 })).toBe(false);
    });

    it('walls and chasms block like water', () => {
        const walls = grid(['..#..']);
        const chasm = grid(['..v..']);
        expect(isReachableOnFoot(walls, { x: 0, y: 0 }, { x: 4, y: 0 })).toBe(false);
        expect(isReachableOnFoot(chasm, { x: 0, y: 0 }, { x: 4, y: 0 })).toBe(false);
    });

    it('spawn on the stairs tile is trivially reachable', () => {
        const tiles = grid(['...']);
        expect(isReachableOnFoot(tiles, { x: 1, y: 0 }, { x: 1, y: 0 })).toBe(true);
    });

    it('a spawn or stairs on non-ground terrain is unreachable', () => {
        const tiles = grid(['.~.']);
        expect(isReachableOnFoot(tiles, { x: 0, y: 0 }, { x: 1, y: 0 })).toBe(false);
    });

    it('cardinal-only: a diagonal-only gap does not count as a path', () => {
        const tiles = grid([
            '.#',
            '#.',
        ]);
        expect(isReachableOnFoot(tiles, { x: 0, y: 0 }, { x: 1, y: 1 })).toBe(false);
    });
});

describe('carveGroundPath', () => {
    it('repairs an impassable grid into a reachable one', () => {
        const tiles = grid([
            '..~..',
            '..~..',
            '..~..',
        ]);
        const from = { x: 0, y: 0 };
        const to = { x: 4, y: 2 };
        expect(isReachableOnFoot(tiles, from, to)).toBe(false);
        carveGroundPath(tiles, from, to);
        expect(isReachableOnFoot(tiles, from, to)).toBe(true);
    });
});

describe('generateReachableFloor', () => {
    const layoutFor = (dl: number) => ({ floorProperties: floorGenerationProps(dl) });

    it('every seeded floor across layouts ends with reachable stairs', () => {
        // Sweep of run-realistic seeds over small (dl 3), medium (dl 10),
        // and large (dl 20) layouts — the invariant the game relies on.
        for (const dl of [3, 10, 20]) {
            for (let run = 0; run < 25; run++) {
                const seed = floorSeedFrom(0xc0ffee ^ (dl << 8), run);
                const { result, carved } = DungeonGenerator.generateReachableFloor({
                    seed,
                    ...layoutFor(dl),
                });
                const step = result.generationSteps[result.generationSteps.length - 1];
                const info = step.dungeon_generation_info;
                expect(
                    isReachableOnFoot(
                        step.dungeon_data.list_tiles,
                        { x: info.player_spawn_x, y: info.player_spawn_y },
                        { x: info.stairs_spawn_x, y: info.stairs_spawn_y },
                    ),
                    `dl=${dl} seed=${seed} carved=${carved}`,
                ).toBe(true);
            }
        }
        // Generation is CPU-bound and got heavier when secondary terrain was
        // switched on (doc 30 §1.3) — the default 5s budget would make this a
        // wall-clock assertion on a busy box, which is exactly what this
        // repo's e2e rules forbid.
    }, 120_000);

    it('is deterministic: same seed → same attempts, layout, and stairs', () => {
        const config = { seed: floorSeedFrom(0xbadd, 7), ...layoutFor(10) };
        const a = DungeonGenerator.generateReachableFloor(config);
        const b = DungeonGenerator.generateReachableFloor(config);
        expect(a.attempts).toBe(b.attempts);
        expect(a.carved).toBe(b.carved);
        const infoOf = (r: typeof a) =>
            r.result.generationSteps[r.result.generationSteps.length - 1]
                .dungeon_generation_info;
        expect(infoOf(a).stairs_spawn_x).toBe(infoOf(b).stairs_spawn_x);
        expect(infoOf(a).stairs_spawn_y).toBe(infoOf(b).stairs_spawn_y);
        expect(infoOf(a).player_spawn_x).toBe(infoOf(b).player_spawn_x);
        const tilesOf = (r: typeof a) =>
            r.result.generationSteps[r.result.generationSteps.length - 1].dungeon_data.list_tiles
                .flat()
                .map(t => t.terrain_flags.terrain_type)
                .join('');
        expect(tilesOf(a)).toBe(tilesOf(b));
    }, 120_000);
});
