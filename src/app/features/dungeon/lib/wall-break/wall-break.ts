import type { Tile } from '../../../../shared/lib/floor-generator';
import { TerrainType } from '../../../../shared/lib/floor-generator';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * The one way a wall becomes ground (Absolute Mover, a tunnel wand, Rock
 * Smash, a peer's break arriving over the wire). Pure: it mutates the
 * generator's `Tile[][]` and nothing else. The renderer's 3x3 retile and
 * the store's terrain patch are `apply-wall-break.ts`'s, which composes the
 * three.
 */

/** `room_index` of a hallway cell (`Tile.room_index`'s 0xFF). */
export const HALLWAY_ROOM_INDEX = 0xff;

/**
 * Terrain flags that only mean something on a wall, cleared when one is
 * broken. `f_corner_cuttable` is read only off non-normal terrain (the
 * generator's stairs-reachability pass), and the impassable, unbreakable and
 * key-door flags describe a wall that never reaches `breakWall` anyway, so
 * clearing them is a statement of what the cell is now, not a change a
 * player can see.
 */
const WALL_ONLY_FLAGS = [
    'f_corner_cuttable',
    'f_impassable_wall',
    'f_unbreakable',
    'f_key_door',
    'f_key_door_key_locked',
    'f_key_door_escort_locked',
] as const;

/**
 * How one wall break treats what was in the wall (`TurnEngine.breakWallAt`).
 *
 * `buried` is what becomes of an item buried there: `'dig'` (the default,
 * and every caller today: Absolute Mover, Rock Smash, the Tunnel Wand) lays
 * it on the new ground; `'destroy'` takes it out of the game, which is what a
 * blast through rock would do. A teammate's copy of a broken wall still digs
 * (`applyPartyWallBreak`, the `wallBroken` event carries no option), so the
 * first caller that destroys on a party floor puts the option on the wire
 * too.
 */
export interface WallBreakOptions {
    /** Belly the team pays for this wall (none by default, none where the belly clock is off). */
    bellyCost?: number;
    buried?: 'dig' | 'destroy';
}

/** True when `at` lies on the map's outermost ring (or off the map). */
function onBorder(tiles: Tile[][], at: GridPosition): boolean {
    const maxX = tiles.length - 1;
    const maxY = (tiles[0]?.length ?? 0) - 1;
    return at.x <= 0 || at.y <= 0 || at.x >= maxX || at.y >= maxY;
}

/**
 * Whether the cell at `at` is a protected wall nothing may enter: an
 * `f_impassable_wall` (boss arenas, the dojo's ring, secret rooms, the
 * generator's border) or any cell on the map border, which the flag does not
 * always mark. A Ghost does not phase into one and an Absolute Mover does
 * not break one (`canBreakWall`), so the two rules cannot disagree about
 * which rock is solid.
 */
export function isImpassableWall(tiles: Tile[][], at: GridPosition): boolean {
    if (onBorder(tiles, at)) return true;
    return tiles[at.x]?.[at.y]?.terrain_flags.f_impassable_wall === true;
}

/**
 * Whether the wall at `at` can be broken: a `TERRAIN_WALL` that is neither
 * `f_unbreakable` (key doors) nor impassable (`isImpassableWall`).
 */
export function canBreakWall(tiles: Tile[][], at: GridPosition): boolean {
    if (isImpassableWall(tiles, at)) return false;
    const flags = tiles[at.x]?.[at.y]?.terrain_flags;
    if (!flags) return false;
    return flags.terrain_type === TerrainType.TERRAIN_WALL && !flags.f_unbreakable;
}

/**
 * The in-bounds cells of the 3x3 around `at`, `at` included: every cell
 * whose DTEF index reads `at` as a neighbor. Column-major (x outer), the
 * order `renderTiles` walks.
 */
export function cellsAround(tiles: Tile[][], at: GridPosition): GridPosition[] {
    const width = tiles.length;
    const height = tiles[0]?.length ?? 0;
    const cells: GridPosition[] = [];
    for (let x = at.x - 1; x <= at.x + 1; x++) {
        for (let y = at.y - 1; y <= at.y + 1; y++) {
            if (x >= 0 && y >= 0 && x < width && y < height) cells.push({ x, y });
        }
    }
    return cells;
}

/**
 * Break the wall at `at`: it becomes `TERRAIN_NORMAL` hallway ground
 * (`room_index` 0xFF) with the wall-only flags cleared. Returns the 3x3
 * cells whose tiles must be redrawn, or `[]` when nothing changed (not a
 * breakable wall, including one already broken), so a second call is a
 * no-op.
 */
export function breakWall(tiles: Tile[][], at: GridPosition): GridPosition[] {
    if (!canBreakWall(tiles, at)) return [];
    const tile = tiles[at.x][at.y];
    tile.terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
    tile.room_index = HALLWAY_ROOM_INDEX;
    for (const flag of WALL_ONLY_FLAGS) tile.terrain_flags[flag] = false;
    return cellsAround(tiles, at);
}
