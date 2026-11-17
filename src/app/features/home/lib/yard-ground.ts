import { BALANCE } from '../../../shared/config/balance.config';
import { CELL_PX } from './furniture-draw';
import { EXTERIOR_ID, type RoomLayout } from '../../../shared/lib/home-layout/placement';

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

/** Clip native repeats BEFORE translating into yard pixels, preserving partial edge texels. */
export function yardGroundSupportTiles(surfaces: readonly GroundSurface[], cut: YardGroundCut): GroundSurfaceTile[] {
    return groundSupportTiles(surfaces, cut.region).map(tile => ({
        source: tile.source,
        at: { ...tile.at, x: tile.at.x - cut.region.x + cut.at.x, y: tile.at.y - cut.region.y + cut.at.y },
    }));
}

/** Native source pixels, never a stretched swatch or a player-selected floor. */
export const GROUND_TIMBER = Object.freeze({ sheet: 'Floor_Home_House.None', image: 'objects/Floor_Home_House.None.png', repeat: 24 });
export interface GroundSurface extends YardRect {
    readonly style: 'wood-deck';
    readonly sheet: typeof GROUND_TIMBER.sheet;
}

export interface GroundSurfaceTile {
    readonly at: YardRect;
    readonly source: YardRect;
}
/** Same native repeat and phase in the world and both yard views. */
export function groundSurfaceTiles(surface: GroundSurface, clip: Readonly<YardRect> = surface): GroundSurfaceTile[] {
    const tiles: GroundSurfaceTile[] = [];
    const step = GROUND_TIMBER.repeat;
    const left = Math.max(surface.x, clip.x), top = Math.max(surface.y, clip.y);
    const right = Math.min(surface.x + surface.w, clip.x + clip.w), bottom = Math.min(surface.y + surface.h, clip.y + clip.h);
    for (let y = Math.max(surface.y, surface.y + Math.floor((top - surface.y) / step) * step); y < bottom; y += step) {
        for (let x = Math.max(surface.x, surface.x + Math.floor((left - surface.x) / step) * step); x < right; x += step) {
            const tx = Math.max(x, left), ty = Math.max(y, top);
            const w = Math.min(x + step, right) - tx, h = Math.min(y + step, bottom) - ty;
            if (w > 0 && h > 0) tiles.push({ at: { x: tx, y: ty, w, h }, source: { x: tx - x, y: ty - y, w, h } });
        }
    }
    return tiles;
}

/** Exact AABB difference: four disjoint strips, including partial native edge cells. */
export function subtractGroundRect(rect: Readonly<YardRect>, support: Readonly<YardRect>): YardRect[] {
    const left = Math.max(rect.x, support.x), top = Math.max(rect.y, support.y);
    const right = Math.min(rect.x + rect.w, support.x + support.w), bottom = Math.min(rect.y + rect.h, support.y + support.h);
    if (right <= left || bottom <= top) return [{ ...rect }];
    return [
        { x: rect.x, y: rect.y, w: rect.w, h: top - rect.y },
        { x: rect.x, y: bottom, w: rect.w, h: rect.y + rect.h - bottom },
        { x: rect.x, y: top, w: left - rect.x, h: bottom - top },
        { x: right, y: top, w: rect.x + rect.w - right, h: bottom - top },
    ].filter(part => part.w > 0 && part.h > 0);
}


/** Last-authored surface wins, without coplanar overlap in either renderer. */
export function groundSupportTiles(surfaces: readonly GroundSurface[], clip?: Readonly<YardRect>): GroundSurfaceTile[] {
    return surfaces.flatMap((surface, index) => {
        let patches: YardRect[] = [surface];
        for (const cover of surfaces.slice(index + 1)) patches = patches.flatMap(rect => subtractGroundRect(rect, cover));
        return patches.flatMap(patch => {
            if (!clip) return groundSurfaceTiles(surface, patch);
            const x = Math.max(patch.x, clip.x), y = Math.max(patch.y, clip.y);
            const w = Math.min(patch.x + patch.w, clip.x + clip.w) - x;
            const h = Math.min(patch.y + patch.h, clip.y + clip.h) - y;
            return w > 0 && h > 0 ? groundSurfaceTiles(surface, { x, y, w, h }) : [];
        });
    });
}
