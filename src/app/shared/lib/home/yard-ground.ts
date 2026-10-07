import { BALANCE } from '../../config/balance.config';
import { CELL_PX } from './furniture-draw';
import { EXTERIOR_ID, type RoomLayout } from './placement';

/**
 * The yard's ground — a PURE module, shared by the 2D room scene and the 3D
 * view so the two cannot draw a different yard.
 *
 * Owner playtest 2026-10-07: "is the yard supposed to have the same tiling as
 * the room? Shouldn't it have greenery or dirt or look like it's outside?"
 * The editor's yard pane went through the interior's drawing — the
 * structure's floor, a two-cell wall face, trim and a warm ambient tint —
 * because nothing told it the yard was not a room.
 *
 * The yard is outdoors. Its ground is the camp's own: the yard grid is the
 * ground round the door on the camp's painting (`yardOrigin`, doc 33 §3), so
 * the yard pane draws THAT part of the painting, at the scale the plot draws
 * it, and a cell refused as `not-your-ground` shows the tree or the river
 * that refuses it. Round the grid is `BALANCE.homeYard.marginPx` more of the
 * camp, dimmed — the open plot, where a room has its wall.
 */

/** Is this the yard rather than a room? The one test both views ask. */
export function isOutdoorRoom(room: Pick<RoomLayout, 'id'>): boolean {
    return room.id === EXTERIOR_ID;
}

export interface YardRect {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

/** One cut of a camp painting, and where it goes under the yard. */
export interface YardGroundCut {
    /** Source pixels of the painting (which is drawn 1:1 on the plot). */
    readonly region: YardRect;
    /** Where the region's top-left lands, in the yard's own px: cell (0,0)'s top-left is (0,0). */
    readonly at: { readonly x: number; readonly y: number };
}

/**
 * The picture under the yard and its margin, clamped to the painting.
 *
 * `origin` is the yard grid's top-left on the plot (`yardOrigin`), and the
 * painting is drawn at 1 world px per source px there, so the cut is that
 * rectangle grown by the margin. Clamped rather than refused: a big yard by a
 * map edge keeps the part of the camp that exists, and generic grass shows
 * under the rest. Null when none of it is on the painting.
 */
export function yardGroundCut(
    origin: { x: number; y: number },
    size: { w: number; h: number },
    painting: { w: number; h: number },
    marginPx: number = BALANCE.homeYard.marginPx,
): YardGroundCut | null {
    const left = Math.max(0, Math.round(origin.x - marginPx));
    const top = Math.max(0, Math.round(origin.y - marginPx));
    const right = Math.min(painting.w, Math.round(origin.x + size.w * CELL_PX + marginPx));
    const bottom = Math.min(painting.h, Math.round(origin.y + size.h * CELL_PX + marginPx));
    if (right <= left || bottom <= top) return null;
    return {
        region: { x: left, y: top, w: right - left, h: bottom - top },
        at: { x: left - Math.round(origin.x), y: top - Math.round(origin.y) },
    };
}

/** The whole picture the pane draws — the grid and its margin — in the yard's own px. */
export function yardPaneRect(size: { w: number; h: number }, marginPx: number = BALANCE.homeYard.marginPx): YardRect {
    return { x: -marginPx, y: -marginPx, w: size.w * CELL_PX + marginPx * 2, h: size.h * CELL_PX + marginPx * 2 };
}

/**
 * The margin, as the four bands the veil dims: above, below, left, right of
 * the grid, in the yard's own px. The corners belong to the top and bottom
 * bands, so nothing is dimmed twice.
 */
export function yardMarginBands(size: { w: number; h: number }, marginPx: number = BALANCE.homeYard.marginPx): YardRect[] {
    if (marginPx <= 0) return [];
    const w = size.w * CELL_PX;
    const h = size.h * CELL_PX;
    return [
        { x: -marginPx, y: -marginPx, w: w + marginPx * 2, h: marginPx },
        { x: -marginPx, y: h, w: w + marginPx * 2, h: marginPx },
        { x: -marginPx, y: 0, w: marginPx, h },
        { x: w, y: 0, w: marginPx, h },
    ];
}
