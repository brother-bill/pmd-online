import { CARDINAL_FIRST_OFFSETS } from '../../../shared/lib/grid/grid-util';
import { nearestStandableTile } from '../../multiplayer/lib/mp-spawn';
import { stairsGroundRegion, type GridPoint, type StairStart } from './dungeon-generator/floor-reachability';
import type { DungeonTileData } from './dungeon-renderer/dungeon-data-manager';
import { canEnterTile, GROUNDED_TRAVERSAL } from './turn-system/terrain-traversal';

/**
 * Where a party member may be put down on a built floor: a spawn ring
 * around the seeded tile, or the tile a rollback warps the local player to
 * (#6099 / PR 2545: both took any non-wall tile, so a teammate could spawn
 * in water or lava, or be set down across a lake in a pocket the stairs
 * cannot be walked to from).
 *
 * Both read the LIVE floor (`DungeonDataManager`), so a wall broken open
 * since the build counts as ground at once.
 */

/** The one read these rules need of the built floor. */
export interface FloorTileReader {
    getTileAt(x: number, y: number): Pick<DungeonTileData, 'type' | 'impassable'> | undefined;
}

/**
 * A grounded walker can stand here: `canEnterTile` for a walker that crosses
 * nothing (`GROUNDED_TRAVERSAL`), the rule `isGroundTile`
 * (`floor-reachability.ts`) holds the leader's way to the stairs to, read
 * off the built floor instead of the generator's tiles. A grounded walker
 * enters no water, lava or chasm, so the secondary kind changes nothing.
 */
export function isGroundAt(floor: FloorTileReader, x: number, y: number): boolean {
    const tile = floor.getTileAt(x, y);
    return !!tile && canEnterTile(tile.type, GROUNDED_TRAVERSAL, 'water', false, tile.impassable);
}

/**
 * What a party's spawn ring may stand on (`assignSpawnTiles`,
 * `reservedSpawnTiles`, `escortSpawnTile`): ground only, whoever is placed.
 *
 * Never the walker's own traversal, for the reason `floor-reachability.ts`
 * gives for the stairs check: every client derives the same ring and the
 * same reserved set from the same floor, and the members' species differ
 * (and a leader can switch on the floor). And the ring is a BFS that only
 * steps through tiles this accepts, so every tile it hands out is joined to
 * the seeded tile on foot: a tile across water or lava is never in it, nor
 * is ground that only a crossing would lead to.
 */
export function spawnRingWalkable(floor: FloorTileReader): (x: number, y: number) => boolean {
    return (x, y) => isGroundAt(floor, x, y);
}

/** A floor as one body walks it (`cutOffFromStairs`). */
export interface FloorWalk {
    floor: FloorTileReader;
    /** The floor's width in tiles (`list_tiles.length`): the bound of the stairs flood. */
    width: number;
    /** The floor's staircases (`DungeonStateManager.getStairLocations`). */
    stairs: readonly StairStart[];
    /** The body may walk this tile by its OWN traversal: a swimmer's water, a Ghost's wall. */
    canWalk: (x: number, y: number) => boolean;
}

/**
 * Is a body standing on a tile cut off: no way from there to the stairs on
 * its own feet? One flood, then asked of as many tiles as the caller likes.
 *
 * Being able to STAND somewhere says nothing about leaving it. Every floor
 * in twenty has a moated island of treasure, plain ground that only a
 * swimmer, a flier or a Ghost reaches, and a walker set down there has lost
 * the floor (player report 2026-12-31: a party's stairs "blocked off by
 * water"). The body's own traversal is what is asked, so the island is no
 * trap for a swimmer. A tile one step from the way counts as on it (the
 * game's own step, diagonals not past a wall), so a walker in the shallows
 * beside the shore is left to walk out. A floor with no stairs cuts nobody
 * off.
 */
export function cutOffFromStairs(walk: FloorWalk): (x: number, y: number) => boolean {
    const canWalk = (x: number, y: number) => !!walk.floor.getTileAt(x, y) && walk.canWalk(x, y);
    const region = stairsGroundRegion(walk.width, canWalk, walk.stairs);
    if (!region) return () => false;
    const isWall = (x: number, y: number) => (walk.floor.getTileAt(x, y)?.type ?? 0) === 0 && !canWalk(x, y);
    return (x, y) =>
        !region.has(x, y) &&
        !CARDINAL_FIRST_OFFSETS.some(
            ({ x: dx, y: dy }) =>
                region.has(x + dx, y + dy) &&
                (dx === 0 || dy === 0 || (!isWall(x + dx, y) && !isWall(x, y + dy))),
        );
}

export interface StandableNearOptions {
    floor: FloorTileReader;
    /** The floor's width in tiles (`list_tiles.length`): the bound of the stairs flood. */
    width: number;
    /** The floor's staircases (`DungeonStateManager.getStairLocations`). */
    stairs: readonly StairStart[];
    /**
     * The walker may stand on this tile by its OWN traversal (a swimmer on
     * water, a floater over lava). Asked of `at` only. The scene never lets
     * a wall through here, whoever is walking (owner 2026-12-02: a tile from
     * somewhere else never puts the player inside a wall of this floor).
     */
    canEnter: (x: number, y: number) => boolean;
    /** What the walker crosses on its way to the stairs, a Ghost's walls included (`canEnter` when left out). */
    canWalk?: (x: number, y: number) => boolean;
    /** No other body stands here. Asked of every tile but `at`. */
    free: (x: number, y: number) => boolean;
    /** How far out to look (`nearestStandableTile`'s default when left out). */
    maxRadius?: number;
}

/**
 * Where a body told to stand on `at` (a host's authoritative tile, a
 * remembered spot) is put on THIS floor: `at` itself when the walker can
 * stand there by its own traversal and walk to the stairs from it
 * (`cutOffFromStairs`), else the nearest free tile of plain
 * ground a walker can reach the stairs from (`stairsGroundRegion`, the rule
 * a warp lands by). So a tile across water, lava or a chasm, in a pocket
 * the stairs cannot be walked to from, is refused, however near.
 *
 * A floor with no stairs (a boss arena, the dojo) has no region to hold to,
 * and the nearest free ground does. Null when nothing within reach will do.
 */
export function standableNear(at: GridPoint, opts: StandableNearOptions): GridPoint | null {
    const canWalk = opts.canWalk ?? opts.canEnter;
    if (opts.canEnter(at.x, at.y) && !cutOffFromStairs({ ...opts, canWalk })(at.x, at.y)) return { x: at.x, y: at.y };
    const ground = spawnRingWalkable(opts.floor);
    const region = stairsGroundRegion(opts.width, ground, opts.stairs);
    return nearestStandableTile(
        at,
        (x, y) => ground(x, y) && (!region || region.has(x, y)) && opts.free(x, y),
        opts.maxRadius,
    );
}
