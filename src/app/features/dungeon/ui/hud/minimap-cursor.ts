import type { GridPosition } from '../../../../shared/types/grid';

/**
 * The minimap's walk-to cursor (owner 2026-12-04): a click or tap on the map
 * walks the leader to that spot, and so does the map's cursor, moved with the
 * arrow keys or the d-pad in HUD focus mode and pressed with Enter, Space or
 * Ⓐ. These are the cursor's rules and the press-to-tile arithmetic, with no
 * DOM or canvas, so the component only wires them.
 */

/** The part of the floor the map draws: tiles `[0, wide) × [0, high)`. */
export interface MapBounds {
    readonly wide: number;
    readonly high: number;
}

/**
 * Where one arrow press moves the cursor from `from`: the next tile in that
 * direction the player has explored, skipping the unexplored between two
 * known areas, so the cursor only ever rests on the map you can see. Stays
 * put at the map's edge or when nothing known lies that way.
 */
export function stepMapCursor(
    from: GridPosition,
    dx: number,
    dy: number,
    known: (x: number, y: number) => boolean,
    bounds: MapBounds,
): GridPosition {
    if (dx === 0 && dy === 0) return from;
    for (let x = from.x + dx, y = from.y + dy; x >= 0 && y >= 0 && x < bounds.wide && y < bounds.high; x += dx, y += dy) {
        if (known(x, y)) return { x, y };
    }
    return from;
}

/** The arrow keys' steps, by `KeyboardEvent.key`. */
export const MAP_CURSOR_KEYS: Readonly<Record<string, { readonly dx: number; readonly dy: number }>> = {
    ArrowUp: { dx: 0, dy: -1 },
    ArrowDown: { dx: 0, dy: 1 },
    ArrowLeft: { dx: -1, dy: 0 },
    ArrowRight: { dx: 1, dy: 0 },
};

/**
 * The tile under a press at screen point (`clientX`, `clientY`) on a canvas
 * whose box on screen is `rect` and whose bitmap is `bitmap` px, drawn at
 * `pxPerTile` bitmap px a tile. The box is measured, not assumed, so the
 * small map's CSS scaling and the HUD's own scale both come out of it. A
 * press on the plate's edge, outside the canvas, takes the nearest edge tile.
 */
export function mapTileAt(
    clientX: number,
    clientY: number,
    rect: { readonly left: number; readonly top: number; readonly width: number; readonly height: number },
    bitmap: { readonly width: number; readonly height: number },
    pxPerTile: number,
    bounds: MapBounds,
): GridPosition | null {
    if (rect.width <= 0 || rect.height <= 0 || bounds.wide <= 0 || bounds.high <= 0) return null;
    const px = ((clientX - rect.left) / rect.width) * bitmap.width;
    const py = ((clientY - rect.top) / rect.height) * bitmap.height;
    const clampTile = (value: number, count: number) => Math.min(count - 1, Math.max(0, Math.floor(value / pxPerTile)));
    return { x: clampTile(px, bounds.wide), y: clampTile(py, bounds.high) };
}

/** What the cursor is over, as the map shows it (and as it is said aloud). */
export type MapCursorThing =
    | 'leader'
    | 'foe'
    /** A wild shiny: the gold star on the map (`MARKER_COLOURS.shinyFoe`). */
    | 'shinyFoe'
    | 'ally'
    | 'downed'
    | 'stairs'
    | 'hiddenStairs'
    | 'item'
    | 'buried'
    | 'trap'
    | 'wall'
    /** Explored secondary terrain, named by the dungeon's kind (`secondaryTerrainFor`). */
    | 'water'
    | 'lava'
    | 'chasm'
    | 'floor'
    | 'unexplored';

/** How far the cursor is from the leader, for the spoken line: east and south are positive. */
export interface MapCursorOffset {
    readonly east: number;
    readonly south: number;
}

export function mapCursorOffset(leader: GridPosition, cursor: GridPosition): MapCursorOffset {
    return { east: cursor.x - leader.x, south: cursor.y - leader.y };
}
