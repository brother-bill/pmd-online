import { BALANCE } from '../../../../shared/config/balance.config';
import { cellChebyshev } from '../../../../shared/lib/kitchen/kitchen-grid';
import type { KitchenGrid } from '../../../../shared/lib/kitchen/kitchen-grid';
import { chefCell } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { ChefState } from '../../../../shared/lib/kitchen/kitchen-machine';

/**
 * Which cell a press aims at — the `c` of an `ia` or a `wk` (doc 45 §3.3).
 *
 * The wire carries the cell the player FACED, never a direction, so the
 * host applies the press to what was aimed at even when it is a tick ahead
 * of its view of the chef. What "faced" means is decided here, once, for the
 * press, the work hold and the outline the stations layer draws — so the
 * outline is always exactly what E will hit.
 *
 * The rule (#4264 items 4 and 5): of the stations within reach (Chebyshev ≤
 * `reachCells` of the chef's cell — the machine's own test) that are not
 * BEHIND the chef, the one whose centre is nearest the chef's BODY. Facing
 * only breaks a tie (the station further along the facing wins).
 *
 * - "Behind" is judged by CELL, not by position: a station whose cell step
 *   from the chef's cell has a negative dot with the facing. So a station
 *   level with the chef counts, and a chef nudged a few units left of the
 *   counter they stand under, still facing left, keeps that counter — the
 *   old ¾-cell probe threw it out and took the side tile. A body is 8 px
 *   wide in a 16 px cell, so nearest-the-body still forgives a chef standing
 *   off-centre in front of a gap: the counter most of them is over wins.
 * - A chef facing a DIAGONAL whose diagonal cell is a station gets that
 *   station, even though the two cardinal neighbours are nearer the body:
 *   that is the only way to reach a corner station such as the Diner's sink.
 *   `diagonalReleaseGraceMs` (the move filter) is what lets a player keep
 *   that facing while letting go of a diagonal.
 *
 * Nothing in reach: the cell straight ahead, which the machine refuses
 * (a whiff) — a press is never silently dropped client-side.
 *
 * Integer maths on machine units, so the same chef state picks the same cell
 * on every screen (the outline a teammate sees over your chef, R6).
 */

const U = BALANCE.restaurant.cellUnits;

/** Wire direction → unit step (0 = stop, then up, up-right, … up-left). */
const STEP: readonly (readonly [number, number])[] = [
    [0, 0], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1],
];

/** The cell a chef's press aims at: a station index when one is in reach and not behind, else the cell ahead. */
export function facingTarget(grid: KitchenGrid, chef: Pick<ChefState, 'x' | 'y' | 'face'>): number {
    const [dx, dy] = STEP[chef.face] ?? STEP[5];
    const here = chefCell(grid, chef);
    const hx = here % grid.w;
    const hy = Math.floor(here / grid.w);
    const ax = hx + dx;
    const ay = hy + dy;
    const ahead = ax >= 0 && ax < grid.w && ay >= 0 && ay < grid.h ? ay * grid.w + ax : -1;
    // A diagonal facing reaches the corner it faces (the Diner's sink).
    if (dx !== 0 && dy !== 0 && ahead >= 0 && isStationCell(grid, ahead)) return ahead;
    let best = -1;
    let bestD2 = Infinity;
    let bestAlong = -Infinity;
    for (const station of grid.stations) {
        if (cellChebyshev(grid, here, station.c) > BALANCE.restaurant.reachCells) continue;
        const sx = station.c % grid.w;
        const sy = Math.floor(station.c / grid.w);
        if ((sx - hx) * dx + (sy - hy) * dy < 0) continue;
        const cx = sx * U + U / 2;
        const cy = sy * U + U / 2;
        const d2 = (cx - chef.x) ** 2 + (cy - chef.y) ** 2;
        const along = (cx - chef.x) * dx + (cy - chef.y) * dy;
        // Facing breaks a tie, then scan order, so every client picks the same one.
        if (d2 < bestD2 || (d2 === bestD2 && along > bestAlong)) {
            bestD2 = d2;
            bestAlong = along;
            best = station.c;
        }
    }
    if (best >= 0) return best;
    const x = Math.min(grid.w - 1, Math.max(0, ax));
    const y = Math.min(grid.h - 1, Math.max(0, ay));
    return y * grid.w + x;
}

/** Is `cell` a station at all (the outline and the label only draw over one)? */
export function isStationCell(grid: KitchenGrid, cell: number): boolean {
    return (grid.stationAt[cell] ?? -1) >= 0;
}
