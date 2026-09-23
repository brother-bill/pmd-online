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
 * The rule: of the stations within reach (Chebyshev ≤ `reachCells` of the
 * chef's cell — the machine's own test), the one whose centre is nearest a
 * point three-quarters of a cell ahead of the chef, among those in FRONT of
 * the chef (a positive dot with the facing). A body is 8 px wide in a 16 px
 * cell, so "the cell straight ahead" alone would miss the counter a chef
 * standing a few pixels off-centre is plainly looking at; the probe point is
 * what forgives that, and the in-front test is what stops a chef facing
 * empty floor from grabbing the crate behind them.
 *
 * Nothing in front: the cell straight ahead, which the machine refuses
 * (a whiff) — a press is never silently dropped client-side.
 *
 * Integer maths on machine units, so the same chef state picks the same cell
 * on every screen (the outline a teammate sees over your chef, R6).
 */

const U = BALANCE.restaurant.cellUnits;
/** How far ahead of the chef's centre the probe sits: ¾ of a cell. */
const PROBE = (U * 3) / 4;

/** Wire direction → unit step (0 = stop, then up, up-right, … up-left). */
const STEP: readonly (readonly [number, number])[] = [
    [0, 0], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1],
];

/** The cell a chef's press aims at: a station index when one is in front, else the cell ahead. */
export function facingTarget(grid: KitchenGrid, chef: Pick<ChefState, 'x' | 'y' | 'face'>): number {
    const [dx, dy] = STEP[chef.face] ?? STEP[5];
    const here = chefCell(grid, chef);
    const probeX = chef.x + dx * PROBE;
    const probeY = chef.y + dy * PROBE;
    let best = -1;
    let bestD2 = Infinity;
    for (const station of grid.stations) {
        if (cellChebyshev(grid, here, station.c) > BALANCE.restaurant.reachCells) continue;
        const cx = (station.c % grid.w) * U + U / 2;
        const cy = Math.floor(station.c / grid.w) * U + U / 2;
        if ((cx - chef.x) * dx + (cy - chef.y) * dy <= 0) continue;
        const d2 = (cx - probeX) ** 2 + (cy - probeY) ** 2;
        // Scan order breaks ties, so every client picks the same one.
        if (d2 < bestD2) {
            bestD2 = d2;
            best = station.c;
        }
    }
    if (best >= 0) return best;
    const x = Math.min(grid.w - 1, Math.max(0, (here % grid.w) + dx));
    const y = Math.min(grid.h - 1, Math.max(0, Math.floor(here / grid.w) + dy));
    return y * grid.w + x;
}

/** Is `cell` a station at all (the outline and the label only draw over one)? */
export function isStationCell(grid: KitchenGrid, cell: number): boolean {
    return (grid.stationAt[cell] ?? -1) >= 0;
}
