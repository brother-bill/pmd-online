import { TerrainType } from '../../../../shared/lib/floor-generator';
import type { Tile } from '../../../../shared/lib/floor-generator';

/**
 * Floor-progression guarantee (the "stairs behind water" bug): the stairs
 * must be reachable from the leader's spawn ON FOOT — plain ground only,
 * no water/lava/chasm crossing and no wall phasing.
 *
 * Deliberately NOT leader-capability-aware: the floor is generated from a
 * shared seed on every multiplayer peer (whose leaders differ), the leader
 * can species-swap mid-run, and a quicksave resume rebuilds the floor from
 * the same seed later — a predicate that depends on who is leading would
 * make those diverge. Grounded-walk reachability is the one predicate
 * that's identical for everyone, and a leader with water/lava traversal
 * simply gets extra shortcuts on top of the guaranteed path.
 */

export interface GridPoint {
    x: number;
    y: number;
}

/** A grounded leader can stand here (generator TerrainType, not DmaType). */
function isGroundTile(listTiles: Tile[][], x: number, y: number): boolean {
    const tile = listTiles[x]?.[y];
    return tile?.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL;
}

/**
 * BFS over cardinal moves on plain ground. Cardinal-only is deliberately
 * conservative: any 4-connected path is walkable in-game regardless of the
 * diagonal corner-cutting rules, so this can never claim reachability the
 * player doesn't actually have.
 */
export function isReachableOnFoot(listTiles: Tile[][], from: GridPoint, to: GridPoint): boolean {
    if (!isGroundTile(listTiles, from.x, from.y) || !isGroundTile(listTiles, to.x, to.y)) {
        return false;
    }
    if (from.x === to.x && from.y === to.y) return true;

    const width = listTiles.length;
    const visited = new Set<number>();
    // y fits well under 2^16 for every layout; pack (x,y) into one int
    const key = (x: number, y: number) => x * 0x10000 + y;
    const queue: GridPoint[] = [from];
    visited.add(key(from.x, from.y));

    while (queue.length > 0) {
        const { x, y } = queue.shift()!;
        for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
        ]) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || nx >= width || visited.has(key(nx, ny))) continue;
            if (!isGroundTile(listTiles, nx, ny)) continue;
            if (nx === to.x && ny === to.y) return true;
            visited.add(key(nx, ny));
            queue.push({ x: nx, y: ny });
        }
    }
    return false;
}

/**
 * Last-resort repair when every regeneration attempt failed: carve an
 * L-shaped ground corridor from spawn to stairs (horizontal leg, then
 * vertical). Turns whatever is in the way — water, walls, chasms — into
 * plain floor, so the invariant holds unconditionally.
 */
export function carveGroundPath(listTiles: Tile[][], from: GridPoint, to: GridPoint): void {
    const carve = (x: number, y: number) => {
        const tile = listTiles[x]?.[y];
        if (tile && tile.terrain_flags.terrain_type !== TerrainType.TERRAIN_NORMAL) {
            tile.terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
        }
    };
    const stepX = Math.sign(to.x - from.x);
    for (let x = from.x; x !== to.x; x += stepX) carve(x, from.y);
    const stepY = Math.sign(to.y - from.y);
    for (let y = from.y; y !== to.y; y += stepY) carve(to.x, y);
    carve(to.x, to.y);
    carve(from.x, from.y);
}
