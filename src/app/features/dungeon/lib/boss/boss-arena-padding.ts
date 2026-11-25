/**
 * The soft padding round a boss arena's painting: what shows past the art's
 * edge when something has to show there (the Specs' zoom-out, a boss scene
 * pulled back to hold its cast). Owner 2026-11-23: "if we really needed some
 * extra padding, make it subtle and dont use hard edged tiles".
 *
 * It is the painting's own edge, smeared outward: the art averaged down to
 * `paddingCellPx` cells, each edge cell repeated outward (clamp to edge),
 * box-blurred three times, then darkened with distance from the painting
 * until it is black — the camera's background — `paddingFadePx` out. Drawn
 * LINEAR-filtered behind the painting, so it has no edge of its own: past it
 * is the same black it fades into.
 *
 * The pixel work is `arenaPaddingPixels`, pure and unit-tested; the backdrop
 * reads the painting's pixels (CORS, `readAmbiencePixels`) and mounts the
 * result as a canvas texture (`mountArenaPadding`).
 */

import Phaser from 'phaser';
import type { GameObjects, Scene } from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { WorldRect } from '../../../../shared/lib/rendering/room-camera-bounds';

/** An RGBA buffer, `ImageData`'s shape. */
export interface RgbaPixels {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8ClampedArray | Uint8Array;
}

export interface ArenaPaddingTuning {
    /** Source px per padding texel. */
    paddingCellPx: number;
    /** Source px past the painting's edge at which the padding is black. */
    paddingFadePx: number;
    /** Box blur radius, in texels. */
    paddingBlurCells: number;
}

export interface ArenaPadding extends RgbaPixels {
    readonly data: Uint8ClampedArray;
    /** Texels of padding on each side of the painting's cells. */
    readonly marginCells: number;
}

/**
 * The padding texture: `marginCells` texels of fade on every side of the
 * painting's `ceil(width / cell)` x `ceil(height / cell)` cells. Opaque
 * everywhere; the outermost ring is (all but) black.
 */
export function arenaPaddingPixels(
    source: RgbaPixels,
    tuning: ArenaPaddingTuning = BALANCE.bossArenaFrame,
): ArenaPadding {
    const cell = Math.max(1, Math.round(tuning.paddingCellPx));
    const sw = Math.max(1, Math.ceil(source.width / cell));
    const sh = Math.max(1, Math.ceil(source.height / cell));
    const margin = Math.max(1, Math.ceil(tuning.paddingFadePx / cell));
    const ow = sw + margin * 2;
    const oh = sh + margin * 2;

    // 1. Average the painting into cells (alpha-weighted: a transparent
    //    source pixel adds no color).
    const small = new Float32Array(sw * sh * 3);
    const weight = new Float32Array(sw * sh);
    for (let y = 0; y < source.height; y++) {
        const cy = Math.floor(y / cell);
        for (let x = 0; x < source.width; x++) {
            const i = (y * source.width + x) * 4;
            const a = source.data[i + 3] / 255;
            if (a <= 0) continue;
            const c = cy * sw + Math.floor(x / cell);
            small[c * 3] += source.data[i] * a;
            small[c * 3 + 1] += source.data[i + 1] * a;
            small[c * 3 + 2] += source.data[i + 2] * a;
            weight[c] += a;
        }
    }
    for (let c = 0; c < sw * sh; c++) {
        const w = weight[c] || 1;
        small[c * 3] /= w;
        small[c * 3 + 1] /= w;
        small[c * 3 + 2] /= w;
    }

    // 2. Extend: every texel past the painting takes its nearest edge cell.
    let plane: Float32Array = new Float32Array(ow * oh * 3);
    for (let y = 0; y < oh; y++) {
        const sy = Math.min(sh - 1, Math.max(0, y - margin));
        for (let x = 0; x < ow; x++) {
            const sx = Math.min(sw - 1, Math.max(0, x - margin));
            const from = (sy * sw + sx) * 3;
            const to = (y * ow + x) * 3;
            plane[to] = small[from];
            plane[to + 1] = small[from + 1];
            plane[to + 2] = small[from + 2];
        }
    }

    // 3. Blur: three separable box passes, edges clamped.
    const radius = Math.max(0, Math.round(tuning.paddingBlurCells));
    if (radius > 0) {
        for (let pass = 0; pass < 3; pass++) {
            plane = boxBlur(plane, ow, oh, radius, true);
            plane = boxBlur(plane, ow, oh, radius, false);
        }
    }

    // 4. Fade to black with distance outside the painting's cells, eased so
    //    it starts at the edge's own color and lands on black with no step.
    const out = new Uint8ClampedArray(ow * oh * 4);
    for (let y = 0; y < oh; y++) {
        const py = y + 0.5;
        const dy = Math.max(margin - py, py - (margin + sh), 0);
        for (let x = 0; x < ow; x++) {
            const px = x + 0.5;
            const dx = Math.max(margin - px, px - (margin + sw), 0);
            const s = Math.min(1, Math.hypot(dx, dy) / margin);
            const k = (1 - s) * (1 - s);
            const from = (y * ow + x) * 3;
            const to = (y * ow + x) * 4;
            out[to] = plane[from] * k;
            out[to + 1] = plane[from + 1] * k;
            out[to + 2] = plane[from + 2] * k;
            out[to + 3] = 255;
        }
    }
    return { width: ow, height: oh, data: out, marginCells: margin };
}

function boxBlur(src: Float32Array, width: number, height: number, radius: number, horizontal: boolean): Float32Array {
    const dst = new Float32Array(src.length);
    const span = radius * 2 + 1;
    const lines = horizontal ? height : width;
    const length = horizontal ? width : height;
    const index = (line: number, at: number) => (horizontal ? line * width + at : at * width + line) * 3;
    for (let line = 0; line < lines; line++) {
        for (let at = 0; at < length; at++) {
            let r = 0, g = 0, b = 0;
            for (let k = -radius; k <= radius; k++) {
                const i = index(line, Math.min(length - 1, Math.max(0, at + k)));
                r += src[i];
                g += src[i + 1];
                b += src[i + 2];
            }
            const o = index(line, at);
            dst[o] = r / span;
            dst[o + 1] = g / span;
            dst[o + 2] = b / span;
        }
    }
    return dst;
}

/**
 * Put the padding behind the painting: a LINEAR-filtered canvas texture, one
 * texel per about `paddingCellPx` world px, its painting cells under `painted`.
 * Null when the canvas cannot be made (no 2D context: a headless spec).
 */
export function mountArenaPadding(
    scene: Scene,
    key: string,
    painted: WorldRect,
    padding: ArenaPadding,
    depth: number,
): GameObjects.Image | null {
    if (scene.textures.exists(key)) scene.textures.remove(key);
    const canvas = scene.textures.createCanvas(key, padding.width, padding.height);
    const context = canvas?.getContext();
    if (!canvas || !context) return null;
    const image = context.createImageData(padding.width, padding.height);
    image.data.set(padding.data);
    context.putImageData(image, 0, 0);
    canvas.refresh();
    canvas.setFilter(Phaser.Textures.FilterMode.LINEAR);
    // The painting's cells are stretched onto the painting exactly (its size
    // need not be a whole number of cells), so the fade starts at its edge.
    const scaleX = painted.width / (padding.width - padding.marginCells * 2);
    const scaleY = painted.height / (padding.height - padding.marginCells * 2);
    return scene.add
        .image(painted.x - padding.marginCells * scaleX, painted.y - padding.marginCells * scaleY, key)
        .setOrigin(0)
        .setScale(scaleX, scaleY)
        .setDepth(depth)
        .setName('boss painting padding');
}
