import type { Direction8 } from '../../types/grid';
import type { GridPosition } from '../../types/grid';

/**
 * The one grid geometry module. Seven copies of the direction table and a
 * spread of inline distance math used to live in the turn handlers, AI,
 * pathfinder and player controller — import from here instead.
 */

/** Canonical 8-direction → tile delta table. */
export const DIRECTION_OFFSETS: Record<Direction8, GridPosition> = {
    up: { x: 0, y: -1 },
    'up-right': { x: 1, y: -1 },
    right: { x: 1, y: 0 },
    'down-right': { x: 1, y: 1 },
    down: { x: 0, y: 1 },
    'down-left': { x: -1, y: 1 },
    left: { x: -1, y: 0 },
    'up-left': { x: -1, y: -1 },
};

/** Clockwise rotation order starting at 'up' (front-wide/area sweeps). */
export const DIR_ORDER: readonly Direction8[] = [
    'up',
    'up-right',
    'right',
    'down-right',
    'down',
    'down-left',
    'left',
    'up-left',
];

/**
 * PMD SpriteCollab row order — the `NNN` in `Idle-Anim_NNN_FFF.png`, and the
 * index a PMDO map's `dir` property and an offsets row's `direction` use.
 * Starts at down and runs counter-clockwise, so it is NOT DIR_ORDER: that one
 * is the sweep order for area moves, this one is what the art is cut in.
 */
export const PMD_DIRECTIONS = [
    'down',
    'down-right',
    'right',
    'up-right',
    'up',
    'up-left',
    'left',
    'down-left',
] as const satisfies readonly Direction8[];

/**
 * A facing's SpriteCollab row (see PMD_DIRECTIONS). Takes a plain string
 * because a manifest's `available_directions` is untyped; -1 for anything
 * that is not a facing.
 */
export function pmdDirIndex(dir: string): number {
    return (PMD_DIRECTIONS as readonly string[]).indexOf(dir);
}

/** All 8 neighbor deltas, in DIR_ORDER. */
export const ALL_OFFSETS: readonly GridPosition[] = DIR_ORDER.map(d => DIRECTION_OFFSETS[d]);

/*
 * The same 8 deltas in two other orders. A loop that draws RNG, emits, or
 * stops early per neighbour is keyed to its walk order, so these are NOT
 * interchangeable with ALL_OFFSETS — pick the one the call site always used.
 */

/**
 * Reading order: top row left→right, then the middle, then the bottom row.
 * Synchronize / Aftermath walk it, so it decides whose log line comes first.
 */
export const ROW_MAJOR_OFFSETS: readonly GridPosition[] = (
    ['up-left', 'up', 'up-right', 'left', 'right', 'down-left', 'down', 'down-right'] as const
).map(d => DIRECTION_OFFSETS[d]);

/**
 * The four cardinals clockwise from 'up', then the four diagonals clockwise
 * from 'up-right'. The party-spawn BFS walks it, so it decides which peer
 * gets which tile on every client.
 */
export const CARDINAL_FIRST_OFFSETS: readonly GridPosition[] = (
    ['up', 'right', 'down', 'left', 'up-right', 'down-right', 'down-left', 'up-left'] as const
).map(d => DIRECTION_OFFSETS[d]);

/**
 * Down, right, left, up, then the diagonals below before the ones above.
 * A local ally takes the first open tile around the leader in this order
 * (`DungeonScene.findAdjacentFreeTile`), and the tutorial planner keeps its
 * authored loot and encounters off those tiles.
 */
export const ALLY_SPAWN_OFFSETS: readonly GridPosition[] = (
    ['down', 'right', 'left', 'up', 'down-right', 'down-left', 'up-right', 'up-left'] as const
).map(d => DIRECTION_OFFSETS[d]);

export function dirToDelta(dir: Direction8): GridPosition {
    return DIRECTION_OFFSETS[dir];
}

/**
 * Snap an arbitrary tile delta to the nearest of the 8 directions by
 * sign (the PMD "which way is that" rule; (0,0) falls back to 'right'
 * matching the historical inline implementations).
 */
export function deltaToDir(dx: number, dy: number): Direction8 {
    const sx = Math.sign(dx);
    const sy = Math.sign(dy);
    if (sy < 0) return sx < 0 ? 'up-left' : sx > 0 ? 'up-right' : 'up';
    if (sy > 0) return sx < 0 ? 'down-left' : sx > 0 ? 'down-right' : 'down';
    return sx < 0 ? 'left' : 'right';
}

/**
 * Screen-space octants clockwise from 'right' (y grows down), indexed by
 * `round(angle / 45°)` — the order `atan2` sweeps, so NOT DIR_ORDER.
 */
const OCTANT_DIRS = [
    'right',
    'down-right',
    'down',
    'down-left',
    'left',
    'up-left',
    'up',
    'up-right',
] as const satisfies readonly Direction8[];

/**
 * Snap an angle (radians, `Math.atan2(dy, dx)` in screen space) to the
 * nearest octant, so every direction gets an equal 45° arc. The old
 * sign-per-axis mapping (deltaToDir) gave the cardinals a ~0° arc on a pad —
 * an analog axis is never exactly 0, so any tilt read as a diagonal
 * (2026-07-21). A boundary rounds toward +∞: +22.5° is 'down-right',
 * -22.5° is 'right'; ±π are both 'left'.
 */
export function angleToDir8(radians: number): Direction8 {
    const octant = ((Math.round(radians / (Math.PI / 4)) % 8) + 8) % 8;
    return OCTANT_DIRS[octant];
}

/**
 * Turn a step (dx, dy) by `quarterTurns` quarter turns, CLOCKWISE on screen
 * (y grows down) for a positive count, counter-clockwise for a negative one:
 * one turn takes right (1, 0) to down (0, 1). What a Phaser camera turned
 * by `quarterTurns × 90°` does to a world step on its way to the screen, so
 * `-quarterTurns` takes a step the player pressed on screen back to the
 * world (Giratina's turned arena, `inverted-arena.ts`). Never a `-0`.
 */
export function rotateStepQuarterTurns(dx: number, dy: number, quarterTurns: number): { dx: number; dy: number } {
    let x = dx;
    let y = dy;
    for (let i = 0; i < ((quarterTurns % 4) + 4) % 4; i++) {
        const nx = -y;
        y = x;
        x = nx;
    }
    return { dx: x || 0, dy: y || 0 };
}

/** Chessboard distance — PMD range/adjacency metric (diagonals count 1). */
export function chebyshev(a: GridPosition, b: GridPosition): number {
    return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

/** Taxicab distance — used for "who is closer" sorts. */
export function manhattan(a: GridPosition, b: GridPosition): number {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/** True when the tiles touch (including diagonally). */
export function isAdjacent(a: GridPosition, b: GridPosition): boolean {
    return chebyshev(a, b) === 1;
}
