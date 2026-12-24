import type { GridPosition } from '../app/shared/types/grid';

/** What the engine's `getRoomIndex` answers off the map and in a corridor. */
const NO_ROOM = 0xff;

/** On a spec's map: 37 tiles by 26, starting 5 up and left of the origin. */
export function onSpecMap({ x, y }: GridPosition): boolean {
    return x >= -5 && x < 32 && y >= -5 && y < 21;
}

/**
 * A `getRoomIndex` for a spec whose ground is walkable everywhere: `index`
 * (one room, or a rule per tile) on the map, no room off it, as the engine
 * answers. A room move takes its whole room with no cap (`range-resolver.ts`),
 * so a room with no edge (`() => 0`) floods until the worker runs out of
 * memory.
 */
export function specRooms(index: number | ((pos: GridPosition) => number)): (pos: GridPosition) => number {
    return pos => (onSpecMap(pos) ? (typeof index === 'number' ? index : index(pos)) : NO_ROOM);
}

/** The same, as a data manager's `getTileAt`: open floor of room 0, and no tile off the map. */
export function specFloorTileAt(x: number, y: number): { type: number; roomIndex: number } | null {
    return onSpecMap({ x, y }) ? { type: 1, roomIndex: 0 } : null;
}
