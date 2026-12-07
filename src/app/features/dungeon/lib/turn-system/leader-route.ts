import { BALANCE } from '../../../../shared/config/balance.config';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Record a tile the leader just walked off on his route
 * (`TurnEngineContext.leaderRoute`, the partner leash's path back).
 *
 * The route stays contiguous: each tile is one step from the next. A tile
 * that is not one step from the last one recorded means he got there some
 * other way (a warp, a knockback, a leader switch), so the old route no
 * longer leads to him and it starts over from this tile. Only the newest
 * `cap` tiles are kept.
 */
export function extendLeaderRoute(
    route: GridPosition[],
    left: GridPosition,
    cap: number = BALANCE.allyLeaderRouteTiles,
): void {
    const last = route[route.length - 1];
    if (last && last.x === left.x && last.y === left.y) return;
    if (last && chebyshev(last, left) !== 1) route.length = 0;
    route.push({ x: left.x, y: left.y });
    if (route.length > cap) route.splice(0, route.length - cap);
}
