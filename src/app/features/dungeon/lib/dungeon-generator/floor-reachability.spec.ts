import { describe, expect, it } from 'vitest';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { carveGroundPath, isReachableOnFoot } from './floor-reachability';
import { DungeonGenerator, floorGenerationProps } from './dungeon-generator';
import { floorSeedFrom } from '../../../../shared/lib/util/rng';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../../../shared/config/dungeon-registry';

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
        // Runs 0-23 of each: a prefix of the old 200-run sweep, whose full
        // measurement (2026-09-28) was 0 carves and 47 of 1000 floors needing
        // exactly one regeneration. This prefix holds a regenerated layout in
        // EVERY dungeon (tiny-woods runs 11/15/17/20/23, mt-blaze 15,
        // sky-tower 15, water-maze 6, silent-chasm 20), so both branches of
        // `generateReachableFloor` that real seeds reach are exercised in
        // every tier. The carve no real seed reaches is `carveGroundPath`'s
        // own test above.
        let regenerated = 0;
        for (const id of dungeons) {
            const def = DUNGEON_REGISTRY.find(d => d.id === id)!;
            expect(def, id).toBeDefined();
            const dl = dungeonLevel(def.index);
            for (let run = 0; run < 24; run++) {
                const seed = floorSeedFrom(def.index * 0x9e37, run);
                const { result, attempts, carved } = DungeonGenerator.generateReachableFloor({
                    seed,
                    ...layoutFor(dl),
                });
                if (attempts > 1) regenerated++;
                const step = result.generationSteps[result.generationSteps.length - 1];
                const info = step.dungeon_generation_info;
                expect(
                    isReachableOnFoot(
                        step.dungeon_data.list_tiles,
                        { x: info.player_spawn_x, y: info.player_spawn_y },
                        { x: info.stairs_spawn_x, y: info.stairs_spawn_y },
                    ),
                    `${id} seed=${seed} attempts=${attempts} carved=${carved}`,
                ).toBe(true);
            }
        }
        // A sample that only ever took the first layout would be sweeping the
        // happy path. If a generator retune gets here, pick runs that still
        // regenerate (the comment above names today's) rather than dropping
        // this line.
        expect(regenerated, 'no sampled floor exercised the regeneration path').toBeGreaterThan(0);
        // 120 floors, ~0.6s on the development box. Generation is CPU-bound, and
        // the default 5s would be a wall-clock assertion on a loaded runner;
        // this ceiling is headroom, not a budget.
    }, 30_000);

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
