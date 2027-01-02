import { ALL_OFFSETS } from '../../../shared/lib/grid/grid-util';
import type { GridPosition } from '../../../shared/types/grid';
import { nearestStandableTile } from '../../multiplayer/lib/mp-spawn';
import type { StairStart } from './dungeon-generator/floor-reachability';

/**
 * Is there a way to the stairs at all, by everything one body can do? This is
 * what Unstuck asks before it sets anybody down (owner, 2027-01-02: "check if
 * there is no path for any pokemon in the party to reach the stairs (blocked
 * by whatever means we have in the game)").
 *
 * It is a looser question than `cutOffFromStairs` (`party-tiles.ts`), on
 * purpose. That one says where a body may be PUT, so it counts cardinal steps
 * only and can never promise a way that is not there. This one must never miss
 * a way that IS there, because a way missed is a free warp: it takes the
 * game's diagonal steps too, and digs through rock the body can open.
 *
 * Bodies, shopkeepers and traps on the way are not looked at: a foe in a
 * doorway is a fight, not a floor with no way out.
 */
export interface WayFloor {
    /** The body may stand on this tile. */
    stands(x: number, y: number): boolean;
    /** This tile blocks the corner of a diagonal step: a wall the body can neither enter nor break. */
    blocksCorner(x: number, y: number): boolean;
    /** A wall that can be opened (`DungeonTileData.breakable`). */
    breakable(x: number, y: number): boolean;
}

/** The rock a body can still open. */
export interface Digging {
    /** Casts left of moves that open a wall (Rock Smash, an explosion). */
    casts: number;
    /** The widest square one cast opens around its user; 0 is only the wall it faces. */
    blastRadius: number;
    /** Tunnel Wands: each opens one straight line of rock. */
    tunnels: number;
}

export const NO_DIGGING: Readonly<Digging> = { casts: 0, blastRadius: 0, tunnels: 0 };

/** More wands than this are counted as this many: no floor is that many rocks thick. */
const MOST_TUNNELS = 4;

/** Every floor is smaller than this (`DungeonConfig`'s 56 columns), so a tile packs into one number. */
const SPAN = 256;
const pack = (x: number, y: number): number => x * SPAN + y;

const canStep = (floor: WayFloor, x: number, y: number, dx: number, dy: number): boolean =>
    dx === 0 || dy === 0 || (!floor.blocksCorner(x + dx, y) && !floor.blocksCorner(x, y + dy));

/**
 * Every tile a body gets to from `starts`, digging where it can. A start
 * counts whether or not the body could walk onto it: that is where it is.
 *
 * Walking is free and a dig is not, so this is a cheapest-first search over
 * (tile, wands spent), keeping the fewest casts each took. A tile once dug is
 * ground and stays open, which is why reaching it is all there is to record.
 */
export function reachedFrom(
    floor: WayFloor,
    starts: readonly GridPosition[],
    digging: Digging = NO_DIGGING,
): (x: number, y: number) => boolean {
    const wands = Math.min(digging.tunnels, MOST_TUNNELS);
    /** Per wands spent: the fewest casts a tile was reached with. */
    const best = Array.from({ length: wands + 1 }, () => new Map<number, number>());
    /** Work still to do, by casts spent. */
    const queues: { x: number; y: number; spent: number }[][] = [];
    const reach = (x: number, y: number, spent: number, casts: number): void => {
        const known = best[spent].get(pack(x, y));
        if (known !== undefined && known <= casts) return;
        best[spent].set(pack(x, y), casts);
        (queues[casts] ??= []).push({ x, y, spent });
    };
    for (const start of starts) reach(start.x, start.y, 0, 0);

    for (let casts = 0; casts < queues.length; casts++) {
        const queue = queues[casts] ?? [];
        for (let head = 0; head < queue.length; head++) {
            const { x, y, spent } = queue[head];
            if (best[spent].get(pack(x, y)) !== casts) continue; // reached cheaper since
            for (const { x: dx, y: dy } of ALL_OFFSETS) {
                if (!canStep(floor, x, y, dx, dy)) continue;
                if (floor.stands(x + dx, y + dy)) {
                    reach(x + dx, y + dy, spent, casts);
                    continue;
                }
                if (casts < digging.casts && floor.breakable(x + dx, y + dy)) reach(x + dx, y + dy, spent, casts + 1);
                if (spent < wands) {
                    for (const at of tunnel(floor, x, y, dx, dy)) reach(at.x, at.y, spent + 1, casts);
                }
            }
            if (casts < digging.casts && digging.blastRadius > 0) {
                for (const at of blast(floor, x, y, digging.blastRadius)) reach(at.x, at.y, spent, casts + 1);
            }
        }
    }
    return (x, y) => best.some(reached => reached.has(pack(x, y)));
}

/** The walls one Tunnel Wand opens from a tile (`digTunnel`, `turn-system/wall-dig.ts`). */
function tunnel(floor: WayFloor, x: number, y: number, dx: number, dy: number): GridPosition[] {
    const dug: GridPosition[] = [];
    let at = { x, y };
    while (canStep(floor, at.x, at.y, dx, dy) && floor.breakable(at.x + dx, at.y + dy)) {
        at = { x: at.x + dx, y: at.y + dy };
        dug.push(at);
    }
    return dug;
}

/** The walls an explosion opens (`blastWalls`) that its user can then walk to inside the blast. */
function blast(floor: WayFloor, x: number, y: number, radius: number): GridPosition[] {
    const open: GridPosition[] = [{ x, y }];
    const seen = new Set([pack(x, y)]);
    for (const at of open) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const next = { x: at.x + dx, y: at.y + dy };
            if (Math.max(Math.abs(next.x - x), Math.abs(next.y - y)) > radius || seen.has(pack(next.x, next.y))) continue;
            if (!floor.breakable(next.x, next.y) && !floor.stands(next.x, next.y)) continue;
            seen.add(pack(next.x, next.y));
            open.push(next);
        }
    }
    return open.slice(1);
}

/** The staircases that count: the open ones, or any when none is (`stairsGroundRegion`'s rule). */
export function openStairs(stairs: readonly StairStart[]): readonly StairStart[] {
    const open = stairs.filter(stair => !stair.hidden && !stair.sealed);
    return open.length > 0 ? open : stairs;
}

/** Can a body at `from` get to one of `goals`? */
export function hasWay(
    floor: WayFloor,
    from: GridPosition,
    goals: readonly GridPosition[],
    digging: Digging = NO_DIGGING,
): boolean {
    const reached = reachedFrom(floor, [from], digging);
    return goals.some(goal => reached(goal.x, goal.y));
}

/**
 * Where a body with no way is set down: the nearest tile (rings out from
 * where it stands, in one fixed order, no draw) of plain ground that is
 * `free` and that it can walk to the stairs from as it is, with no digging.
 * Nothing nearer the stairs is ever picked over something nearer the body.
 */
export function nearestWayAshore(
    floor: WayFloor,
    from: GridPosition,
    stairs: readonly StairStart[],
    free: (x: number, y: number) => boolean,
    maxRadius: number,
): GridPosition | null {
    // A step is the same both ways, so what the stairs reach is what reaches them.
    const reaches = reachedFrom(floor, openStairs(stairs));
    return nearestStandableTile(from, (x, y) => free(x, y) && floor.stands(x, y) && reaches(x, y), maxRadius);
}
