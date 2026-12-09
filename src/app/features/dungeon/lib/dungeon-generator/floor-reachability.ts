import { TerrainType } from '../../../../shared/lib/floor-generator';
import type { Tile } from '../../../../shared/lib/floor-generator';
import { mixSeed } from '../../../../shared/lib/util/rng';
import { dmaTypeForTerrain } from '../dungeon-renderer/dungeon-tile-selector';
import { canEnterTile, GROUNDED_TRAVERSAL } from '../turn-system/terrain-traversal';

/**
 * Floor-progression guarantee: the stairs must be reachable from the
 * leader's spawn ON FOOT, and no trap that can carry the walker away may
 * stand on that way.
 *
 * Terrain ("stairs behind water"): plain ground only, no water, lava or
 * chasm crossing and no wall phasing. The check does NOT look at the
 * leader at all. It never reads the leader's type, so a water walker gets
 * no different floor from anyone else. That is deliberate: the floor is
 * generated from a shared seed on every multiplayer peer (whose leaders
 * differ), the leader can species-swap mid-run, and a quicksave resume
 * rebuilds the floor from the same seed later. A predicate that depends on
 * who is leading would make those diverge. Grounded-walk reachability is
 * the one predicate that is identical for everyone, and a leader with
 * water/lava traversal simply gets extra shortcuts on top of the
 * guaranteed path.
 *
 * Traps (player report 2026-12-03: the stairs in a dead-end corner of a
 * room, reached through one tile, and a Warp Trap on that tile, so every
 * step toward them warped the player away): a trap that displaces the
 * stepper (`trapBlocksWayOut`: Warp, Gust, and Random, which can fire
 * either) may not sit on a tile every spawn-to-stairs path has to cross,
 * the stairs tile included. `clearWayOut` checks it with those traps
 * counted as walls and, when that cuts the stairs off, MOVES the traps on
 * the way rather than rerolling the floor. Hidden traps count the same as
 * revealed ones: the player cannot see them to walk around.
 */

export interface GridPoint {
    x: number;
    y: number;
}

const CARDINALS: readonly (readonly [number, number])[] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
];

/**
 * A grounded leader can stand here, by the ENGINE's own rule: the tile's
 * DmaType as the renderer records it for the built floor
 * (`dmaTypeForTerrain`), asked of `canEnterTile` for a walker that crosses
 * nothing (`GROUNDED_TRAVERSAL`). The secondary kind is any of the three: a
 * grounded walker enters no water, lava or chasm, so the answer is the same
 * in every dungeon (`floor-reachability.spec` holds it to that for every
 * terrain type and every kind). One predicate, so the guarantee the
 * generator makes is the one the player's steps are judged by.
 */
export function isGroundTile(listTiles: Tile[][], x: number, y: number): boolean {
    const tile = listTiles[x]?.[y];
    if (!tile) return false;
    const type = dmaTypeForTerrain(tile.terrain_flags.terrain_type);
    // -1 is no tile the generator makes; the renderer would draw nothing there
    return type >= 0 && canEnterTile(type, GROUNDED_TRAVERSAL, 'water');
}

/**
 * BFS over cardinal moves on plain ground. `blocked` counts extra tiles as
 * walls (the trap pass's question); the start tile is never blocked, since
 * the walker is already standing on it. Cardinal-only is deliberately
 * conservative: any 4-connected path is walkable in-game regardless of the
 * diagonal corner-cutting rules, so this can never claim reachability the
 * player doesn't actually have.
 */
export function isReachableOnFoot(
    listTiles: Tile[][],
    from: GridPoint,
    to: GridPoint,
    blocked?: (x: number, y: number) => boolean,
): boolean {
    if (blocked?.(to.x, to.y)) return false;
    if (!isGroundTile(listTiles, from.x, from.y) || !isGroundTile(listTiles, to.x, to.y)) {
        return false;
    }
    if (from.x === to.x && from.y === to.y) return true;
    const region = groundRegion(
        listTiles.length,
        (x, y) =>
            isGroundTile(listTiles, x, y) && ((x === from.x && y === from.y) || !blocked?.(x, y)),
        [from],
    );
    return region.has(to.x, to.y);
}

/** The tiles one flood reached (`groundRegion`). */
export interface GroundRegion {
    has(x: number, y: number): boolean;
    readonly size: number;
}

/**
 * Every tile a walker reaches from `starts` by cardinal steps over tiles
 * `isGround` accepts: the one flood behind `isReachableOnFoot` and the
 * stairs' region (`stairsGroundRegion`). A start `isGround` refuses
 * is left out, and so is everything only it would have led to. Same
 * conservatism as above: cardinal moves only, so a tile in the region is
 * one a walker can really stand on and walk to the stairs from.
 */
export function groundRegion(
    width: number,
    isGround: (x: number, y: number) => boolean,
    starts: readonly GridPoint[],
): GroundRegion {
    const visited = new Set<number>();
    // y fits well under 2^16 for every layout; pack (x,y) into one int
    const key = (x: number, y: number) => x * 0x10000 + y;
    const queue: GridPoint[] = [];
    for (const start of starts) {
        if (start.x < 0 || start.x >= width || start.y < 0) continue;
        if (!isGround(start.x, start.y) || visited.has(key(start.x, start.y))) continue;
        visited.add(key(start.x, start.y));
        queue.push(start);
    }

    for (let head = 0; head < queue.length; head++) {
        const { x, y } = queue[head];
        for (const [dx, dy] of CARDINALS) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || nx >= width || ny < 0 || visited.has(key(nx, ny))) continue;
            if (!isGround(nx, ny)) continue;
            visited.add(key(nx, ny));
            queue.push({ x: nx, y: ny });
        }
    }
    return {
        has: (x, y) => x >= 0 && y >= 0 && visited.has(key(x, y)),
        size: visited.size,
    };
}

/** A staircase as the stairs flood reads it (`DungeonStateManager.getStairLocations`). */
export interface StairStart extends GridPoint {
    hidden?: boolean;
    sealed?: boolean;
}

/**
 * The ground a walker can reach the stairs from: the one rule for every
 * placement that must not strand anyone. A warp's landing
 * (`TurnEngine.warpEntity`: Warp Trap, Warp Seed and Orb, the Teleport move)
 * and a floor's mission staging (`pickMissionTile`: a rescue's fallen
 * Pokémon, an outlaw, a mission item) both draw only from it. Plain ground
 * only, whoever is placed, for the reasons the spawn check above gives: the
 * same set on every peer, whatever the leader can swim, fly or phase
 * through. So a tile across water, lava or a chasm, or in a pocket walled
 * off by one, is never in it.
 *
 * The flood starts at the open stairs (not hidden, not sealed), and at any
 * staircase when none is open. A floor with no stairs at all (a boss arena,
 * the dojo), or whose stairs stand on no ground `isGround` accepts, returns
 * null, and the caller keeps its own rule there.
 */
export function stairsGroundRegion(
    width: number,
    isGround: (x: number, y: number) => boolean,
    stairs: readonly StairStart[],
): GroundRegion | null {
    const open = stairs.filter(s => !s.hidden && !s.sealed);
    const starts = open.length > 0 ? open : stairs;
    if (starts.length === 0) return null;
    const region = groundRegion(width, isGround, starts);
    return region.size > 0 ? region : null;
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

/** A trap the generator moved off the way out, and where it went. */
export interface MovedTrap {
    from: GridPoint;
    /** Null when no tile could take it and it was removed instead. */
    to: GridPoint | null;
}

/**
 * Keep the way to the stairs free of traps that carry the walker away.
 *
 * `blocksWay(x, y)` says whether the trap on a trap tile would (the
 * caller knows the identities; with none given, every trap counts). When
 * the stairs stay reachable with those trap tiles treated as walls,
 * nothing is touched. Otherwise a 0-1 BFS finds the spawn-to-stairs path
 * that crosses the FEWEST such traps, which by construction holds every
 * one sitting on a chokepoint (a tile every path crosses lies on this one
 * too), and only those traps move. Each goes to a tile the generator could
 * have laid a trap on (room ground, no shop carpet, junction, item, stairs,
 * monster or trap) that is not on that path, picked by `mixSeed(seed, n)`.
 * That path is then clear whatever type a moved trap turns out to be on
 * its new tile, and the result is a pure function of the layout and the
 * seed, so every peer moves the same traps to the same tiles. A trap no
 * tile can take is removed.
 *
 * Mutates `listTiles` and returns what moved (empty = untouched).
 */
export function clearWayOut(
    listTiles: Tile[][],
    from: GridPoint,
    to: GridPoint,
    seed: number,
    blocksWay: (x: number, y: number) => boolean = () => true,
): MovedTrap[] {
    const isBlockingTrap = (x: number, y: number) =>
        !!listTiles[x]?.[y]?.spawn_or_visibility_flags.f_trap && blocksWay(x, y);
    if (!isReachableOnFoot(listTiles, from, to)) return []; // terrain is the generator's job
    if (isReachableOnFoot(listTiles, from, to, isBlockingTrap)) return [];

    const path = fewestTrapPath(listTiles, from, to, isBlockingTrap);
    const onPath = new Set(path.map(p => `${p.x},${p.y}`));
    const toMove = path.filter(p => isBlockingTrap(p.x, p.y));

    const candidates: GridPoint[] = [];
    for (let x = 0; x < listTiles.length; x++) {
        for (let y = 0; y < listTiles[x].length; y++) {
            if (onPath.has(`${x},${y}`)) continue;
            if ((x === from.x && y === from.y) || (x === to.x && y === to.y)) continue;
            if (canTakeTrap(listTiles[x][y])) candidates.push({ x, y });
        }
    }

    const moved: MovedTrap[] = [];
    toMove.forEach((trap, n) => {
        listTiles[trap.x][trap.y].spawn_or_visibility_flags.f_trap = false;
        if (candidates.length === 0) {
            moved.push({ from: trap, to: null });
            return;
        }
        const pick = (mixSeed(seed, n) >>> 0) % candidates.length;
        const [dest] = candidates.splice(pick, 1);
        listTiles[dest.x][dest.y].spawn_or_visibility_flags.f_trap = true;
        moved.push({ from: trap, to: dest });
    });
    return moved;
}

/** The generator's own rule for a normal trap tile (dungeon.ts, "Spawn Normal Traps"). */
function canTakeTrap(tile: Tile): boolean {
    const terrain = tile.terrain_flags;
    const spawn = tile.spawn_or_visibility_flags;
    return (
        terrain.terrain_type === TerrainType.TERRAIN_NORMAL &&
        tile.room_index !== 0xff &&
        !terrain.f_in_kecleon_shop &&
        !terrain.f_natural_junction &&
        !terrain.f_unbreakable &&
        !terrain.f_stairs &&
        !spawn.f_stairs &&
        !spawn.f_item &&
        !spawn.f_trap &&
        !spawn.f_monster
    );
}

/**
 * The ground path from `from` to `to` (both ends included) that enters the
 * fewest `costly` tiles: a 0-1 BFS, cardinal moves, neighbors in a fixed
 * order so ties always break the same way. The caller has already checked
 * that a path exists.
 */
function fewestTrapPath(
    listTiles: Tile[][],
    from: GridPoint,
    to: GridPoint,
    costly: (x: number, y: number) => boolean,
): GridPoint[] {
    const width = listTiles.length;
    const key = (x: number, y: number) => x * 0x10000 + y;
    const dist = new Map<number, number>([[key(from.x, from.y), 0]]);
    const prev = new Map<number, GridPoint>();
    const deque: GridPoint[] = [from];
    const done = new Set<number>();
    while (deque.length > 0) {
        const cur = deque.shift()!;
        const ck = key(cur.x, cur.y);
        if (done.has(ck)) continue;
        done.add(ck);
        if (cur.x === to.x && cur.y === to.y) break;
        const d = dist.get(ck)!;
        for (const [dx, dy] of CARDINALS) {
            const nx = cur.x + dx;
            const ny = cur.y + dy;
            if (nx < 0 || nx >= width || !isGroundTile(listTiles, nx, ny)) continue;
            const nk = key(nx, ny);
            const w = costly(nx, ny) ? 1 : 0;
            if (dist.has(nk) && dist.get(nk)! <= d + w) continue;
            dist.set(nk, d + w);
            prev.set(nk, cur);
            if (w === 0) deque.unshift({ x: nx, y: ny });
            else deque.push({ x: nx, y: ny });
        }
    }
    const path: GridPoint[] = [];
    let at: GridPoint | undefined = to;
    while (at) {
        path.unshift(at);
        if (at.x === from.x && at.y === from.y) break;
        at = prev.get(key(at.x, at.y));
    }
    return path;
}
