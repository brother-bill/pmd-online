import { EXTERIOR_ID, type RoomLayout } from '../home-layout/placement';

/** The yard's ground: a PURE module. The yard is outdoors, not a room, and stands on its camp's own ground. */

/** Is this the yard rather than a room? The one test. */
export function isOutdoorRoom(room: Pick<RoomLayout, 'id'>): boolean {
    return room.id === EXTERIOR_ID;
}

export interface YardRect {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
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
/** Same native repeat and phase wherever it is drawn. */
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
