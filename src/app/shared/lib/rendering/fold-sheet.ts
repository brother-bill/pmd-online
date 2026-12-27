import type Phaser from 'phaser';
import { sheetFrameName } from './sheet-manifest';

/**
 * Sprite sheets wider than the device's GPU can take.
 *
 * The dumps lay an animation out as ONE row per direction, so a long one is
 * a very wide picture: Gust is 52 frames of 80 px, 4160 px across, and a
 * cutscene Jirachi's sheet is 6192. Many phones cap a texture at 4096 px a
 * side. WebGL refuses a bigger upload without throwing, and a texture that
 * was never uploaded samples as OPAQUE BLACK, so every frame was drawn as a
 * solid black square.
 *
 * The frames themselves are small. The fold lays them out again in rows that
 * fit, on the devices that need it, and keeps every frame's name, so the
 * animations built on the atlas do not change. Three callers:
 *
 * - `foldSheetTexture`: a move effect, a plain grid named by its manifest
 *   row (`scripts/audit-move-vfx.ts` lists the wide ones);
 * - `foldAtlasTexture`: a Pokémon's body or shadow, cut by its own atlas
 *   JSON (`scripts/audit-sprite-atlases.ts` lists the wide ones);
 * - `fitSheetToGpu`: the same picture for a three.js view.
 */

/** The smallest limit WebGL2 allows. */
export const MIN_GPU_TEXTURE_PX = 2048;

/** An effect sheet's own geometry, as its manifest row gives it. */
export interface FoldableSheet {
    readonly key: string;
    readonly rows: number;
    readonly frames_per_row: number;
    readonly frame_width: number;
    readonly frame_height: number;
}

/** A frame's rectangle in its sheet's pixels. */
export interface SheetCut {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

/** A folded sheet: its size, and each frame's rectangle in it, in the order the cuts were given. */
export interface SheetFold {
    readonly width: number;
    readonly height: number;
    readonly cuts: readonly SheetCut[];
}

type SheetSource = CanvasImageSource & { readonly width: number; readonly height: number };

/** Whether a sheet is over `limit` px on either side as it is drawn. */
export function sheetExceeds(sheet: FoldableSheet, limit: number): boolean {
    return sheet.frame_width * sheet.frames_per_row > limit || sheet.frame_height * sheet.rows > limit;
}

/** `cuts` laid out again, left to right in rows, inside a `limit` px square; null when they do not fit in one. */
export function foldCuts(cuts: readonly SheetCut[], limit: number): SheetFold | null {
    const folded: SheetCut[] = [];
    let x = 0;
    let y = 0;
    let rowHeight = 0;
    let width = 0;
    for (const { w, h } of cuts) {
        if (x + w > limit) {
            y += rowHeight;
            x = 0;
            rowHeight = 0;
        }
        folded.push({ x, y, w, h });
        x += w;
        width = Math.max(width, x);
        rowHeight = Math.max(rowHeight, h);
    }
    const height = y + rowHeight;
    return width <= limit && height <= limit ? { width, height, cuts: folded } : null;
}

/** The fold of an effect sheet's grid, row by row, or null when none fits. */
export function foldSheet(sheet: FoldableSheet, limit: number): SheetFold | null {
    return foldCuts(gridFrames(sheet).map(({ cut }) => cut), limit);
}

/** An effect sheet's frames: a name and a cell each. */
function gridFrames({ key, rows, frames_per_row, frame_width: w, frame_height: h }: FoldableSheet): { name: string; cut: SheetCut }[] {
    return Array.from({ length: rows * frames_per_row }, (_, i) => {
        const row = Math.floor(i / frames_per_row);
        const col = i % frames_per_row;
        return { name: sheetFrameName(key, row, col), cut: { x: col * w, y: row * h, w, h } };
    });
}

/** `source` redrawn with its `cuts` folded into a `limit` px square, or null when it cannot be done. */
function foldAtlasImage(source: SheetSource, cuts: readonly SheetCut[], limit: number): { canvas: HTMLCanvasElement; fold: SheetFold } | null {
    const fold = foldCuts(cuts, limit);
    if (!fold) return null;
    const canvas = document.createElement('canvas');
    canvas.width = fold.width;
    canvas.height = fold.height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    cuts.forEach(({ x, y, w, h }, i) => {
        const to = fold.cuts[i];
        context.drawImage(source, x, y, w, h, to.x, to.y, w, h);
    });
    return { canvas, fold };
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
    if (!sheetExceeds(sheet, textureLimit(scene))) return true;
    return foldTexture(scene, sheet.key, () => gridFrames(sheet));
}

/**
 * `foldSheetTexture` for an atlas that came with its own JSON: the loaded
 * texture `key` says what its frames are, and each keeps its name and the
 * rest of its JSON entry (its trim, its source size). SpriteCollab's
 * atlases rotate no frame, so a rotated one is not handled.
 */
export function foldAtlasTexture(scene: Phaser.Scene, key: string): boolean {
    return foldTexture(scene, key, texture => texture.getFrameNames().map(name => {
        const { cutX, cutY, cutWidth, cutHeight, customData } = texture.get(name);
        return { name, cut: { x: cutX, y: cutY, w: cutWidth, h: cutHeight }, entry: customData };
    }));
}

function foldTexture(
    scene: Phaser.Scene,
    key: string,
    framesOf: (texture: Phaser.Textures.Texture) => { name: string; cut: SheetCut; entry?: object }[],
): boolean {
    const limit = textureLimit(scene);
    if (limit === Infinity) return true;
    const texture = scene.textures.get(key);
    const source = texture.getSourceImage() as HTMLImageElement | HTMLCanvasElement;
    // It fits, or another caller has folded it already.
    if (source.width <= limit && source.height <= limit) return true;

    const from = framesOf(texture);
    const folded = foldAtlasImage(source, from.map(({ cut }) => cut), limit);
    if (!folded) return false;
    const frames = Object.fromEntries(from.map(({ name, entry }, i) => [name, { ...entry, frame: folded.fold.cuts[i] }]));
    scene.textures.remove(key);
    // Phaser's types ask for an image; a canvas is a texture source like any other.
    return !!scene.textures.addAtlasJSONHash(key, folded.canvas as unknown as HTMLImageElement, { frames });
}

/** The part of a three.js `WebGLRenderer` that `fitSheetToGpu` asks; a headless spec's has no capabilities. */
export interface TextureLimited {
    readonly capabilities?: { readonly maxTextureSize?: number };
}

/**
 * The picture a three.js view uploads for `sheet`: itself when `renderer`
 * takes it, else its folded copy, with every rectangle in `frames` moved to
 * match. Without this three.js shrinks the whole sheet to the limit, which
 * blurs pixel art. That is also what happens to a sheet that does not fold.
 */
export function fitSheetToGpu<S extends { readonly width: number; readonly height: number }>(
    sheet: S,
    frames: Map<string, SheetCut>,
    renderer: TextureLimited | undefined,
): S | HTMLCanvasElement {
    const limit = renderer?.capabilities?.maxTextureSize ?? Infinity;
    if (sheet.width <= limit && sheet.height <= limit) return sheet;
    const folded = foldAtlasImage(sheet as S & CanvasImageSource, [...frames.values()], limit);
    if (!folded) return sheet;
    [...frames.keys()].forEach((key, i) => frames.set(key, folded.fold.cuts[i]));
    return folded.canvas;
}
