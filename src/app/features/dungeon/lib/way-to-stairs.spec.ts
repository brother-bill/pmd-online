import { describe, expect, it } from 'vitest';
import { floorGenerationProps, floorHasHiddenStairs, DungeonGenerator } from './dungeon-generator/dungeon-generator';
import { dmaTypeForTerrain } from './dungeon-renderer/dungeon-tile-selector';
import { canBreakWall, isImpassableWall } from './wall-break/wall-break';
import { wayFloor } from './turn-system/team-way';
import { GROUNDED_TRAVERSAL, traversalFor, type SecondaryTerrainKind, type TerrainTraversal } from './turn-system/terrain-traversal';
import { hasWay, nearestWayAshore, NO_DIGGING, reachedFrom, type Digging } from './way-to-stairs';
import { chebyshev } from '../../../shared/lib/grid/grid-util';
import { floorSeedFrom } from '../../../shared/lib/util/rng';
import type { GridPosition } from '../../../shared/types/grid';

/** `#` rock, `X` rock nothing opens, `~` water, `S` the stairs, the rest ground. */
function drawn(rows: readonly string[], traversal: TerrainTraversal = GROUNDED_TRAVERSAL) {
    return wayFloor({
        secondary: 'water',
        tileAt: (x, y) => {
            const ch = rows[y]?.[x];
            if (ch === undefined) return undefined;
            return { type: '#X'.includes(ch) ? 0 : ch === '~' ? 1 : 2, breakable: ch === '#', impassable: ch === 'X' };
        },
    }, traversal);
}
const STAIRS = [{ x: 1, y: 1 }];

describe('hasWay', () => {
    it('steps diagonally past water, as the game does, and never past rock', () => {
        expect(hasWay(drawn(['XXXX', 'XS~X', 'X~.X', 'XXXX']), { x: 2, y: 2 }, STAIRS)).toBe(true);
        expect(hasWay(drawn(['XXXX', 'XSXX', 'X~.X', 'XXXX']), { x: 2, y: 2 }, STAIRS)).toBe(false);
    });

    it('a moat holds a walker and nobody who swims', () => {
        const rows = ['XXXXXX', 'XS~~.X', 'XXXXXX'];
        expect(hasWay(drawn(rows), { x: 4, y: 1 }, STAIRS)).toBe(false);
        expect(hasWay(drawn(rows, traversalFor(['Water'])), { x: 4, y: 1 }, STAIRS)).toBe(true);
    });

    it('somebody in the shallows it cannot enter walks out', () => {
        expect(hasWay(drawn(['XXXXX', 'XS.~X', 'XXXXX']), { x: 3, y: 1 }, STAIRS)).toBe(true);
    });

    const dig = (over: Partial<Digging>): Digging => ({ ...NO_DIGGING, ...over });

    it.each([
        ['one cast opens one wall', 'XS#.X', dig({ casts: 1 }), true],
        ['two walls take two casts', 'XS##.X', dig({ casts: 1 }), false],
        ['and two are enough', 'XS##.X', dig({ casts: 2 }), true],
        ['one wand opens a whole line', 'XS####.X', dig({ tunnels: 1 }), true],
        ['and stops at open ground', 'XS##.##.X', dig({ tunnels: 1 }), false],
        ['so that is two wands', 'XS##.##.X', dig({ tunnels: 2 }), true],
        ['or a wand and the casts for the rest', 'XS##.##.X', dig({ tunnels: 1, casts: 2 }), true],
        ['a wide blast opens two at once', 'XS##.X', dig({ casts: 1, blastRadius: 2 }), true],
        ['a blast does not reach over rock it cannot open', 'XSX#.X', dig({ casts: 9, blastRadius: 2 }), false],
        ['nothing opens protected rock', 'XSX.X', dig({ casts: 99, tunnels: 9, blastRadius: 2 }), false],
    ])('%s', (_, row, digging, way) => {
        const rows = ['X'.repeat(row.length), row, 'X'.repeat(row.length)];
        expect(hasWay(drawn(rows), { x: row.length - 2, y: 1 }, STAIRS, digging)).toBe(way);
    });
});

// ─── real floors ───

interface Built {
    at: string;
    spawn: GridPosition;
    stairs: GridPosition;
    ground: GridPosition[];
    as(traversal: TerrainTraversal, kind?: SecondaryTerrainKind): ReturnType<typeof wayFloor>;
}

function build(seed: number, dl: number): Built {
    const { result } = DungeonGenerator.generateReachableFloor({
        storeAllSteps: false, seed, hiddenStairs: floorHasHiddenStairs(seed), floorProperties: floorGenerationProps(dl),
    });
    const step = result.generationSteps[result.generationSteps.length - 1];
    const tiles = step.dungeon_data.list_tiles;
    const info = step.dungeon_generation_info;
    const live = tiles.map((column, x) => column.map((tile, y) => ({
        type: dmaTypeForTerrain(tile.terrain_flags.terrain_type),
        breakable: canBreakWall(tiles, { x, y }),
        impassable: isImpassableWall(tiles, { x, y }),
    })));
    return {
        at: `DL ${dl} seed ${seed}`,
        spawn: { x: info.player_spawn_x, y: info.player_spawn_y },
        stairs: { x: info.stairs_spawn_x, y: info.stairs_spawn_y },
        ground: live.flatMap((column, x) => column.flatMap((tile, y) => (tile.type === 2 ? [{ x, y }] : []))),
        as: (traversal, secondary = 'water') => wayFloor({ secondary, tileAt: (x, y) => live[x]?.[y] }, traversal),
    };
}

/** 210 floors, the layouts of seven dungeon levels. */
const FLOORS = [3, 6, 12, 21, 40, 58, 80].flatMap(dl =>
    Array.from({ length: 30 }, (_, run) => ({ dl, seed: floorSeedFrom(dl * 1000 + run, 2) })));

describe('ordinary floors', () => {
    it('nobody is ever cut off where their own feet took them, whoever they are; the islands are the only traps', () => {
        const kinds = [GROUNDED_TRAVERSAL, traversalFor(['Water']), traversalFor(['Flying']), traversalFor(['Ghost'])];
        const stranded: string[] = [];
        const wrongLanding: string[] = [];
        let islands = 0;
        for (const { dl, seed } of FLOORS) {
            const floor = build(seed, dl);
            for (const [who, traversal] of kinds.entries()) {
                const walk = floor.as(traversal);
                // A step is the same both ways, so the spawn having a way means
                // every tile walked to from it has one.
                if (!hasWay(walk, floor.spawn, [floor.stairs])) stranded.push(`${floor.at} walker ${who}`);
            }
            const walk = floor.as(GROUNDED_TRAVERSAL);
            const fromSpawn = reachedFrom(walk, [floor.spawn]);
            const fromStairs = reachedFrom(walk, [floor.stairs]);
            const offMap = floor.ground.filter(at => !fromStairs(at.x, at.y));
            if (offMap.some(at => fromSpawn(at.x, at.y))) stranded.push(`${floor.at}: ground the walker reached`);
            if (offMap.length === 0) continue;
            islands++;
            const from = offMap[0];
            const good = (at: GridPosition) => fromStairs(at.x, at.y) && (at.x !== floor.stairs.x || at.y !== floor.stairs.y);
            const at = nearestWayAshore(walk, from, [floor.stairs], (x, y) => good({ x, y }), 56);
            const nearest = Math.min(...floor.ground.filter(good).map(tile => chebyshev(from, tile)));
            if (!at || !good(at) || chebyshev(from, at) !== nearest) wrongLanding.push(floor.at);
        }
        expect(stranded).toEqual([]);
        expect(wrongLanding).toEqual([]);
        // The sweep met the floors this is for, so the zeros above mean something.
        expect(islands).toBeGreaterThan(5);
    });
});
