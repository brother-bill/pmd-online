import { Tile } from '../../dungeon-mystery';
import { TerrainType } from '../../dungeon-mystery';
import type { GridPosition } from '../turn-system/entity-types';

export interface BossArena {
    tiles: Tile[][];
    /** South-center entrance where the player spawns. */
    playerSpawn: GridPosition;
    /** North-side boss positions (spread for swarm fights). */
    bossSpawns: GridPosition[];
}

const ARENA_GRID_WIDTH = 21;
const ARENA_GRID_HEIGHT = 17;
const ROOM_MARGIN_X = 4;
const ROOM_MARGIN_Y = 3;

/**
 * Fixed boss arena floor (design doc 03 §1): NOT PIGO-generated — one large
 * room built from the dungeon's tileset. Player enters at the south, the
 * boss (or swarm) waits at the north. No stairs, items, or traps.
 * Pure function so golden tests can pin the layout.
 */
export function buildBossArena(bossCount = 1): BossArena {
    const tiles: Tile[][] = [];
    const roomLeft = ROOM_MARGIN_X;
    const roomRight = ARENA_GRID_WIDTH - 1 - ROOM_MARGIN_X;
    const roomTop = ROOM_MARGIN_Y;
    const roomBottom = ARENA_GRID_HEIGHT - 1 - ROOM_MARGIN_Y;

    for (let x = 0; x < ARENA_GRID_WIDTH; x++) {
        tiles[x] = [];
        for (let y = 0; y < ARENA_GRID_HEIGHT; y++) {
            const tile = new Tile();
            const inRoom = x >= roomLeft && x <= roomRight && y >= roomTop && y <= roomBottom;
            if (inRoom) {
                tile.terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
                tile.room_index = 0;
            } else {
                tile.terrain_flags.terrain_type = TerrainType.TERRAIN_WALL;
                tile.terrain_flags.f_impassable_wall = true;
            }
            tiles[x][y] = tile;
        }
    }

    const centerX = Math.floor((roomLeft + roomRight) / 2);
    const playerSpawn: GridPosition = { x: centerX, y: roomBottom - 1 };

    // Bosses line up along the north edge, centered, spaced by 2 tiles
    const bossSpawns: GridPosition[] = [];
    const bossY = roomTop + 1;
    const spread = Math.min(bossCount, roomRight - roomLeft - 1);
    const startX = centerX - Math.floor((spread - 1) * 1);
    for (let i = 0; i < bossCount; i++) {
        const x = Math.min(roomRight - 1, Math.max(roomLeft + 1, startX + i * 2));
        const y = bossY + (i % 2 === 1 && bossCount > 2 ? 1 : 0);
        bossSpawns.push({ x, y });
    }

    return { tiles, playerSpawn, bossSpawns };
}
