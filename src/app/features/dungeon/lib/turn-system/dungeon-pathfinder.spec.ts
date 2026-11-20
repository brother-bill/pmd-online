import { describe, expect, it } from 'vitest';
import { DungeonPathfinder } from './dungeon-pathfinder';
import { movementCornersClear } from './movement-corners';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * `findPathBySteps`, the caller-rule A* the dungeon click walk plans with.
 * `findPath` itself is pinned by the enemy AI specs and the combat golden;
 * the last test here only checks the two agree where both can answer.
 */

function walls(rows: string[]): { canStep: (a: GridPosition, b: GridPosition) => boolean; isWall: (p: GridPosition) => boolean } {
    const height = rows.length;
    const width = rows[0].length;
    const isWall = (p: GridPosition): boolean =>
        p.x < 0 || p.y < 0 || p.x >= width || p.y >= height || rows[p.y][p.x] === '#';
    return {
        isWall,
        canStep: (a, b) => !isWall(b) && movementCornersClear(a, b, isWall),
    };
}

function cost(start: GridPosition, path: readonly GridPosition[]): number {
    let at = start;
    let total = 0;
    for (const p of path) {
        total += at.x !== p.x && at.y !== p.y ? Math.SQRT2 : 1;
        at = p;
    }
    return total;
}

describe('DungeonPathfinder.findPathBySteps', () => {
    it('is empty when start is the goal', () => {
        const { canStep } = walls(['...']);
        expect(DungeonPathfinder.findPathBySteps({ x: 1, y: 0 }, { x: 1, y: 0 }, canStep, 100)).toEqual([]);
    });

    it('returns the path excluding start and including goal, diagonals included', () => {
        const { canStep } = walls(['....', '....', '....']);
        expect(DungeonPathfinder.findPathBySteps({ x: 0, y: 0 }, { x: 2, y: 2 }, canStep, 100)).toEqual([
            { x: 1, y: 1 },
            { x: 2, y: 2 },
        ]);
    });

    it('asks the caller for every step, so the caller owns corner cutting', () => {
        const { canStep } = walls(['.#', '..']);
        expect(DungeonPathfinder.findPathBySteps({ x: 0, y: 0 }, { x: 1, y: 1 }, canStep, 100)).toEqual([
            { x: 0, y: 1 },
            { x: 1, y: 1 },
        ]);
        const anyStep = (): boolean => true;
        expect(DungeonPathfinder.findPathBySteps({ x: 0, y: 0 }, { x: 1, y: 1 }, anyStep, 100)).toEqual([
            { x: 1, y: 1 },
        ]);
    });

    it('passes the real from tile to canStep (a one-way rule is honoured)', () => {
        // Only eastward and southward moves allowed.
        const oneWay = (a: GridPosition, b: GridPosition): boolean =>
            b.x >= a.x && b.y >= a.y && b.x >= 0 && b.y >= 0 && b.x < 5 && b.y < 5;
        expect(DungeonPathfinder.findPathBySteps({ x: 3, y: 3 }, { x: 0, y: 0 }, oneWay, 1000)).toEqual([]);
        expect(DungeonPathfinder.findPathBySteps({ x: 0, y: 0 }, { x: 3, y: 1 }, oneWay, 1000)).toHaveLength(3);
    });

    it('finds the cheapest path round walls', () => {
        // Two pockets opening at the bottom, back to back: the way from one
        // to the other goes out, round the outside and in again.
        const rows = ['.......', '.#####.', '.#.#.#.', '.#.#.#.', '...#...'];
        const { canStep, isWall } = walls(rows);
        const start = { x: 2, y: 2 };
        const goal = { x: 4, y: 2 };
        const path = DungeonPathfinder.findPathBySteps(start, goal, canStep, 1000);
        expect(path.at(-1)).toEqual(goal);
        let at = start;
        for (const p of path) {
            expect(canStep(at, p)).toBe(true);
            at = p;
        }
        // Down, out under the left wall, up and over, down the right side and in.
        const reference = DungeonPathfinder.findPath(start, goal, p => !isWall(p), isWall);
        expect(reference.length).toBeGreaterThan(10);
        expect(cost(start, path)).toBeCloseTo(cost(start, reference));
    });

    it('is empty when no path exists', () => {
        const { canStep } = walls(['.#.', '.#.', '.#.']);
        expect(DungeonPathfinder.findPathBySteps({ x: 0, y: 0 }, { x: 2, y: 2 }, canStep, 1000)).toEqual([]);
    });

    it('gives up after expanding maxNodes tiles', () => {
        const rows = Array.from({ length: 30 }, () => '.'.repeat(30));
        const { canStep } = walls(rows);
        // A wall-free diagonal needs few expansions; a straight run of 29 needs 29.
        const start = { x: 0, y: 0 };
        const goal = { x: 29, y: 0 };
        expect(DungeonPathfinder.findPathBySteps(start, goal, canStep, 29)).toHaveLength(29);
        expect(DungeonPathfinder.findPathBySteps(start, goal, canStep, 28)).toEqual([]);
    });

    it('reaches far past findPath’s 200-node cap', () => {
        // A 56 x 32 floor of switchbacks: rows of wall with one gap, alternating ends.
        const rows: string[] = [];
        for (let y = 0; y < 32; y++) {
            if (y % 2 === 0) rows.push('.'.repeat(56));
            else rows.push(y % 4 === 1 ? '#'.repeat(55) + '.' : '.' + '#'.repeat(55));
        }
        const { canStep, isWall } = walls(rows);
        const start = { x: 0, y: 0 };
        const goal = { x: 0, y: 30 };
        const walkable = (p: GridPosition): boolean => !isWall(p);
        expect(DungeonPathfinder.findPath(start, goal, walkable, isWall)).toEqual([]);
        const path = DungeonPathfinder.findPathBySteps(start, goal, canStep, 56 * 32);
        expect(path.at(-1)).toEqual(goal);
        expect(path.length).toBeGreaterThan(400);
    });

    it('is deterministic: the same call gives the same path', () => {
        const rows = Array.from({ length: 12 }, (_, y) => (y === 6 ? '.....##.....' : '............'));
        const { canStep } = walls(rows);
        const a = DungeonPathfinder.findPathBySteps({ x: 0, y: 0 }, { x: 11, y: 11 }, canStep, 500);
        const b = DungeonPathfinder.findPathBySteps({ x: 0, y: 0 }, { x: 11, y: 11 }, canStep, 500);
        expect(a).toEqual(b);
        expect(a.length).toBeGreaterThan(0);
    });

    it('costs the same as findPath where both answer', () => {
        const rows = ['........', '..###...', '....#...', '.##.#.#.', '........'];
        const { canStep, isWall } = walls(rows);
        const walkable = (p: GridPosition): boolean => !isWall(p);
        const pairs: [GridPosition, GridPosition][] = [
            [{ x: 0, y: 0 }, { x: 7, y: 4 }],
            [{ x: 3, y: 2 }, { x: 5, y: 2 }],
            [{ x: 0, y: 4 }, { x: 7, y: 0 }],
        ];
        for (const [start, goal] of pairs) {
            const viaSteps = DungeonPathfinder.findPathBySteps(start, goal, canStep, 1000);
            const viaFindPath = DungeonPathfinder.findPath(start, goal, walkable, isWall);
            expect(viaSteps.length).toBeGreaterThan(0);
            expect(cost(start, viaSteps)).toBeCloseTo(cost(start, viaFindPath));
        }
    });
});
