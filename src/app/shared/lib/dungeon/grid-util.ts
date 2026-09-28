import type { Direction8 } from './dungeon-player/pmd-animation-driver';
import type { GridPosition } from './turn-system/entity-types';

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
