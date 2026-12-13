import { getFurnitureDef } from '../../config/furniture-registry';
import { footprintCells, yardDoorCell } from './placement';
import type { Cell, PlacedItem, RoomLayout } from './placement';

/**
 * A yard bigger than its camp holds (#6142).
 *
 * A yard keeps its saved size wherever the base goes: Change of Ground deletes
 * nothing (`HomeTerrainService.choose`). So a 19×19 yard bought on a camp that
 * holds 19×19 can be moved onto one that holds only 15×15. On that camp:
 *
 * - every cell outside the limit square, centered on the door like the yard
 *   itself, is refused to the editor (`blockedYardCells`'s `limit`, the
 *   editor's `not-your-ground`);
 * - every piece whose footprint reaches past the square stays in the save but
 *   is neither drawn nor solid, in 2D, in 3D and for a visitor
 *   (`yardWithinLimit`). It comes back when the base moves to a camp that
 *   holds it, or that camp's limit rises.
 *
 * Pure, so the scene, the 3D frame and the terrain picker ask one rule.
 */

/** The limit square in yard cells, inclusive: centered on the door cell, never wider than the yard. */
export interface YardLimitSquare {
    readonly x0: number;
    readonly y0: number;
    readonly x1: number;
    readonly y1: number;
}

/** The cells of a yard of `size` that a camp holding `limit` keeps, as a square round the door. */
export function yardLimitSquare(size: { w: number; h: number }, limit: { w: number; h: number }): YardLimitSquare {
    const door = yardDoorCell(size);
    const halfW = Math.floor(Math.min(limit.w, size.w) / 2);
    const halfH = Math.floor(Math.min(limit.h, size.h) / 2);
    return { x0: door.x - halfW, y0: door.y - halfH, x1: door.x + halfW, y1: door.y + halfH };
}

/** Does the camp's limit cut into a yard of this size at all? */
export function yardPastLimit(size: { w: number; h: number }, limit: { w: number; h: number }): boolean {
    return size.w > limit.w || size.h > limit.h;
}

function insideSquare(cell: Cell, square: YardLimitSquare): boolean {
    return cell.x >= square.x0 && cell.x <= square.x1 && cell.y >= square.y0 && cell.y <= square.y1;
}

/** Is this cell (yard grid coordinates) outside the camp's limit square? */
export function cellPastLimit(cell: Cell, size: { w: number; h: number }, limit: { w: number; h: number }): boolean {
    return !insideSquare(cell, yardLimitSquare(size, limit));
}

/**
 * Does any cell of this piece's footprint lie outside the square? A piece
 * the registry no longer knows is judged by its anchor cell.
 */
function pieceOutside(item: PlacedItem, square: YardLimitSquare): boolean {
    const def = getFurnitureDef(item.furnitureId);
    const cells = def ? footprintCells(def, item) : [{ x: Math.floor(item.x), y: Math.floor(item.y) }];
    return cells.some(cell => !insideSquare(cell, square));
}

/** The yard's pieces a camp holding `limit` keeps out of sight, in save order. */
export function piecesPastLimit(yard: Pick<RoomLayout, 'w' | 'h' | 'placed'>, limit: { w: number; h: number }): PlacedItem[] {
    if (!yardPastLimit(yard, limit)) return [];
    const square = yardLimitSquare(yard, limit);
    return yard.placed.filter(item => pieceOutside(item, square));
}

/**
 * The yard as a camp holding `limit` shows it: the same room, size and all,
 * without the pieces past the square. The same object when nothing is past
 * it, so a caller comparing rooms by reference sees no change.
 */
export function yardWithinLimit<T extends Pick<RoomLayout, 'w' | 'h' | 'placed'>>(yard: T, limit: { w: number; h: number }): T {
    const hidden = piecesPastLimit(yard, limit);
    if (hidden.length === 0) return yard;
    const gone = new Set(hidden);
    return { ...yard, placed: yard.placed.filter(item => !gone.has(item)) };
}
