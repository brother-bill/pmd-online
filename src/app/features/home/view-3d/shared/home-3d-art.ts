import { PLOT_SIGN_ART } from '../../config/road-sign';
import type { SheetEntry } from '../../../../shared/lib/rendering/sheet-manifest';
import { houseDoorRow, type ResolvedHouseVisual } from '../../lib/house-visual';

/**
 * Which picture each part of a 3D view is cut from (ticket #1583): the same
 * files the 2D view draws, so the two cannot disagree:
 *
 *  - a piece of furniture draws `objects/<sheet>.png`, which the 2D room
 *    preloads under `propKey`; an animated one draws its strip's first
 *    frame, off the manifest's frame size;
 *  - the yard's authored house (`house-visual.ts`) draws its day and night
 *    sheets WHOLE, one cell at a time by UV (`home3dHouseArt`), so its
 *    flicker steps without a texture per cell.
 *
 * Pure: the view hands in the manifest lookup (`SheetLoaderService.get`).
 */

export interface Home3dRegion {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

/** A plain image, or one rectangle of it. Paths are CDN-relative. */
export interface Home3dImageArt {
    readonly kind: 'image';
    readonly image: string;
    readonly region: Home3dRegion | null;
    /** Present for manifest strips; a turnaround picks its view from it. */
    readonly stripFrames?: number;
}

export type Home3dSheetLookup = (key: string) =>
    Pick<SheetEntry, 'image' | 'frame_width' | 'frame_height' | 'rows'>
    & Partial<Pick<SheetEntry, 'frames_per_row' | 'width' | 'height'>> | undefined;

/**
 * A piece's picture, or null for one with none to draw (a placeholder, or
 * an animated strip the manifest does not list yet) — drawn in its tint.
 */
export function home3dFurnitureArt(
    sheet: string | null,
    animated: boolean,
    sheets: Home3dSheetLookup,
): Home3dImageArt | null {
    if (!sheet) return null;
    if (!animated) return { kind: 'image', image: `objects/${sheet}.png`, region: null };
    const entry = sheets(sheet);
    if (!entry) return null;
    return {
        kind: 'image',
        image: `objects/${entry.image}`,
        region: { x: 0, y: 0, w: entry.frame_width, h: entry.frame_height },
        ...(entry.frames_per_row !== undefined ? { stripFrames: entry.frames_per_row } : {}),
    };
}

/**
 * One strip rectangle, the piece's chosen frame (`Home3dTurnaround.frame`);
 * camera yaw never changes the selection.
 */
export function home3dTurnaroundArt(art: Home3dImageArt, frame: number): Home3dImageArt {
    if (!art.region || art.stripFrames === undefined) throw new Error('Turnaround needs a manifest strip');
    if (!Number.isInteger(frame) || frame < 0 || frame >= art.stripFrames) {
        throw new Error(`Turnaround frame ${frame} is outside a ${art.stripFrames}-frame strip`);
    }
    return { ...art, region: { ...art.region, x: art.region.x + frame * art.region.w } };
}

/** One whole sheet of the authored house, and its size in px as the manifest gives it. */
export interface Home3dHouseSheet {
    /** The whole PNG: `region` is null, so it is one texture however many cells it holds. */
    readonly art: Home3dImageArt;
    readonly width: number;
    readonly height: number;
}

/**
 * The yard's authored house (`ResolvedHouseVisual`, as the plot resolved it):
 * its day sheet, its painted night twin when the plot confirmed one, and the
 * grid both share. The room shows one cell of each at a time.
 */
export interface Home3dHouseArt {
    readonly kind: 'house';
    readonly visual: ResolvedHouseVisual;
    readonly day: Home3dHouseSheet;
    /** Null: a day-only house, graded by the town's light like everything else. */
    readonly night: Home3dHouseSheet | null;
    /** The closed door's row. The editor's yard never opens it: walking in is the plot's. */
    readonly row: number;
}

/**
 * The authored house's two sheets, or null to draw it as before (the first
 * cell, cropped). A sheet is used only when this manifest still describes the
 * grid the plot resolved: its cell size, a row per door pose, a column per
 * flicker phase, and — when the entry gives one — a sheet size those cells
 * tile exactly. A night sheet that fails is dropped; the day stands alone.
 */
export function home3dHouseArt(visual: ResolvedHouseVisual, sheets: Home3dSheetLookup): Home3dHouseArt | null {
    const rows = visual.doorRows.length;
    const columns = visual.flickerColumns;
    const width = visual.frame.w * columns;
    const height = visual.frame.h * rows;
    const sheet = (key: string): Home3dHouseSheet | null => {
        const entry = sheets(key);
        if (!entry || entry.frame_width !== visual.frame.w || entry.frame_height !== visual.frame.h
            || entry.rows !== rows || entry.frames_per_row !== columns
            || (entry.width !== undefined && entry.width !== width)
            || (entry.height !== undefined && entry.height !== height)) return null;
        return { art: { kind: 'image', image: `objects/${entry.image}`, region: null }, width, height };
    };
    if (!(rows > 0 && columns > 0 && visual.frame.w > 0 && visual.frame.h > 0)) return null;
    const day = sheet(visual.day);
    if (!day) return null;
    return {
        kind: 'house',
        visual,
        day,
        night: visual.night ? sheet(visual.night) : null,
        row: houseDoorRow(visual, 'closed'),
    };
}

/** One cell of the house's sheets in native px: `col` across, `row` down, both clamped to the grid. */
export function home3dHouseRegion(art: Home3dHouseArt, row: number, col: number): Home3dRegion {
    const { frame, doorRows, flickerColumns } = art.visual;
    const r = Math.max(0, Math.min(doorRows.length - 1, Math.trunc(row) || 0));
    const c = Math.max(0, Math.min(flickerColumns - 1, Math.trunc(col) || 0));
    return { x: c * frame.w, y: r * frame.h, w: frame.w, h: frame.h };
}

/**
 * Where a plane's 0..1 UVs land to show `region` of a `width` x `height`
 * texture: `[offsetU, offsetV, scaleU, scaleV]`, so `offset + uv * scale`.
 * A texture uploaded with `flipY` has the image's top row at v = 1; without
 * it, at v = 0, and the window runs the other way.
 */
export function home3dSheetUv(
    region: Home3dRegion, width: number, height: number, flipY: boolean,
): readonly [number, number, number, number] {
    const u = region.x / width;
    const su = region.w / width;
    if (flipY) return [u, 1 - (region.y + region.h) / height, su, region.h / height];
    return [u, (region.y + region.h) / height, su, -region.h / height];
}

/**
 * The camp's road sign: its own picture, cut at its feet row, so the card's
 * bottom edge is where the posts meet the ground and the frame's empty
 * bottom is not drawn under it.
 */
export function home3dLotSignArt(): Home3dImageArt {
    return { kind: 'image', image: PLOT_SIGN_ART.image, region: { x: 0, y: 0, w: PLOT_SIGN_ART.w, h: PLOT_SIGN_ART.feetRow } };
}
