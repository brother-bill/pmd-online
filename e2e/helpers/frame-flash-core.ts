/**
 * The judgment behind `frame-flash.ts`'s recorder, with no browser: how
 * bright one recorded frame is, and whether a run of frames ever lit up
 * again after it had gone black. Pure, so `src/testing/frame-flash.spec.ts`
 * drives it in the unit suite (automated agent jobs cannot run Playwright).
 *
 * The fault it is for (owner playtest 2026-11-21): leaving the camp by the
 * road home faded to black, showed the camp in full for one frame, and went
 * black again before the square came up.
 */

/** An 8-bit RGBA picture, row-major (`decodePng`'s shape). */
export interface RgbaPicture {
    readonly width: number;
    readonly height: number;
    readonly rgba: Uint8Array;
}

/** A box on a picture, as shares of its width and height (0 to 1). */
export interface ShareBox {
    readonly x0: number;
    readonly y0: number;
    readonly x1: number;
    readonly y1: number;
}

/** One recorded frame: when it was drawn (epoch ms) and its `brightShare`. */
export interface FrameSample {
    readonly at: number;
    readonly bright: number;
}

/** The thresholds a run of frames is judged by. */
export interface FlashLimits {
    /** A pixel at or over this luminance (0 to 255) counts as lit. */
    readonly lumaFloor: number;
    /** A frame with less than this share of lit pixels is black. */
    readonly darkShare: number;
    /** A frame with more than this share of lit pixels shows a picture. */
    readonly brightShare: number;
}

/**
 * Lit means about a fifth of full white: the night camp's darkest painted
 * ground still clears it, and a fade's black never does. A frame is black
 * under 2% lit (room for a stray glyph or chip over the black), and a
 * picture over 25%: the camp in full lit nearly all of the sampled box.
 */
export const FLASH_LIMITS: FlashLimits = { lumaFloor: 48, darkShare: 0.02, brightShare: 0.25 };

/**
 * The share (0 to 1) of pixels in `box` whose Rec. 709 luminance is at or
 * over `lumaFloor`. An empty box is 0.
 */
export function brightShare(picture: RgbaPicture, box: ShareBox, lumaFloor = FLASH_LIMITS.lumaFloor): number {
    const x0 = Math.max(0, Math.floor(box.x0 * picture.width));
    const x1 = Math.min(picture.width, Math.ceil(box.x1 * picture.width));
    const y0 = Math.max(0, Math.floor(box.y0 * picture.height));
    const y1 = Math.min(picture.height, Math.ceil(box.y1 * picture.height));
    let lit = 0;
    let total = 0;
    for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
            const at = (y * picture.width + x) * 4;
            const luma = 0.2126 * picture.rgba[at] + 0.7152 * picture.rgba[at + 1] + 0.0722 * picture.rgba[at + 2];
            if (luma >= lumaFloor) lit++;
            total++;
        }
    }
    return total ? lit / total : 0;
}

/** What `flashAfterDark` found, as indexes into the samples it was given. */
export interface FlashVerdict {
    /** The first black frame, or null if the run never went black. */
    readonly firstDark: number | null;
    /** The first frame after `firstDark` that showed a picture, or null: none did. */
    readonly flash: number | null;
}

/**
 * Walk the samples in order: the first black frame, then the first frame
 * after it bright enough to be a picture. A run that fades out and stays
 * black has no flash.
 */
export function flashAfterDark(samples: readonly FrameSample[], limits: FlashLimits = FLASH_LIMITS): FlashVerdict {
    let firstDark: number | null = null;
    for (let i = 0; i < samples.length; i++) {
        const bright = samples[i].bright;
        if (firstDark === null) {
            if (bright < limits.darkShare) firstDark = i;
            continue;
        }
        if (bright > limits.brightShare) return { firstDark, flash: i };
    }
    return { firstDark, flash: null };
}
