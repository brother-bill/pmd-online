import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import type { DungeonEntity } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * The order the party's followers take their step in: FRONT TO BACK.
 *
 * Allies decide one at a time, and each one sees the grid as the previous
 * one left it. In insertion order that is a coin flip: a rear ally processed
 * before the ally in front of it sees the front ally's tile as occupied and
 * waits (`pursueTarget` returns `wait` on a blocked step, and `canMoveTo`
 * treats any occupant as solid), so a one-tile gap opens behind the leader
 * and closes next round with a catch-up. Repeated every round on a long
 * corridor, that read as allies "stepping into each other's tiles and
 * teleporting" (owner report 2026-09-22). Nearest-to-the-leader first, and
 * the front ally has already vacated its tile by the time the rear one asks.
 *
 * Stable on ties (`Array.prototype.sort` is stable): two allies at the same
 * distance keep the order the grid hands them, so nothing about the party
 * that was deterministic before stops being so.
 */
export function alliesFrontToBack<T extends DungeonEntity>(
    allies: readonly T[],
    leader: GridPosition,
): T[] {
    return [...allies].sort(
        (a, b) => chebyshev(a.position, leader) - chebyshev(b.position, leader),
    );
}
