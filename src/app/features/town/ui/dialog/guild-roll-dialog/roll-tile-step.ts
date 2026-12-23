/** Where a tile of the roll's grid is drawn: its corner, in any one unit. */
export interface TileBox {
    readonly left: number;
    readonly top: number;
}

/** The tile an arrow lands on, or the way it leaves the grid. */
export type TileStep = { readonly to: number } | { readonly leave: 1 | -1 };

/** Tiles of one row share a top; under a zoomed pane it can differ by a rounding. */
const SAME_ROW_PX = 2;

/**
 * Where an arrow goes from tile `at` of a grid that CSS laid out, so the
 * column count is read off the boxes and never kept a second time. Up and
 * Down go to the row above or below, to the tile nearest the same column (a
 * short last row answers with its last tile). Left and Right follow the
 * reading order, past the end of a row to the next one. An arrow with no tile
 * left to go to leaves the grid. Null for any other key.
 */
export function rollTileStep(boxes: readonly TileBox[], at: number, key: string): TileStep | null {
    const from = boxes[at];
    if (!from) return null;
    if (key === 'ArrowLeft') return at > 0 ? { to: at - 1 } : { leave: -1 };
    if (key === 'ArrowRight') return at < boxes.length - 1 ? { to: at + 1 } : { leave: 1 };
    if (key !== 'ArrowUp' && key !== 'ArrowDown') return null;
    const direction = key === 'ArrowDown' ? 1 : -1;
    let best = -1;
    for (let index = at + direction; index >= 0 && index < boxes.length; index += direction) {
        const box = boxes[index]!;
        if (Math.abs(box.top - from.top) <= SAME_ROW_PX) continue;
        const nearest = boxes[best];
        if (nearest && Math.abs(box.top - nearest.top) > SAME_ROW_PX) break;
        if (!nearest || Math.abs(box.left - from.left) < Math.abs(nearest.left - from.left)) best = index;
    }
    return best < 0 ? { leave: direction } : { to: best };
}
