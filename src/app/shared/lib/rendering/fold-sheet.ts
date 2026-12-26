import type Phaser from 'phaser';
import { sheetFrameName } from './sheet-manifest';

/**
 * Effect sheets wider than the device's GPU can take.
 *
 * The particle dump lays an animation out as ONE row per direction, so a
 * long one is a very wide picture: Gust is 52 frames of 80 px, 4160 px
 * across, and the widest is 6400. Many phones cap a texture at 4096 px a
 * side. WebGL refuses a bigger upload without throwing, and a texture that
 * was never uploaded samples as OPAQUE BLACK, so every frame of the effect
 * was drawn as a solid black square over the Pokémon.
 *
 * The frames themselves are small. `foldSheetTexture` cuts such a strip into
 * bands stacked under each other, on the devices that need it, and keeps
 * every frame's name, so the animations built on the atlas do not change.
 * `scripts/audit-move-vfx.ts` lists the sheets this applies to.
 */

/** The smallest limit WebGL2 allows: what every sheet has to fold into. */
export const MIN_GPU_TEXTURE_PX = 2048;

/** A sheet's own geometry, as its manifest row gives it. */
export interface FoldableSheet {
    readonly key: string;
    readonly rows: number;
    readonly frames_per_row: number;
    readonly frame_width: number;
    readonly frame_height: number;
}

/** Where a folded sheet's frames sit. */
export interface SheetFold {
    /** Frames across. */
    readonly cols: number;
    /** Bands each direction's row was cut into. */
    readonly bands: number;
    readonly width: number;
    readonly height: number;
}

/** Whether a sheet is over `limit` px on either side as it is drawn. */
export function sheetExceeds(sheet: FoldableSheet, limit: number): boolean {
    return sheet.frame_width * sheet.frames_per_row > limit || sheet.frame_height * sheet.rows > limit;
}

/** The grid that fits `sheet` in a `limit` px square, or null when none does. */
export function foldSheet(sheet: FoldableSheet, limit: number): SheetFold | null {
    const cols = Math.min(sheet.frames_per_row, Math.floor(limit / sheet.frame_width));
    if (cols < 1) return null;
    const bands = Math.ceil(sheet.frames_per_row / cols);
    const height = bands * sheet.rows * sheet.frame_height;
    if (height > limit) return null;
    return { cols, bands, width: cols * sheet.frame_width, height };
}

/** The top left corner of one frame in a folded sheet. */
export function foldedFrameAt(sheet: FoldableSheet, fold: SheetFold, row: number, col: number): { x: number; y: number } {
    return {
        x: (col % fold.cols) * sheet.frame_width,
        y: (row * fold.bands + Math.floor(col / fold.cols)) * sheet.frame_height,
    };
}

/** The renderer's texture limit; Infinity on the Canvas renderer, which has none. */
function textureLimit(scene: Phaser.Scene): number {
    const renderer = scene.renderer as Partial<Phaser.Renderer.WebGL.WebGLRenderer> | undefined;
    return renderer?.getMaxTextureSize?.() ?? Infinity;
}

/**
 * Make `sheet`'s loaded atlas drawable on this GPU: nothing to do when it
 * fits (or was folded already), else swap in the folded copy under the same
 * key. Call it before anything draws or builds an animation on the atlas.
 * False when it cannot be done; drawing the atlas would then be a black box.
 */
export function foldSheetTexture(scene: Phaser.Scene, sheet: FoldableSheet): boolean {
    const limit = textureLimit(scene);
    if (!sheetExceeds(sheet, limit)) return true;

    const source = scene.textures.get(sheet.key).getSourceImage() as HTMLImageElement | HTMLCanvasElement;
    // A second caller of the same batch finds the copy the first one made.
    if (source.width <= limit && source.height <= limit) return true;

    const fold = foldSheet(sheet, limit);
    if (!fold) return false;
    const canvas = document.createElement('canvas');
    canvas.width = fold.width;
    canvas.height = fold.height;
    const context = canvas.getContext('2d');
    if (!context) return false;

    const { frame_width: w, frame_height: h } = sheet;
    const frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }> = {};
    for (let row = 0; row < sheet.rows; row++) {
        for (let col = 0; col < sheet.frames_per_row; col++) {
            const { x, y } = foldedFrameAt(sheet, fold, row, col);
            context.drawImage(source, col * w, row * h, w, h, x, y, w, h);
            frames[sheetFrameName(sheet.key, row, col)] = { frame: { x, y, w, h } };
        }
    }
    scene.textures.remove(sheet.key);
    // Phaser's types ask for an image; a canvas is a texture source like any other.
    return !!scene.textures.addAtlasJSONHash(sheet.key, canvas as unknown as HTMLImageElement, { frames });
}
