/**
 * What can turn an effect sheet into a box on the screen, for
 * `audit-move-vfx.ts`: read off the manifest row, the atlas and the pixels.
 * Pure, so `move-vfx-sheets.spec.ts` can plant each fault.
 */
import { foldSheet, MIN_GPU_TEXTURE_PX, sheetExceeds, type FoldableSheet } from '../src/app/shared/lib/rendering/fold-sheet';
import { sheetFrameName } from '../src/app/shared/lib/rendering/sheet-manifest';

/** The texture limit many phones report: a sheet over it needs folding there. */
export const PHONE_TEXTURE_PX = 4096;

/** A frame at least this opaque is a filled box. The fullest real one is 0.89. */
export const BOX_OPAQUE_SHARE = 0.95;

/** A decoded picture: RGBA, eight bits a channel (`pngjs`). */
export interface Pixels {
    readonly width: number;
    readonly height: number;
    readonly data: ArrayLike<number>;
}

type Rect = { x: number; y: number; w: number; h: number };
/** An atlas JSON's frames, keyed by name. */
export type AtlasFrames = Readonly<Record<string, { frame: Rect } | undefined>>;

/** Opaque pixels over all pixels of one frame. */
export function opaqueShare(pixels: Pixels, frame: Rect): number {
    let opaque = 0;
    for (let y = frame.y; y < frame.y + frame.h; y++) {
        for (let x = frame.x; x < frame.x + frame.w; x++) {
            if (pixels.data[(y * pixels.width + x) * 4 + 3] > 200) opaque++;
        }
    }
    return opaque / (frame.w * frame.h);
}

/** Whether a phone's GPU refuses the sheet as it ships, so the loader folds it. */
export function needsFolding(sheet: FoldableSheet): boolean {
    return sheetExceeds(sheet, PHONE_TEXTURE_PX);
}

/** Every reason this sheet would draw a box, one line each. Empty = it is clean. */
export function boxFaults(sheet: FoldableSheet, frames: AtlasFrames, pixels: Pixels): string[] {
    const { frame_width: w, frame_height: h } = sheet;
    const width = w * sheet.frames_per_row;
    const height = h * sheet.rows;
    if (pixels.width !== width || pixels.height !== height) {
        return [`the picture is ${pixels.width}x${pixels.height}, its frames need ${width}x${height}`];
    }
    const faults: string[] = [];
    if (sheetExceeds(sheet, MIN_GPU_TEXTURE_PX) && !foldSheet(sheet, MIN_GPU_TEXTURE_PX)) {
        faults.push(`${width}x${height} does not fold into ${MIN_GPU_TEXTURE_PX}px, so a small GPU cannot draw it`);
    }
    for (let row = 0; row < sheet.rows; row++) {
        for (let col = 0; col < sheet.frames_per_row; col++) {
            const name = sheetFrameName(sheet.key, row, col);
            const at = frames[name]?.frame;
            if (!at || at.x !== col * w || at.y !== row * h || at.w !== w || at.h !== h) {
                faults.push(`the atlas puts frame ${name} at ${at ? `${at.x},${at.y} ${at.w}x${at.h}` : 'nowhere'}`);
                continue;
            }
            const share = opaqueShare(pixels, at);
            if (share >= BOX_OPAQUE_SHARE) faults.push(`frame ${name} is ${Math.round(share * 100)}% opaque: a filled box`);
        }
    }
    return faults;
}
