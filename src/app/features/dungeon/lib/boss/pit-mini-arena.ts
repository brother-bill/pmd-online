import { mulberry32 } from '@singularity/pmd-contracts';
import { TerrainType, Tile } from '../../../../shared/lib/floor-generator';
import { mixSeed } from '../../../../shared/lib/util/rng';
import type { GridPosition } from '../../../../shared/types/grid';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import type { WorldRect } from '../../../../shared/lib/rendering/room-camera-bounds';
import type { SecretRoom } from '../secret-room/secret-room-builder';

/**
 * A Pit mini boss's floor (doc 103 §2.1): a trial's arena in small, built from
 * the ground of the dungeon the Pit is wearing. The party comes in on the south
 * side, the mini boss waits on the north, and the stairs down are behind it. A
 * trial's walls are straight because a painting covers them. Here the tileset
 * is what shows, so the seed cuts the corners, sets a few rocks into the side
 * walls and, where the dungeon has water, lava or a chasm (`pools`), lays some
 * on either side of the fight.
 *
 * It is a `SecretRoom`, as a rest floor is: one hand-built room, lit whole,
 * with nothing lying in it. Left and right mirror each other, and the middle,
 * from the entrance to the stairs, is always ground.
 *
 * Pure in the seed, on a stream of its own: every client, reload and late
 * teammate builds the same floor, and no other roll of the run moves.
 */
export interface PitMiniArena extends SecretRoom {
    /** Where the mini boss stands: before the stairs, one tile off them. */
    boss: GridPosition;
    /** The room and the row of wall over it, world px: what the camera keeps in view (`arenaCameraRect`). */
    frame: WorldRect;
}

/**
 * What the camera is bounded to in an arena: its frame, and below it as much
 * again as the HUD's bottom bar covers (`barHeight`, world px). So the boss is
 * in sight from the entrance and the room's last row still clears the bar,
 * which hides a third of the picture on an upright phone.
 */
export function arenaCameraRect({ frame }: Pick<PitMiniArena, 'frame'>, barHeight: number): WorldRect {
    return { ...frame, height: frame.height + Math.max(0, barHeight) };
}

const ARENA_SALT = 0x3b0a2e4a;
/** Enough wall round the room that neither an upright phone nor a wide screen sees past it. */
const WIDTH = 21;
const HEIGHT = 27;
const ROOM = { left: 4, right: 16, top: 10, bottom: 16 } as const;
const MIDDLE = (ROOM.left + ROOM.right) / 2;
/** Columns either side of the middle that always stay ground: the fight's own width. */
const CLEAR_COLUMNS = 3;
/** The last row with a pool or a rock on it: a full party comes in below. */
const LAST_DRESSED_ROW = ROOM.bottom - 2;
const ROCK_CHANCE = 0.4;

export function buildPitMiniArena(seed: number, { pools }: { pools: boolean }): PitMiniArena {
    const draw = mulberry32(mixSeed(seed, ARENA_SALT));
    const between = (from: number, to: number) => from + Math.floor(draw() * (to - from + 1));
    const tiles = Array.from({ length: WIDTH }, () => Array.from({ length: HEIGHT }, () => new Tile()));
    const isGround = (x: number, y: number) => tiles[x]?.[y]?.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL;
    const lay = (x: number, y: number, terrain: TerrainType) => {
        const { terrain_flags } = tiles[x][y];
        terrain_flags.terrain_type = terrain;
        terrain_flags.f_impassable_wall = terrain === TerrainType.TERRAIN_WALL;
    };
    /** `column` in from the left wall and the same from the right, unless that is the fight's own width. */
    const dress = (column: number, y: number, terrain: TerrainType) => {
        const x = ROOM.left + column;
        if (MIDDLE - x <= CLEAR_COLUMNS) return;
        lay(x, y, terrain);
        lay(2 * MIDDLE - x, y, terrain);
    };

    for (let x = 0; x < WIDTH; x++) {
        for (let y = 0; y < HEIGHT; y++) {
            const inside = x >= ROOM.left && x <= ROOM.right && y >= ROOM.top && y <= ROOM.bottom;
            lay(x, y, inside ? TerrainType.TERRAIN_NORMAL : TerrainType.TERRAIN_WALL);
            tiles[x][y].room_index = inside ? 0 : 0xff;
        }
    }

    if (pools) {
        const height = between(2, 3);
        const from = between(ROOM.top + 2, LAST_DRESSED_ROW - height + 1);
        // Against the wall, or a step off it with a way round behind
        const inset = between(0, 1);
        const tip = between(0, height - 1);
        for (let row = 0; row < height; row++) {
            dress(inset, from + row, TerrainType.TERRAIN_SECONDARY);
            // The inner side is a row shorter, so it reads as a pool and not a tank
            if (row !== tip) dress(inset + 1, from + row, TerrainType.TERRAIN_SECONDARY);
        }
    }
    for (const [depth, y] of [
        [between(1, 3), (row: number) => ROOM.top + row],
        [between(1, 2), (row: number) => ROOM.bottom - row],
    ] as const) {
        for (let row = 0; row < depth; row++) {
            for (let column = 0; column < depth - row; column++) dress(column, y(row), TerrainType.TERRAIN_WALL);
        }
    }
    for (let y = ROOM.top + 2; y <= LAST_DRESSED_ROW; y++) {
        if (draw() < ROCK_CHANCE && isGround(ROOM.left, y)) dress(0, y, TerrainType.TERRAIN_WALL);
    }

    const spawn: GridPosition = { x: MIDDLE, y: ROOM.bottom - 1 };
    const stairs: GridPosition = { x: MIDDLE, y: ROOM.top };
    const boss: GridPosition = { x: MIDDLE, y: ROOM.top + 2 };

    // Ground that a pool or a rock closed off is wall too
    const reached = new Set<string>();
    const queue: GridPosition[] = [spawn];
    for (let at = queue.pop(); at; at = queue.pop()) {
        const { x, y } = at;
        if (!isGround(x, y) || reached.has(`${x},${y}`)) continue;
        reached.add(`${x},${y}`);
        queue.push({ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 });
    }
    for (let x = ROOM.left; x <= ROOM.right; x++) {
        for (let y = ROOM.top; y <= ROOM.bottom; y++) {
            if (isGround(x, y) && !reached.has(`${x},${y}`)) lay(x, y, TerrainType.TERRAIN_WALL);
        }
    }

    const stairsTile = tiles[stairs.x][stairs.y];
    stairsTile.spawn_or_visibility_flags.f_stairs = true;
    stairsTile.terrain_flags.f_stairs = true;
    const side = DungeonConfig.TILE.TILE_SIZE;
    const frame: WorldRect = { x: 0, y: (ROOM.top - 1) * side, width: WIDTH * side, height: (ROOM.bottom - ROOM.top + 2) * side };
    return { tiles, spawn, stairs, boss, frame, width: WIDTH, height: HEIGHT, treasure: null };
}
