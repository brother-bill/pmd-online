import type * as THREE from 'three';

import type { PmdAssetTextures } from '../../../../shared/lib/three/pmd-asset-textures';
import { turnaroundFrame } from '../../../../shared/lib/home-layout/furniture-3d-kind';
import { CELL_PX, WALL_FACE_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import type { SheetEntry } from '../../../../shared/lib/rendering/sheet-manifest';
import { atlasSwatch, isSheetSwatch, type SwatchRef, type SwatchSection } from '../../../../shared/config/swatch-registry';
import { houseDoorRow, type ResolvedHouseVisual } from '../../lib/house-visual';
import { PLOT_SIGN_ART } from '../../config/friend-plots';
import { surfaceFrameIndices } from './home-3d-surface-frames';
import { home3dWeave, type Home3dWeaveFace } from './home-3d-surface-weave';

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
 *    frame, off the manifest's frame size;
 *  - the yard's authored house (`house-visual.ts`) draws its day and night
 *    sheets WHOLE, one cell at a time by UV (`home3dHouseArt`), so its
 *    flicker steps without a texture per cell.
 *
 * - a dungeon swatch WEAVES each face from its atlas's frames
 *   (`home-3d-surface-weave.ts`, #4727): one picture a face, its tiles the
 *   tileset's variants, the wall's edge frames along its foot and top.
 *
 * Pure but for `loadHome3dArt`: the view hands in the manifest lookup
 * (`SheetLoaderService.get`).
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

/**
 * A face composed from one dungeon atlas (#4727): the atlas, and the grid
 * of tiles it is woven into, `cols` across and `rows` down. Which frame
 * each tile is comes from the atlas's own frame names at load
 * (`home3dWeave`), and the face is drawn as ONE picture.
 */
export interface Home3dWeaveArt {
    readonly kind: 'weave';
    readonly base: string;
    readonly section: SwatchSection;
    /** The swatch's own variant: the weave's ground. */
    readonly variant: string;
    readonly face: Home3dWeaveFace;
    readonly cols: number;
    readonly rows: number;
}

export type Home3dArt = Home3dImageArt | Home3dAtlasArt | Home3dWeaveArt;

/** What a surface weaves from: a `Home3dWeaveArt` without the face it is laid on. */
export type Home3dSurfaceWeave = Pick<Home3dWeaveArt, 'base' | 'section' | 'variant'>;

/**
 * A surface's picture, and how many times it repeats up one column of the
 * wall face. A dungeon swatch also names its `weave`: the room lays that
 * on each face, and draws the one tile in `art` only if the weave fails.
 */
export interface Home3dSurfaceArt {
    readonly art: Home3dArt | null;
    readonly repeatY: number;
    readonly weave?: Home3dSurfaceWeave | null;
}

export type Home3dSheetLookup = (key: string) =>
    Pick<SheetEntry, 'image' | 'frame_width' | 'frame_height' | 'rows'>
    & Partial<Pick<SheetEntry, 'frames_per_row' | 'width' | 'height'>> | undefined;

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
    const base = `tilesets/${atlas.tileset}/dungeon-atlas`;
    return {
        art: {
            kind: 'atlas',
            base,
            // The one-tile fallback is the solid middle, index 7 by the 47-rule
            // table; index 0 is a mass's top-left corner (`survey.md`, #4727).
            frame: `tileset_${atlas.variant}_${section}_${surfaceFrameIndices().solidMiddle}`,
        },
        repeatY: fillRows,
        weave: { base, section, variant: atlas.variant },
    };
}

/** The `PmdAssetTextures` calls a 3D view's pictures go through. */
export type Home3dArtTextures = Pick<PmdAssetTextures, 'atlasFrame' | 'atlasFrameNames' | 'atlasTiles' | 'image' | 'imageRegion'>;

/**
 * Load any `Home3dArt` through a view's texture registry: the room's and
 * the camp's one way in. A weave reads the atlas's frame names, weaves the
 * face (`home3dWeave`) and draws its tiles as one picture; it fails when
 * the atlas has no solid middle in the section.
 */
export async function loadHome3dArt(textures: Home3dArtTextures, art: Home3dArt): Promise<THREE.Texture> {
    if (art.kind === 'atlas') return textures.atlasFrame(art.base, art.frame);
    if (art.kind === 'weave') {
        const weave = home3dWeave(await textures.atlasFrameNames(art.base), {
            section: art.section,
            variant: art.variant,
            face: art.face,
            cols: art.cols,
            rows: art.rows,
            salt: art.base,
        });
        if (!weave) throw new Error(`atlas ${art.base} has no ${art.section} middle to weave`);
        return textures.atlasTiles(art.base, weave);
    }
    return art.region ? textures.imageRegion(art.image, art.region) : textures.image(art.image);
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
 * A friend-plot slot's sign (doc 22 §6.4): the road's own picture, cut at
 * its feet row, so the card's bottom edge is where the posts meet the
 * ground and the frame's empty bottom is not drawn under it.
 */
export function home3dLotSignArt(): Home3dImageArt {
    return { kind: 'image', image: PLOT_SIGN_ART.image, region: { x: 0, y: 0, w: PLOT_SIGN_ART.w, h: PLOT_SIGN_ART.feetRow } };
}
