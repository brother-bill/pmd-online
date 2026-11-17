import { BALANCE } from '../../../../shared/config/balance.config';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import { DungeonPathfinder } from '../turn-system/dungeon-pathfinder';
import type { GridPosition } from '../../../../shared/types/grid';
import { isVisible, type VisibleArea } from './visible-tiles';

/**
 * WHICH ENEMIES Z-TARGETING MAY SNAP TO (doc 30 §1.3 darkness, and the
 * 2026-07-21 sight union before it).
 *
 * Lifted out of `DungeonScene` unchanged so it can be asserted on: the
 * three-test union is subtle enough that its corner cases (a doorway tile, a
 * diagonal that clips a wall) were found by playing rather than by reading,
 * and darkness now adds a fourth test in front of them.
 *
 * The union, in order:
 *
 *  1. **Darkness gates everything.** You cannot target what you cannot see.
 *     `area` is null on an undarkened or Luminous-Orb-lit floor, and then
 *     this test is not applied at all.
 *  2. Adjacent enemies ALWAYS count — Bresenham clips wall corners on
 *     diagonals, and a room-mouth tile is in no room.
 *  3. Room-mates count: same room index, and the viewer is in a room.
 *  4. Line-of-sight enemies within `zTargetSight` count — the room-mouth /
 *     corridor tile the viewer stands on has room index 0xff, so the room
 *     test alone goes blind exactly on "corner" tiles.
 */

export interface TargetSightDeps {
    /** Can a ray pass through this tile? (floor/secondary yes, wall no) */
    isWalkable(pos: GridPosition): boolean;
    /** Room id at a tile; 0xff for a hall. */
    roomIndexAt(pos: GridPosition): number;
    /** The darkness mask, or null on a floor with no darkness in force. */
    area?: VisibleArea | null;
}

export function canTarget(
    viewer: GridPosition,
    target: GridPosition,
    deps: TargetSightDeps,
): boolean {
    if (deps.area && !isVisible(deps.area, target.x, target.y)) return false;

    const cheb = chebyshev(target, viewer);
    if (cheb <= 1) return true;

    const viewerRoom = deps.roomIndexAt(viewer);
    if (viewerRoom !== 0xff && deps.roomIndexAt(target) === viewerRoom) return true;

    return (
        cheb <= BALANCE.zTargetSight &&
        DungeonPathfinder.hasLineOfSight(viewer, target, pos => deps.isWalkable(pos))
    );
}
