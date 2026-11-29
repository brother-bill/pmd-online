import { Tile } from '../../../../shared/lib/floor-generator';
import { TerrainType } from '../../../../shared/lib/floor-generator';
import type { GridPosition } from '../../../../shared/types/grid';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import type { WorldRect } from '../../../../shared/lib/rendering/room-camera-bounds';

export interface BossArena {
    tiles: Tile[][];
    /** South-center entrance where the party's first slot spawns. */
    playerSpawn: GridPosition;
    /**
     * One arena tile per party member, in party order — slot 0 IS
     * `playerSpawn`, the rest fan out four to a row behind it (the shape the
     * boss cutscene already flanks with). Derived from the arena geometry
     * alone: no RNG and no peer list, so every client computes the identical
     * list and can assign slots without coordinating. A party is at most
     * `BALANCE.partyMaxPlayers`, and the list always covers that.
     */
    partySpawns: GridPosition[];
    /** North-side boss positions (spread for swarm fights). */
    bossSpawns: GridPosition[];
}

const ARENA_GRID_WIDTH = 21;
const ARENA_GRID_HEIGHT = 17;
const ROOM_MARGIN_X = 4;
const ROOM_MARGIN_Y = 3;

/** The party cap — a full party always has its own tile. */
const PARTY_SLOT_COUNT = BALANCE.partyMaxPlayers;
/** Fan offsets within a row: nearest flanks first, then the wider pair. */
const PARTY_SLOT_DX = [-1, 1, -2, 2];
/** Row order: the spawn row, then the row behind it, then ahead. */
const PARTY_SLOT_DY = [0, 1, -1, 2];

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

    const partySpawns = buildPartySpawns(playerSpawn, (x, y) => {
        const tile = tiles[x]?.[y];
        return !!tile && tile.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL;
    });

    return { tiles, playerSpawn, partySpawns, bossSpawns };
}

/**
 * The party formation, walked out from `playerSpawn` in a fixed order and
 * filtered to floor tiles (a narrower arena simply yields a shorter list).
 */
function buildPartySpawns(
    playerSpawn: GridPosition,
    isFloor: (x: number, y: number) => boolean,
): GridPosition[] {
    const spawns: GridPosition[] = [{ ...playerSpawn }];
    const taken = new Set([`${playerSpawn.x},${playerSpawn.y}`]);
    for (const dy of PARTY_SLOT_DY) {
        for (const dx of PARTY_SLOT_DX) {
            if (spawns.length >= PARTY_SLOT_COUNT) return spawns;
            const pos = { x: playerSpawn.x + dx, y: playerSpawn.y + dy };
            const key = `${pos.x},${pos.y}`;
            if (taken.has(key) || !isFloor(pos.x, pos.y)) continue;
            taken.add(key);
            spawns.push(pos);
        }
    }
    return spawns;
}

/**
 * The same formation, re-anchored on another tile: slot i keeps its offset
 * from `playerSpawn`. The boss cutscene walks the party to the middle of the
 * room and the fight starts from where it left them, so the walk-in target
 * and the arrival tiles have to be the same shape — one set of offsets, so
 * neither drifts from the other.
 */
export function arenaSlotsAround(arena: BossArena, anchor: GridPosition): GridPosition[] {
    return arena.partySpawns.map(slot => ({
        x: anchor.x + (slot.x - arena.playerSpawn.x),
        y: anchor.y + (slot.y - arena.playerSpawn.y),
    }));
}

/**
 * The arena's tiles as a world rect (WORLD px, from the grid's top-left):
 * the map a boss scene on an unpainted arena keeps its camera on
 * (`BossSceneCameraHost.floor`). Null without an arena or with no tiles.
 */
export function arenaFloorRect(arena: Pick<BossArena, 'tiles'> | null | undefined): WorldRect | null {
    const columns = arena?.tiles.length ?? 0;
    const rows = arena?.tiles[0]?.length ?? 0;
    if (columns === 0 || rows === 0) return null;
    const side = DungeonConfig.TILE.TILE_SIZE;
    return { x: 0, y: 0, width: columns * side, height: rows * side };
}
