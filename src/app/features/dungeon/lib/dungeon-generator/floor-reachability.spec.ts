import { describe, expect, it } from 'vitest';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { carveGroundPath, clearWayOut, groundRegion, isGroundTile, isReachableOnFoot } from './floor-reachability';
import type { GridPoint } from './floor-reachability';
import { DungeonGenerator, floorGenerationProps, floorHasHiddenStairs } from './dungeon-generator';
import { floorSeedFrom } from '../../../../shared/lib/util/rng';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../../../shared/config/dungeon-registry';
import { dmaTypeForTerrain } from '../dungeon-renderer/dungeon-tile-selector';
import { canEnterTile, GROUNDED_TRAVERSAL, traversalFor } from '../turn-system/terrain-traversal';
import type { SecondaryTerrainKind } from '../turn-system/terrain-traversal';
import { secondaryTerrainFor } from '../../config/secondary-terrain.config';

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

describe('isGroundTile is the engine\'s rule for a grounded walker', () => {
    const KINDS: readonly SecondaryTerrainKind[] = ['water', 'lava', 'chasm'];
    const TERRAINS = [
        TerrainType.TERRAIN_WALL,
        TerrainType.TERRAIN_NORMAL,
        TerrainType.TERRAIN_SECONDARY,
        TerrainType.TERRAIN_CHASM,
    ];

    // The report (2026-12-08) asked where the generator's check and the live
    // floor disagree. They read one table (`dmaTypeForTerrain`, what the
    // renderer records for every cell) and one rule (`canEnterTile`), so for
    // every terrain the generator makes and every kind a dungeon's secondary
    // tiles can be, the check says what a step says.
    it.each(TERRAINS.flatMap(terrain => KINDS.map(kind => ({ terrain, kind }))))(
        'terrain $terrain in a $kind dungeon',
        ({ terrain, kind }) => {
            const tile = new Tile();
            tile.terrain_flags.terrain_type = terrain;
            const engine = canEnterTile(dmaTypeForTerrain(terrain), GROUNDED_TRAVERSAL, kind);
            expect(isGroundTile([[tile]], 0, 0)).toBe(engine);
            // …and a real species that crosses nothing gets the same answer
            expect(canEnterTile(dmaTypeForTerrain(terrain), traversalFor(['Normal']), kind)).toBe(engine);
        },
    );

    it('is plain ground only: walls, secondary terrain and chasms are not', () => {
        expect(TERRAINS.filter(terrain => {
            const tile = new Tile();
            tile.terrain_flags.terrain_type = terrain;
            return isGroundTile([[tile]], 0, 0);
        })).toEqual([TerrainType.TERRAIN_NORMAL]);
        expect(isGroundTile([], 0, 0)).toBe(false);
    });
});

describe('groundRegion', () => {
    const ground = (tiles: Tile[][]) => (x: number, y: number) =>
        tiles[x]?.[y]?.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL;

    it('floods plain ground from the start, and stops at water, walls and chasms', () => {
        const tiles = grid([
            '..~..',
            '..#.v',
            '.....',
            '##v..',
        ]);
        const region = groundRegion(tiles.length, ground(tiles), [{ x: 0, y: 0 }]);
        expect(region.has(4, 0)).toBe(true); // round the water by the bottom row
        expect(region.has(2, 0)).toBe(false); // the water itself
        expect(region.has(4, 1)).toBe(false); // the chasm
        expect(region.has(3, 3)).toBe(true);
        expect(region.size).toBe(14);
    });

    it('leaves out a room walled off by water (the warp report)', () => {
        const tiles = grid([
            '...#~~~',
            '...#~.~',
            '...#~~~',
        ]);
        const region = groundRegion(tiles.length, ground(tiles), [{ x: 0, y: 1 }]);
        expect(region.has(5, 1)).toBe(false);
        expect(region.size).toBe(9);
    });

    it('takes several starts, skips one that is not ground, and is empty with none', () => {
        const tiles = grid(['..#..', '..#~.']);
        const both = groundRegion(tiles.length, ground(tiles), [
            { x: 0, y: 0 },
            { x: 4, y: 1 },
            { x: 3, y: 1 },
        ]);
        expect(both.size).toBe(7);
        expect(groundRegion(tiles.length, ground(tiles), [{ x: 3, y: 1 }]).size).toBe(0);
        expect(groundRegion(tiles.length, ground(tiles), []).has(0, 0)).toBe(false);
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

    it('the stairs stay reachable on foot, water on: 5 registry dungeons x 24 runs', () => {
        // The safety rail, and the ONE sweep of it (secondary-terrain.spec
        // used to run its own, 1000 floors deep). A grounded leader must be
        // able to walk from the spawn to the stairs on every floor the
        // registry can produce, with water in it: an unreachable layout
        // regenerates from the next deterministic seed derivation, and the
        // carve is the backstop.
        //
        // Five real dungeons spanning the terrain kinds and the three layout
        // tiers (the generator only sees the DL; the kind is the theme's).
        const dungeons = [
            'tiny-woods', // dl 3, small layout, water
            'mt-blaze', // dl 6, medium layout, LAVA
            'sky-tower', // dl 21, large layout, CHASM
            'water-maze', // dl 58, large layout, water
            'silent-chasm', // dl 100 (clamped), large layout, water
        ];
        // Runs 0-23 of each, built twice. As the scene builds them, PIGO's
        // own `StairsAlwaysReachable` rebuilds a refused layout before it
        // returns, so since generator 18 no real seed reaches the outer
        // retry (0 of 2,000 floors over these five dungeons, 2026-12-15).
        // Until then every floor was a "fixed" one (`fixed_room_id: 1`),
        // which skips that check, and this prefix regenerated in every
        // dungeon. Built that way again, the same runs still exercise
        // `generateReachableFloor`'s regeneration branch with real layouts;
        // the carve no real seed reaches is `carveGroundPath`'s own test above.
        let regenerated = 0;
        for (const id of dungeons) {
            const def = DUNGEON_REGISTRY.find(d => d.id === id)!;
            expect(def, id).toBeDefined();
            const dl = dungeonLevel(def.index);
            for (let run = 0; run < 24; run++) {
                const seed = floorSeedFrom(def.index * 0x9e37, run);
                for (const fixed_room_id of [0, 1]) {
                    const { result, attempts, carved } = DungeonGenerator.generateReachableFloor({
                        seed,
                        floorProperties: { ...layoutFor(dl).floorProperties, fixed_room_id },
                    });
                    if (attempts > 1 && fixed_room_id === 1) regenerated++;
                    const step = result.generationSteps[result.generationSteps.length - 1];
                    const info = step.dungeon_generation_info;
                    expect(
                        isReachableOnFoot(
                            step.dungeon_data.list_tiles,
                            { x: info.player_spawn_x, y: info.player_spawn_y },
                            { x: info.stairs_spawn_x, y: info.stairs_spawn_y },
                        ),
                        `${id} seed=${seed} fixed_room_id=${fixed_room_id} attempts=${attempts} carved=${carved}`,
                    ).toBe(true);
                }
            }
        }
        // A sample that only ever took the first layout would be sweeping the
        // happy path. If a generator retune gets here, pick runs that still
        // regenerate with the generator's own check off rather than dropping
        // this line.
        expect(regenerated, 'no sampled floor exercised the regeneration path').toBeGreaterThan(0);
        // 240 floors, ~1.2s on the development box. Generation is CPU-bound, and
        // the default 5s would be a wall-clock assertion on a loaded runner;
        // this ceiling is headroom, not a budget.
    }, 30_000);

    it('every registry dungeon, built with the scene\'s arguments: the ENGINE walks a grounded leader from spawn to stairs', () => {
        // The other half of the 2026-12-08 report. Every one of the 104
        // dungeons (water, lava and chasm), floors 1 and 2 of one run, built
        // as `DungeonScene.buildDungeon` builds them (DL, the dungeon's own
        // override row, the hidden-stairs roll), then walked the way the live
        // floor is: each cell's DmaType from the renderer's table and
        // `canEnterTile` for a Normal type in that dungeon's kind. The hidden
        // staircase, where a floor has one, is held to the same rule: a
        // detour a grounded team can see and never reach is the same report.
        let floors = 0;
        const stranded: string[] = [];
        for (const def of DUNGEON_REGISTRY) {
            const kind = secondaryTerrainFor(def.themeTags);
            const walker = traversalFor(['Normal']);
            for (let floor = 1; floor <= 2; floor++) {
                const seed = floorSeedFrom(def.index * 0x9e37, floor);
                const { result } = DungeonGenerator.generateReachableFloor({
                    seed,
                    hiddenStairs: floorHasHiddenStairs(seed),
                    dungeonLevel: dungeonLevel(def.index),
                    dungeon: def,
                });
                floors++;
                const step = result.generationSteps[result.generationSteps.length - 1];
                const tiles = step.dungeon_data.list_tiles;
                const info = step.dungeon_generation_info;
                const region = groundRegion(
                    tiles.length,
                    (x, y) => {
                        const tile = tiles[x]?.[y];
                        return !!tile && canEnterTile(dmaTypeForTerrain(tile.terrain_flags.terrain_type), walker, kind);
                    },
                    [{ x: info.player_spawn_x, y: info.player_spawn_y }],
                );
                if (!region.has(info.stairs_spawn_x, info.stairs_spawn_y)) {
                    stranded.push(`${def.id} floor ${floor} seed=${seed}: stairs`);
                }
                if (info.hidden_stairs_spawn_x >= 0 && !region.has(info.hidden_stairs_spawn_x, info.hidden_stairs_spawn_y)) {
                    stranded.push(`${def.id} floor ${floor} seed=${seed}: hidden stairs`);
                }
            }
        }
        expect(floors).toBe(DUNGEON_REGISTRY.length * 2);
        expect(stranded).toEqual([]);
        // ~210 floors, about a second here; headroom for a loaded runner.
    }, 60_000);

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
    });
});

/**
 * A room fixture for the trap pass: '.' room ground, '#' wall, 'W' room
 * ground with a trap that blocks the way (a Warp Trap), 't' room ground with
 * a trap that does not, 'S' the stairs, '@' the spawn. Returns the tiles and
 * where the stairs and spawn are.
 */
function roomFloor(rows: string[]): {
    tiles: Tile[][];
    spawn: GridPoint;
    stairs: GridPoint;
    warps: Set<string>;
} {
    const tiles: Tile[][] = [];
    let spawn: GridPoint = { x: -1, y: -1 };
    let stairs: GridPoint = { x: -1, y: -1 };
    const warps = new Set<string>();
    for (let x = 0; x < rows[0].length; x++) {
        tiles[x] = [];
        for (let y = 0; y < rows.length; y++) {
            const ch = rows[y][x];
            const tile = new Tile();
            if (ch === '#') {
                tile.terrain_flags.terrain_type = TerrainType.TERRAIN_WALL;
            } else {
                tile.terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
                tile.room_index = 0;
            }
            if (ch === 'W' || ch === 't') tile.spawn_or_visibility_flags.f_trap = true;
            if (ch === 'W') warps.add(`${x},${y}`);
            if (ch === 'S') {
                tile.spawn_or_visibility_flags.f_stairs = true;
                tile.terrain_flags.f_stairs = true;
                stairs = { x, y };
            }
            if (ch === '@') spawn = { x, y };
            tiles[x][y] = tile;
        }
    }
    return { tiles, spawn, stairs, warps };
}

const trapTiles = (tiles: Tile[][]): string[] =>
    tiles.flatMap((column, x) =>
        column.flatMap((tile, y) => (tile.spawn_or_visibility_flags.f_trap ? [`${x},${y}`] : [])),
    );

describe('clearWayOut (a trap on the only way to the stairs)', () => {
    // The player report of 2026-12-03: the stairs in a dead-end nook of a
    // room, one walkable tile into it, and a Warp Trap on that tile.
    const NOOK = [
        '#########',
        '#@......#',
        '#.......#',
        '#.......#',
        '#####W###',
        '#####S###',
        '#########',
    ];

    it('moves a Warp Trap off the single tile into the stairs, and the stairs open up', () => {
        const { tiles, spawn, stairs, warps } = roomFloor(NOOK);
        const blocks = (x: number, y: number) => warps.has(`${x},${y}`);
        const walled = (x: number, y: number) =>
            tiles[x][y].spawn_or_visibility_flags.f_trap;
        expect(isReachableOnFoot(tiles, spawn, stairs, walled)).toBe(false);

        const moved = clearWayOut(tiles, spawn, stairs, 0x5eed, blocks);

        expect(moved).toHaveLength(1);
        expect(moved[0].from).toEqual({ x: 5, y: 4 });
        expect(tiles[5][4].spawn_or_visibility_flags.f_trap).toBe(false);
        // Moved, not deleted: there is room for it, so the floor keeps its trap.
        const to = moved[0].to!;
        expect(to).not.toBeNull();
        expect(tiles[to.x][to.y].spawn_or_visibility_flags.f_trap).toBe(true);
        expect(tiles[to.x][to.y].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_NORMAL);
        expect(to).not.toEqual(spawn);
        expect(to).not.toEqual(stairs);
        expect(trapTiles(tiles)).toHaveLength(1);
        // Every trap counted as a wall now, whatever it turns out to be.
        expect(isReachableOnFoot(tiles, spawn, stairs, walled)).toBe(true);
    });

    it('the same seed moves it to the same tile every time; the floor comes out identical', () => {
        const run = (seed: number) => {
            const { tiles, spawn, stairs } = roomFloor(NOOK);
            const moved = clearWayOut(tiles, spawn, stairs, seed);
            return { moved, traps: trapTiles(tiles) };
        };
        expect(run(0x5eed)).toEqual(run(0x5eed));
        // And the seed is what picks: across a handful of seeds the trap
        // does not always land in one place.
        const landings = new Set([1, 2, 3, 4, 5, 6, 7, 8].map(seed => run(seed).traps.join(';')));
        expect(landings.size).toBeGreaterThan(1);
    });

    it('a trap that is not on a chokepoint is left where it is', () => {
        const { tiles, spawn, stairs, warps } = roomFloor([
            '#########',
            '#@......#',
            '#..W..W.#',
            '#.......#',
            '#####W###',
            '#####S###',
            '#########',
        ]);
        const moved = clearWayOut(tiles, spawn, stairs, 0x5eed, (x, y) => warps.has(`${x},${y}`));
        expect(moved.map(m => m.from)).toEqual([{ x: 5, y: 4 }]);
        expect(tiles[3][2].spawn_or_visibility_flags.f_trap).toBe(true);
        expect(tiles[6][2].spawn_or_visibility_flags.f_trap).toBe(true);
    });

    it('a floor whose traps can all be walked around is not touched at all', () => {
        const { tiles, spawn, stairs } = roomFloor([
            '#########',
            '#@......#',
            '#..t..t.#',
            '#.......#',
            '#....S..#',
            '#########',
        ]);
        const before = trapTiles(tiles);
        expect(clearWayOut(tiles, spawn, stairs, 0x5eed)).toEqual([]);
        expect(trapTiles(tiles)).toEqual(before);
    });

    it('a trap that does not carry the walker away may stay on the chokepoint', () => {
        const { tiles, spawn, stairs } = roomFloor(NOOK.map(row => row.replace('W', 't')));
        expect(clearWayOut(tiles, spawn, stairs, 0x5eed, () => false)).toEqual([]);
        expect(tiles[5][4].spawn_or_visibility_flags.f_trap).toBe(true);
    });

    it('two traps that cut the way only together: one moves, and that is enough', () => {
        const { tiles, spawn, stairs } = roomFloor([
            '#########',
            '#@......#',
            '#.......#',
            '####WW###',
            '####..###',
            '#####S###',
            '#########',
        ]);
        const moved = clearWayOut(tiles, spawn, stairs, 0x5eed);
        expect(moved).toHaveLength(1);
        const walled = (x: number, y: number) => tiles[x][y].spawn_or_visibility_flags.f_trap;
        expect(isReachableOnFoot(tiles, spawn, stairs, walled)).toBe(true);
    });

    it('a trap no other tile can take is removed rather than left on the way', () => {
        const { tiles, spawn, stairs } = roomFloor(['#@WS#']);
        expect(clearWayOut(tiles, spawn, stairs, 0x5eed)).toEqual([{ from: { x: 2, y: 0 }, to: null }]);
        expect(trapTiles(tiles)).toEqual([]);
    });

    it('a trap on the stairs tile itself counts', () => {
        const { tiles, spawn, stairs } = roomFloor(['#########', '#@......#', '#.....S.#', '#########']);
        tiles[stairs.x][stairs.y].spawn_or_visibility_flags.f_trap = true;
        const moved = clearWayOut(tiles, spawn, stairs, 0x5eed);
        expect(moved.map(m => m.from)).toEqual([stairs]);
        expect(tiles[stairs.x][stairs.y].spawn_or_visibility_flags.f_trap).toBe(false);
    });
});

describe('generateReachableFloor: the way-out pass on a real layout', () => {
    // Found by sweeping DL 1/8/20 x seeds 1-300 (2026-12-03): with every
    // trap counted, 8 of 900 floors had one on the only way to the stairs,
    // and this is the first. (With the scene's rule, only Warp, Gust and
    // Random counting, 1 of the 900 did: this same floor, whose trap is a
    // Random Trap under its salt.) If a generator change moves this floor,
    // find another seed the same way rather than dropping the test.
    //
    // Re-found 2026-12-04, when DL 1 stopped laying traps
    // (BALANCE.floorHazardsByDL): sweeping DL 3/12/15/20 x seeds 1-300,
    // 4 of 1,200 floors had one on the way, all at DL 12, and this is the
    // first.
    const config = { seed: 110, floorProperties: floorGenerationProps(12) };
    const finalTiles = (r: ReturnType<typeof DungeonGenerator.generateReachableFloor>) =>
        r.result.generationSteps[r.result.generationSteps.length - 1];

    it('moves the trap off the way, the stairs stay reachable with every trap walled, and it repeats', () => {
        const a = DungeonGenerator.generateReachableFloor(config);
        expect(a.movedTraps.length).toBeGreaterThan(0);
        const step = finalTiles(a);
        const tiles = step.dungeon_data.list_tiles;
        const info = step.dungeon_generation_info;
        for (const { from, to } of a.movedTraps) {
            expect(tiles[from.x][from.y].spawn_or_visibility_flags.f_trap).toBe(false);
            if (to) expect(tiles[to.x][to.y].spawn_or_visibility_flags.f_trap).toBe(true);
        }
        expect(
            isReachableOnFoot(
                tiles,
                { x: info.player_spawn_x, y: info.player_spawn_y },
                { x: info.stairs_spawn_x, y: info.stairs_spawn_y },
                (x, y) => tiles[x][y].spawn_or_visibility_flags.f_trap,
            ),
        ).toBe(true);

        const b = DungeonGenerator.generateReachableFloor(config);
        expect(b.movedTraps).toEqual(a.movedTraps);
        expect(trapTiles(finalTiles(b).dungeon_data.list_tiles)).toEqual(trapTiles(tiles));
    });

    it('a rule that says the trap is harmless leaves the floor as generated', () => {
        const kept = DungeonGenerator.generateReachableFloor({ ...config, trapBlocksWay: () => false });
        expect(kept.movedTraps).toEqual([]);
        const moved = DungeonGenerator.generateReachableFloor(config);
        const keptTiles = finalTiles(kept).dungeon_data.list_tiles;
        for (const { from } of moved.movedTraps) {
            expect(keptTiles[from.x][from.y].spawn_or_visibility_flags.f_trap).toBe(true);
        }
    });
});
