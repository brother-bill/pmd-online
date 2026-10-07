import { turnaroundFrame } from '../../shared/lib/home/furniture-3d-kind';
import { CELL_PX, WALL_FACE_PX } from '../../shared/lib/home/furniture-draw';
import type { SheetEntry } from '../../shared/lib/dungeon/sheets/sheet-manifest';
import { atlasSwatch, isSheetSwatch, type SwatchRef, type SwatchSection } from '../../shared/config/swatch-registry';

/**
 * Which picture each part of the 3D room is cut from (ticket #1583) — the
 * same files, in the same order of preference, as the 2D room's, so the two
 * views of one room cannot disagree about what it is papered with:
 *
 *  - a surface draws its `objects/` sheet when the live manifest has it
 *    (a player's animated swatch, or the structure's style sheet), then the
 *    sheet's still atlas tile, then flat colour (`interior-set.ts`'s
 *    `skinFor`). An animated strip is drawn still, on its first frame;
 *  - a piece of furniture draws `objects/<sheet>.png`, which the 2D room
 *    preloads under `propKey`; an animated one draws its strip's first
 *    frame, off the manifest's frame size.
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
    /** Present for manifest strips; the room picks a turnaround view from it. */
    readonly stripFrames?: number;
}

/** One frame of a dungeon atlas. */
export interface Home3dAtlasArt {
    readonly kind: 'atlas';
    readonly base: string;
    readonly frame: string;
}

export type Home3dArt = Home3dImageArt | Home3dAtlasArt;

/** A surface's picture, and how many times it repeats up one column of the wall face. */
export interface Home3dSurfaceArt {
    readonly art: Home3dArt | null;
    readonly repeatY: number;
}

export type Home3dSheetLookup = (key: string) =>
    Pick<SheetEntry, 'image' | 'frame_width' | 'frame_height' | 'rows'> & Partial<Pick<SheetEntry, 'frames_per_row'>> | undefined;

/** A face is two cells tall; a 16px fill stacks twice to cover it. */
const FILL_ROWS_PER_FACE = WALL_FACE_PX / CELL_PX;

/**
 * `wholeColumn` is `RoomSurfaces.wallIsFace`: the style's own wall sheet is
 * one whole column of the face (its row frames stacked), where a player's
 * wallpaper is a cell-sized fill.
 */
export function home3dSurfaceArt(
    ref: SwatchRef,
    section: SwatchSection,
    wholeColumn: boolean,
    sheets: Home3dSheetLookup,
): Home3dSurfaceArt {
    const fillRows = section === 'wall' ? FILL_ROWS_PER_FACE : 1;
    if (isSheetSwatch(ref)) {
        const entry = sheets(ref.sheet);
        if (entry) {
            const column = section === 'wall' && wholeColumn && entry.rows > 1;
            return {
                art: {
                    kind: 'image',
                    image: `objects/${entry.image}`,
                    region: {
                        x: 0,
                        y: 0,
                        w: entry.frame_width,
                        h: column ? entry.frame_height * entry.rows : entry.frame_height,
                    },
                },
                repeatY: section === 'wall' && wholeColumn ? 1 : fillRows,
            };
        }
    }
    const atlas = atlasSwatch(ref);
    if (!atlas) return { art: null, repeatY: fillRows };
    return {
        art: {
            kind: 'atlas',
            base: `tilesets/${atlas.tileset}/dungeon-atlas`,
            // Index 0 is every atlas's solid middle tile, as in 2D.
            frame: `tileset_${atlas.variant}_${section}_0`,
        },
        repeatY: fillRows,
    };
}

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

/** One strip rectangle and its mirror; camera yaw never changes the selection. */
export function home3dTurnaroundArt(art: Home3dImageArt, rot: 0 | 1 | 2 | 3): { art: Home3dImageArt; flipX: boolean } {
    if (!art.region || art.stripFrames === undefined) throw new Error('Turnaround needs a manifest strip');
    const { frame, flipX } = turnaroundFrame(art.stripFrames, rot);
    return { art: { ...art, region: { ...art.region, x: art.region.x + frame * art.region.w } }, flipX };
}
