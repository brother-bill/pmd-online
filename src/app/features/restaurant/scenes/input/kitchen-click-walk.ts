import { BALANCE } from '../../../../shared/config/balance.config';
import { cellChebyshev, isChefWay } from '../../lib/kitchen/kitchen-grid';
import type { KitchenGrid } from '../../lib/kitchen/kitchen-grid';
import type { KitchenDir } from '../../lib/kitchen/kitchen-protocol';
import { moveDirFor } from '../kitchen-move-input';
import { isStationCell } from './kitchen-target';

/**
 * Click (or tap) to walk and use a station in the kitchen (owner 2026-11-26:
 * "it would be nice if movement controls are the same in the hub world and
 * in the cafe ... can't left click to move around"). The service's half;
 * between services the café is a district, and the square's own click walk
 * walks it (`DistrictScene.installClickWalk`).
 *
 * A click is turned into the SAME inputs a player's keys make, through the
 * same path (`RestaurantScene.readMove` → `mv`, the stations layer's input
 * driver → `ia` / `wk`): a walk is a held direction a frame, changed at each
 * corner; arriving is a stop with a facing; using the station is one press.
 * So every client and every replay sees ordinary moves and presses, nothing
 * new travels, and an older build in the room cannot tell.
 *
 * - **What a press is on** (`kitchenClickTarget`): a station's cell, a seat
 *   (its table: a customer sits there), or anything else, which is floor.
 * - **The path** (`planKitchenWalk`): the cheapest way over the chefs' walk
 *   (`isChefWay`, the machine's own test), eight ways but never across a
 *   corner, to the clicked floor cell or the nearest one to it a chef can
 *   reach; for a station, to the nearest cell it can be used from
 *   (Chebyshev ≤ `reachCells`, the machine's `inReach`), a cell straight in
 *   front of it before one on its corner. Already in reach: no walk at all.
 * - **The steering** (`KitchenClickWalk.steer`): cell centre to cell centre,
 *   each axis held until it is within half a tick's travel of the corner,
 *   the bot's own rule (`KitchenBot.steer`), so a chef lines up with a gap
 *   before walking into it. It steers off the PREDICTED own chef (the
 *   session's `ownChef`), which already counts the presses on the wire.
 *
 * Phaser-free: `kitchen-click-walk.spec.ts` walks a real machine with it.
 */

const U = BALANCE.restaurant.cellUnits;
const REACH = BALANCE.restaurant.reachCells;
/** Path costs: a straight step, and a diagonal one (≈ √2 of it, as the machine walks it). */
const STRAIGHT_COST = 10;
const DIAGONAL_COST = 14;
/** What standing on a station's corner rather than in front of it costs a plan: a little over two steps. */
const CORNER_COST = 25;

/** What a press in the kitchen means. */
export type KitchenClickTarget =
    | { kind: 'station'; cell: number }
    | { kind: 'floor'; cell: number };

/** The press at grid cell `cell`: its station, the table a seat belongs to, or floor. Null off the grid. */
export function kitchenClickTarget(grid: KitchenGrid, cell: number): KitchenClickTarget | null {
    if (!Number.isInteger(cell) || cell < 0 || cell >= grid.w * grid.h) return null;
    if (isStationCell(grid, cell)) return { kind: 'station', cell };
    // A customer sits on a seat: the press means their table, where a dish is served.
    const table = grid.stations.find(station => station.kind === 'table' && station.seats.includes(cell));
    if (table) return { kind: 'station', cell: table.c };
    return { kind: 'floor', cell };
}

/** The grid cell under a world point, in room px (16 px cells from the room's origin). */
export function kitchenCellAt(grid: Pick<KitchenGrid, 'w' | 'h'>, x: number, y: number, cellPx: number): number {
    const cx = Math.floor(x / cellPx);
    const cy = Math.floor(y / cellPx);
    if (cx < 0 || cy < 0 || cx >= grid.w || cy >= grid.h) return -1;
    return cy * grid.w + cx;
}

/** A walk the click asked for: the cells to cross (not the one stood on), and the facing to stop in. */
export interface KitchenWalkPlan {
    readonly cells: readonly number[];
    /** The cell the walk ends on (the start, for no walk). */
    readonly goal: number;
    /** A station's: the way to face it from `goal` (1–8). A floor walk: 0, keep the walk's facing. */
    readonly face: KitchenDir;
}

/** The facing from cell `from` toward cell `to` (1–8), or 0 for the same cell. */
export function faceToward(grid: Pick<KitchenGrid, 'w'>, from: number, to: number): KitchenDir {
    const dx = (to % grid.w) - (from % grid.w);
    const dy = Math.floor(to / grid.w) - Math.floor(from / grid.w);
    return dx === 0 && dy === 0 ? 0 : moveDirFor(Math.sign(dx), Math.sign(dy));
}

/**
 * The cheapest walk from cell `from` to where the click asked. Null when
 * nothing the chef can reach will do (a station walled off from the floor).
 */
export function planKitchenWalk(grid: KitchenGrid, from: number, target: KitchenClickTarget): KitchenWalkPlan | null {
    const { cost, prev } = flood(grid, from);
    const reached = (c: number) => cost[c] !== Infinity;
    let goal = -1;
    let best = Infinity;
    if (target.kind === 'station') {
        // Every cell it can be used from. A corner one faces the station on
        // the diagonal, which reads oddly beside a row of them: it wins only
        // where it saves more than two steps (or nothing else is reachable).
        for (let c = 0; c < cost.length; c++) {
            if (!reached(c) || c === target.cell || cellChebyshev(grid, c, target.cell) > REACH) continue;
            const corner = (c % grid.w) !== (target.cell % grid.w) && Math.floor(c / grid.w) !== Math.floor(target.cell / grid.w);
            const score = cost[c] + (corner ? CORNER_COST : 0);
            if (score < best) {
                best = score;
                goal = c;
            }
        }
        if (goal < 0) return null;
        // Stood in reach already: no walk, only the turn.
        if (reached(from) && cellChebyshev(grid, from, target.cell) <= REACH && from !== target.cell) goal = from;
    } else if (reached(target.cell)) {
        goal = target.cell;
    } else {
        // Not a cell a chef stands on (a counter, a wall): the nearest one that is.
        const tx = target.cell % grid.w;
        const ty = Math.floor(target.cell / grid.w);
        for (let c = 0; c < cost.length; c++) {
            if (!reached(c)) continue;
            const d2 = ((c % grid.w) - tx) ** 2 + (Math.floor(c / grid.w) - ty) ** 2;
            const score = d2 * 1e6 + cost[c];
            if (score < best) {
                best = score;
                goal = c;
            }
        }
        if (goal < 0) return null;
    }
    const cells: number[] = [];
    for (let c = goal; c !== from && c >= 0; c = prev[c]) cells.push(c);
    cells.reverse();
    return { cells, goal, face: target.kind === 'station' ? faceToward(grid, goal, target.cell) : 0 };
}

/**
 * Dijkstra over the chefs' walk from `from`, eight ways, never across a
 * corner (a diagonal step needs both cells beside it walkable, so a body
 * sweeping it meets nothing). The grid is a room: a scan for the cheapest
 * open cell is fast enough, and needs no heap.
 */
function flood(grid: KitchenGrid, from: number): { cost: number[]; prev: number[] } {
    const n = grid.w * grid.h;
    const cost = new Array<number>(n).fill(Infinity);
    const prev = new Array<number>(n).fill(-1);
    const done = new Array<boolean>(n).fill(false);
    const way = (x: number, y: number) => x >= 0 && y >= 0 && x < grid.w && y < grid.h && isChefWay(grid.kinds[y * grid.w + x]);
    if (from < 0 || from >= n) return { cost, prev };
    cost[from] = 0;
    for (;;) {
        let at = -1;
        for (let c = 0; c < n; c++) if (!done[c] && cost[c] !== Infinity && (at < 0 || cost[c] < cost[at])) at = c;
        if (at < 0) break;
        done[at] = true;
        const x = at % grid.w;
        const y = Math.floor(at / grid.w);
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                if (!way(x + dx, y + dy)) continue;
                if (dx !== 0 && dy !== 0 && (!way(x + dx, y) || !way(x, y + dy))) continue;
                const next = (y + dy) * grid.w + x + dx;
                const step = cost[at] + (dx !== 0 && dy !== 0 ? DIAGONAL_COST : STRAIGHT_COST);
                if (step < cost[next]) {
                    cost[next] = step;
                    prev[next] = at;
                }
            }
        }
    }
    return { cost, prev };
}

/** Machine units of a cell's centre. */
function centreOf(grid: Pick<KitchenGrid, 'w'>, c: number): { x: number; y: number } {
    return { x: (c % grid.w) * U + U / 2, y: Math.floor(c / grid.w) * U + U / 2 };
}

/** What one frame of a click walk asks for. */
export type KitchenClickStep =
    /** Walk this way this frame (never 0). */
    | { kind: 'walk'; dir: KitchenDir }
    /** Arrived: stop facing `face` (0 keeps the facing), then a station's use. */
    | { kind: 'arrived'; target: KitchenClickTarget; face: KitchenDir }
    /** Held short by something the plan did not know about: stop where the chef is. */
    | { kind: 'stuck'; target: KitchenClickTarget };

/** Did the way from `a` to `b` (a chef's straight run) come within `slack` of `p` on both axes at once? */
function passed(a: { x: number; y: number }, b: { x: number; y: number }, p: { x: number; y: number }, slack: number): boolean {
    let from = 0;
    let to = 1;
    for (const axis of ['x', 'y'] as const) {
        const run = b[axis] - a[axis];
        const low = p[axis] - slack - a[axis];
        const high = p[axis] + slack - a[axis];
        if (run === 0) {
            if (low > 0 || high < 0) return false;
            continue;
        }
        from = Math.max(from, Math.min(low / run, high / run));
        to = Math.min(to, Math.max(low / run, high / run));
    }
    return from <= to;
}

export class KitchenClickWalk {
    private points: { x: number; y: number }[] = [];
    private goalCell = -1;
    private aimed: KitchenClickTarget | null = null;
    private face: KitchenDir = 0;
    /** Where the machine last moved the chef to, and when (the stuck rule: no movement for `stuckMs`). */
    private moved: { x: number; y: number; at: number } | null = null;
    /** Where the last frame had the chef: a slow frame steps over a corner, and the way since then says so. */
    private last: { x: number; y: number } | null = null;

    get active(): boolean {
        return this.aimed !== null;
    }

    /** The cell the walk ends on, or -1 with no walk (the marker goes there). */
    get goal(): number {
        return this.aimed ? this.goalCell : -1;
    }

    /** What the walk is for, or null with none. */
    get target(): KitchenClickTarget | null {
        return this.aimed;
    }

    /**
     * Walk from where the chef stands (`at`, machine units) to `target`.
     * Replaces any walk under way. The plan, or null when nothing the chef
     * can reach will do (and no walk is under way after it).
     */
    start(grid: KitchenGrid, at: { x: number; y: number }, target: KitchenClickTarget): KitchenWalkPlan | null {
        this.cancel();
        const from = Math.floor(at.y / U) * grid.w + Math.floor(at.x / U);
        const plan = planKitchenWalk(grid, from, target);
        if (!plan) return null;
        // From the cell stood in, its own centre first when the walk turns
        // off-axis there, so the body is lined up before it leaves.
        this.points = [centreOf(grid, from), ...plan.cells.map(c => centreOf(grid, c))];
        if (plan.cells.length === 0) this.points = target.kind === 'floor' ? [centreOf(grid, from)] : [];
        this.goalCell = plan.goal;
        this.aimed = target;
        this.face = plan.face;
        return plan;
    }

    cancel(): void {
        this.points = [];
        this.goalCell = -1;
        this.aimed = null;
        this.face = 0;
        this.moved = null;
        this.last = null;
    }

    /**
     * One frame: the direction to hold toward the next corner, from where
     * the chef will be once its sent moves land (`at`, machine units).
     * `slackUnits` is half a tick's travel at the chef's pace: within it of a
     * corner on an axis counts as on it. A corner the chef went past since
     * the last frame counts too: at a slow device's frame rate one frame is
     * several ticks' travel, and a corner asked only "is the chef near it
     * now?" is stepped over, turned back for, and stepped over again.
     * Null with no walk.
     */
    steer(
        at: { x: number; y: number },
        slackUnits: number,
        nowMs: number,
        /**
         * Where the machine has the chef NOW (the applied state), when `at`
         * is a prediction ahead of it. Stuck is judged on this: a body the
         * machine is still moving is not held, whatever a prediction that
         * paused for a frame or two says (e2e, 2026-11-26: a walk along open
         * floor stopped "stuck" while the machine's chef walked on).
         */
        truth: { x: number; y: number } = at,
    ): KitchenClickStep | null {
        const target = this.aimed;
        if (!target) return null;
        const last = this.last ?? at;
        this.last = { x: at.x, y: at.y };
        while (this.points.length > 0 && passed(last, at, this.points[0], slackUnits)) this.points.shift();
        const next = this.points[0];
        if (!next) {
            const face = this.face;
            this.cancel();
            return { kind: 'arrived', target, face };
        }
        if (!this.moved || Math.hypot(truth.x - this.moved.x, truth.y - this.moved.y) > BALANCE.clickWalk.stuckProgressPx) {
            this.moved = { x: truth.x, y: truth.y, at: nowMs };
        } else if (nowMs - this.moved.at >= BALANCE.clickWalk.stuckMs) {
            this.cancel();
            return { kind: 'stuck', target };
        }
        const sx = Math.abs(next.x - at.x) > slackUnits ? Math.sign(next.x - at.x) : 0;
        const sy = Math.abs(next.y - at.y) > slackUnits ? Math.sign(next.y - at.y) : 0;
        return { kind: 'walk', dir: moveDirFor(sx, sy) };
    }
}

/**
 * What a click turns into at the stations layer's input driver, which drains
 * it once a frame beside the keys and the pad (`KitchenInputDriver.poll`).
 * The scene writes it; it is how a click PRESSES, so a press made by a click
 * is gated, aimed and sent exactly as E or Space would be.
 *
 * - `interact(cell)`: one Interact at that station (E's `ia`).
 * - `work(cell, held)`: one Work press there, held for as long as the press
 *   is (Space held): a chop in Hold, a grip and then strokes in Alternate.
 * - While either is in hand, the press AIMS at that cell rather than at the
 *   cell the chef faces: the turn that goes out beside it lands a tick later.
 */
export class KitchenPointer {
    /** The station a press would use, outlined faintly; -1 for none (`StationsView`). */
    hover = -1;
    /** The board the local chef grips a knife at, -1 for none: written by the driver every poll. */
    gripCell = -1;
    private interactAt = -1;
    private workAt = -1;
    private workPresses = 0;
    private holding = false;

    interact(cell: number): void {
        this.interactAt = cell;
    }

    work(cell: number, held: boolean): void {
        this.workAt = cell;
        this.workPresses += 1;
        this.holding = held;
    }

    /** The press went up. */
    release(): void {
        this.holding = false;
    }

    /** Is a click's Work held down right now? */
    get workHeld(): boolean {
        return this.holding;
    }

    /** Once a frame, by the driver: what the clicks pressed since the last one. */
    take(): { interact: boolean; workPresses: number; workHeld: boolean; aimAt: number } {
        const aimAt = this.interactAt >= 0 ? this.interactAt : this.holding || this.workPresses > 0 ? this.workAt : -1;
        const frame = { interact: this.interactAt >= 0, workPresses: this.workPresses, workHeld: this.holding, aimAt };
        this.interactAt = -1;
        this.workPresses = 0;
        if (!this.holding) this.workAt = -1;
        return frame;
    }

    /** A new service, or the press is no longer the kitchen's: nothing pending, nothing held. */
    clear(): void {
        this.interactAt = -1;
        this.workAt = -1;
        this.workPresses = 0;
        this.holding = false;
        this.hover = -1;
    }
}
