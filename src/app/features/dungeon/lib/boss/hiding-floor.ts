import { BALANCE } from '../../../../shared/config/balance.config';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import type { GridPosition } from '../../../../shared/types/grid';
import type { HidingFloorRow } from '../../config/hiding-floor.config';

/**
 * A Hiding floor's rules (doc 71 §15 item 7, `hiding-floor.config.ts`),
 * pure: no scene, no RNG, no peers. Every client reads the same row, and
 * the floor host's `step` (how many peeks the team has reached) says the
 * rest, so a guest holding the host's step shows the same peek.
 *
 * `step` 0 is the arrival: the first peek shows. Each peek reached is one
 * more, and once `step` is the row's length every peek has been reached
 * and the boss jumps out at the last one.
 */

/** Does the Hiding floor play? Its arena has a row, the scene is the row's own beat, and every party member speaks the phase. */
export function hidingFloorPlays(opts: {
    row: HidingFloorRow | null;
    /** The beat whose scene this floor plays (`BossFloor.sceneStoryBeat`), or null. */
    sceneBeat: string | null;
    /** The Keeper row's own beat (`bossStoryBeatOf`): the first visit's scene. */
    rowBeat: string | null;
    /** Solo, or every member's build speaks the `hiding` phase (presence `hsv`). */
    partySpeaks: boolean;
}): boolean {
    return !!opts.row && opts.row.peeks.length > 0 && !!opts.rowBeat && opts.sceneBeat === opts.rowBeat && opts.partySpeaks;
}

/** `step` held to the row: 0 (the first peek) to the row's length (every peek reached). */
export function clampHidingStep(row: HidingFloorRow, step: number): number {
    if (!Number.isFinite(step)) return 0;
    return Math.min(row.peeks.length, Math.max(0, Math.floor(step)));
}

/** The peek the team follows after `step` peeks reached, or null once every one is. */
export function currentPeek(row: HidingFloorRow, step: number): GridPosition | null {
    return row.peeks[clampHidingStep(row, step)] ?? null;
}

/** Every peek reached: the boss jumps out at the last one. */
export function hidingFloorOver(row: HidingFloorRow, step: number): boolean {
    return clampHidingStep(row, step) >= row.peeks.length;
}

/** Has a walker standing at `at` reached `peek` (within `BALANCE.hidingFloor.peekReachTiles`, Chebyshev)? */
export function reachesPeek(at: GridPosition, peek: GridPosition, reach: number = BALANCE.hidingFloor.peekReachTiles): boolean {
    return chebyshev(at, peek) <= reach;
}

/**
 * The step after the board: one more when any walker has reached the
 * CURRENT peek, else `step` as it was. One peek at a time: a walker
 * already standing at a later peek does not skip the one before it, so
 * every peek's line is said, in order.
 */
export function hidingStepAfter(row: HidingFloorRow, step: number, walkers: readonly GridPosition[]): number {
    const at = clampHidingStep(row, step);
    const peek = currentPeek(row, at);
    if (!peek) return at;
    return walkers.some(walker => reachesPeek(walker, peek)) ? at + 1 : at;
}
