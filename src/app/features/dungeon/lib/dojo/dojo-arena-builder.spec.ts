import { buildDojoArena, dojoArenaSize } from './dojo-arena-builder';
import { TerrainType } from '../../../../shared/lib/floor-generator';
import type { Tile } from '../../../../shared/lib/floor-generator';
import { DOJO_RULESETS } from '../../../../shared/config/dojo/dojo.config';
import { isReachableOnFoot } from '../dungeon-generator/floor-reachability';

/**
 * Golden test for the fair arena. Three seeds, pinned end to end: the
 * rendered layout, the mirror symmetry that makes the mat fair, foot
 * reachability between every spawn slot, and the `attempts` the
 * reachability guard needed.
 *
 * `attempts` is pinned ON PURPOSE. It is a pure function of the hazard
 * densities in balance.config, so if a tuning change starts pushing the
 * guard into re-rolls, this spec says so before players find out that
 * every dojo arena in the game quietly changed.
 */

/** One character per tile, west to east then north to south. */
function render(tiles: Tile[][], width: number, height: number): string[] {
    const rows: string[] = [];
    for (let y = 0; y < height; y++) {
        let row = '';
        for (let x = 0; x < width; x++) {
            const tile = tiles[x][y];
            const terrain = tile.terrain_flags.terrain_type;
            if (terrain === TerrainType.TERRAIN_WALL) row += '#';
            else if (terrain === TerrainType.TERRAIN_SECONDARY) row += '~';
            else if (tile.spawn_or_visibility_flags.f_trap) row += '^';
            else row += '.';
        }
        rows.push(row);
    }
    return rows;
}

const SEEDS = [1, 20260909, -777];

/** Pinned master-ruleset arenas for a 5-body bout, one per seed. */
const GOLDEN: Record<string, string[]> = {
    '1': [
        '#####################',
        '#...#...^...^...#...#',
        '#.....^.......^.....#',
        '#......#.#.#.#......#',
        '#...~.^.......^.~...#',
        '#..#..~..#.#..~..#..#',
        '#...~.~#.#.#.#~.~...#',
        '#....~.........~....#',
        '#...................#',
        '#...~...........~...#',
        '#...^...........^...#',
        '#...................#',
        '#...................#',
        '#......~.#.#.~......#',
        '#####################',
    ],
    '20260909': [
        '#####################',
        '#...................#',
        '#..#.............#..#',
        '#..~.^..^...^..^.~..#',
        '#...^...^...^...^...#',
        '#....~..~#.#~..~....#',
        '#...................#',
        '#...~...........~...#',
        '#......~.....~......#',
        '#...................#',
        '#...~.#.......#.~...#',
        '#..#^....#.#....^#..#',
        '#......^.....^......#',
        '#.......#...#.......#',
        '#####################',
    ],
    '-777': [
        '#####################',
        '#.....~.......~.....#',
        '#...#~...~.~...~#...#',
        '#........#.#........#',
        '#......~.^.^.~......#',
        '#..^^..~.....~..^^..#',
        '#....#..^...^..#....#',
        '#..#.............#..#',
        '#...#....~.~....#...#',
        '#..#~...........~#..#',
        '#.......#...#.......#',
        '#..###.~.....~.###..#',
        '#.......^...^.......#',
        '#........~.~........#',
        '#####################',
    ],
};

describe('buildDojoArena', () => {
    it('sizes the mat by head-count', () => {
        expect(dojoArenaSize(2)).toEqual({ width: 13, height: 11 });
        expect(dojoArenaSize(4)).toEqual({ width: 17, height: 13 });
        expect(dojoArenaSize(8)).toEqual({ width: 21, height: 15 });
        // A five-body brawl (one entrant, the four Bidoof) takes the big mat
        expect(dojoArenaSize(5)).toEqual({ width: 21, height: 15 });
    });

    it.each(SEEDS)('is mirror-symmetric about the centre line (seed %i)', seed => {
        const arena = buildDojoArena(seed, 5, DOJO_RULESETS['master']);
        for (let x = 0; x < arena.width; x++) {
            const mirrorX = arena.width - 1 - x;
            for (let y = 0; y < arena.height; y++) {
                const left = arena.tiles[x][y];
                const right = arena.tiles[mirrorX][y];
                expect(right.terrain_flags.terrain_type).toBe(left.terrain_flags.terrain_type);
                expect(right.spawn_or_visibility_flags.f_trap).toBe(
                    left.spawn_or_visibility_flags.f_trap,
                );
            }
        }
        // Reflections are distinct instances — mutating one must not ghost
        expect(arena.tiles[3][3]).not.toBe(arena.tiles[arena.width - 4][3]);
    });

    it.each(SEEDS)('connects every spawn slot on foot (seed %i)', seed => {
        const arena = buildDojoArena(seed, 5, DOJO_RULESETS['master']);
        const slots = [...arena.westSpawns, ...arena.eastSpawns];
        expect(slots).toHaveLength(8); // 4 per side for a 5-body bout
        for (const slot of slots) {
            expect(arena.tiles[slot.x][slot.y].terrain_flags.terrain_type).toBe(
                TerrainType.TERRAIN_NORMAL,
            );
            expect(isReachableOnFoot(arena.tiles, arena.westSpawns[0], slot)).toBe(true);
        }
        // West and east slots face each other across the mat
        expect(arena.westSpawns.map(s => s.y)).toEqual(arena.eastSpawns.map(s => s.y));
        expect(arena.eastSpawns[0].x).toBe(arena.width - 2);
    });

    it.each(SEEDS)('needs no regeneration and no repair (seed %i)', seed => {
        const arena = buildDojoArena(seed, 5, DOJO_RULESETS['master']);
        expect(arena.attempts).toBe(1);
        expect(arena.carved).toBe(false);
    });

    it('holds no stairs, items or monster house', () => {
        const arena = buildDojoArena(20260909, 5, DOJO_RULESETS['master']);
        for (const column of arena.tiles) {
            for (const tile of column) {
                expect(tile.spawn_or_visibility_flags.f_stairs).toBe(false);
                expect(tile.spawn_or_visibility_flags.f_item).toBe(false);
                expect(tile.terrain_flags.f_in_monster_house).toBe(false);
            }
        }
    });

    it('walls the border impassably and leaves the interior pillars breakable', () => {
        const arena = buildDojoArena(1, 2, DOJO_RULESETS['master']);
        for (let x = 0; x < arena.width; x++) {
            expect(arena.tiles[x][0].terrain_flags.f_impassable_wall).toBe(true);
            expect(arena.tiles[x][arena.height - 1].terrain_flags.f_impassable_wall).toBe(true);
        }
        for (let x = 1; x <= arena.width - 2; x++) {
            for (let y = 1; y <= arena.height - 2; y++) {
                expect(arena.tiles[x][y].terrain_flags.f_impassable_wall).toBe(false);
            }
        }
    });

    it('honours the ruleset — a bare mat has no hazards at all', () => {
        const arena = buildDojoArena(20260909, 2, DOJO_RULESETS['bare']);
        const rows = render(arena.tiles, arena.width, arena.height);
        expect(rows.join('')).not.toContain('~');
        expect(rows.join('')).not.toContain('^');
        expect(rows).toEqual([
            '#############',
            '#...........#',
            '#...........#',
            '#...........#',
            '#...........#',
            '#...........#',
            '#...........#',
            '#...........#',
            '#...........#',
            '#...........#',
            '#############',
        ]);
    });

    it.each(Object.entries(GOLDEN))('pins the master-ruleset layout (seed %s)', (seed, rows) => {
        const arena = buildDojoArena(Number(seed), 5, DOJO_RULESETS['master']);
        expect(render(arena.tiles, arena.width, arena.height)).toEqual(rows);
    });
});
