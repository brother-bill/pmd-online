import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { clamp01 } from '../util/clamp';

/**
 * Plants that sway one by one (owner 2026-10-23, square v5: "it's like they
 * just took the top section of the plants and just translated them left to
 * right. each flower isn't moving in its own way").
 *
 * What v4 did wrong was in its sheets, not its player: the r4 exporter drew a
 * bed's frames by shifting every row above a cut line by the same ±1 px, so
 * a whole bed's top slid as one block, in step. v5's art cuts each plant out
 * on its own (`plants` in the contract, with its base as `pivot`), and this
 * file moves each one by itself:
 *
 *  - its own period, amplitude and phase, drawn from its seed;
 *  - a shear, not a slide: a row's offset grows with its height over the
 *    pivot (`shearOffset`), so the tip moves most and the base never moves;
 *  - a gust: a slow front crossing the map west to east (`gustAt`), so
 *    neighbours lean in sequence as it passes rather than all at once;
 *  - a bush a walker brushes rustles (`rustleShift`), a short decaying shake.
 *
 * Why baked shear frames and not a shader or a mesh: a wind shader is a
 * WebGL-only filter pass per object (a framebuffer each, ~170 of them) and a
 * mesh/rope deform resamples the sprite, which smears pixel art between
 * texels. A whole-pixel shear baked once per plant into `2·maxShift + 1`
 * frames is pixel-exact by construction, identical on Canvas and WebGL, and
 * costs a `setFrame` when a plant's offset changes. Reduced motion holds
 * every plant on its rest frame.
 *
 * Phaser-free: a spec pins every number. Two drawers: the square's
 * plants (`features/town/lib/ambient/plant-sway-layer.ts`) and the home
 * garden's stage-strip beds (`features/home/lib/flower-strip-sway.ts`).
 */

export type PlantSwayKind = 'flower' | 'bush' | 'tuft';

export interface PlantMotion {
    readonly periodMs: number;
    readonly amplitudePx: number;
    /** Radians. */
    readonly phase: number;
}

const tuning = () => BALANCE.plantSway;

/** A plant's own motion, from its seed and kind: the same on every client. */
export function plantMotion(kind: PlantSwayKind, seed: number): PlantMotion {
    const ranges = tuning()[kind];
    const draw = mulberry32((seed ^ 0x6a09e667) >>> 0);
    const periodMs = ranges.periodMs.min + (ranges.periodMs.max - ranges.periodMs.min) * draw();
    const amplitudePx = ranges.amplitudePx.min + (ranges.amplitudePx.max - ranges.amplitudePx.min) * draw();
    return { periodMs, amplitudePx, phase: draw() * Math.PI * 2 };
}

/**
 * How much of a gust is on world column `x` at `timeMs`, 0..1. One front
 * every `everyMs`, starting a width west of the map and moving east at
 * `speedPxPerS`; a raised cosine `widthPx` wide, so it eases on and off.
 */
export function gustAt(x: number, timeMs: number): number {
    const { everyMs, speedPxPerS, widthPx } = tuning().gust;
    const into = ((timeMs % everyMs) + everyMs) % everyMs;
    const front = (into / 1000) * speedPxPerS - widthPx;
    const d = Math.abs(x - front) / widthPx;
    return d >= 1 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * d);
}

/**
 * A walker's rustle, `elapsedMs` after it started: a sine over `cycles`
 * swings decaying to rest at `ms`. 0 before and after.
 */
export function rustleShift(elapsedMs: number): number {
    const { ms, cycles, amplitudePx } = tuning().rustle;
    if (!(elapsedMs >= 0) || elapsedMs >= ms) return 0;
    const into = elapsedMs / ms;
    return amplitudePx * (1 - into) * Math.sin(into * cycles * Math.PI * 2);
}

/**
 * The plant's tip offset now, in whole px, east positive, held to
 * ±`maxShiftPx`: its own sway, plus the gust over its column, plus a rustle.
 * 0 under reduced motion, whatever else is going on.
 */
export function plantShift(
    motion: PlantMotion,
    x: number,
    timeMs: number,
    reducedMotion: boolean,
    rustleElapsedMs?: number,
): number {
    if (reducedMotion) return 0;
    const t = tuning();
    const own = motion.amplitudePx * Math.sin((2 * Math.PI * timeMs) / motion.periodMs + motion.phase);
    const gust = t.gust.extraPx * gustAt(x, timeMs);
    const rustle = rustleElapsedMs === undefined ? 0 : rustleShift(rustleElapsedMs);
    const shift = Math.round(own + gust + rustle);
    return Math.max(-t.maxShiftPx, Math.min(t.maxShiftPx, shift)) || 0;
}

/**
 * How far row `row` (0 = the sheet's top) moves when the tip moves `tip` px:
 * nothing at or under the pivot, the whole `tip` at the top, and between
 * them by height over the pivot to `heightPower`. Whole px.
 */
export function shearOffset(row: number, pivotY: number, tip: number): number {
    if (!(pivotY > 0) || row >= pivotY) return 0;
    const weight = clamp01((pivotY - row) / pivotY) ** tuning().heightPower;
    return Math.round(tip * weight) || 0;
}

/** Frame index for a tip offset, and back: frames run -max..+max. */
export function shearFrameIndex(shift: number, maxShift = tuning().maxShiftPx): number {
    return Math.max(-maxShift, Math.min(maxShift, Math.round(shift))) + maxShift;
}

export interface ShearSheet {
    /** One frame's width: the plant's own plus `maxShift` each side. */
    readonly frameWidth: number;
    readonly height: number;
    readonly frames: number;
    /** RGBA, `frames` frames side by side. */
    readonly pixels: Uint8ClampedArray;
}

/**
 * Bake a plant's shear frames from its RGBA pixels (`w × h`): frame `i` is
 * the plant with its tip at `i - maxShift` px, each row moved by
 * `shearOffset`. Rows are moved whole, never resampled, so every frame is
 * the plant's own pixels; the rest frame (`maxShift`) is the sheet exactly.
 */
export function bakeShearFrames(
    pixels: Uint8ClampedArray,
    w: number,
    h: number,
    pivotY: number,
    maxShift = tuning().maxShiftPx,
): ShearSheet {
    const frames = maxShift * 2 + 1;
    const frameWidth = w + maxShift * 2;
    const sheetWidth = frameWidth * frames;
    const out = new Uint8ClampedArray(sheetWidth * h * 4);
    for (let frame = 0; frame < frames; frame++) {
        const tip = frame - maxShift;
        for (let y = 0; y < h; y++) {
            const dx = shearOffset(y, pivotY, tip);
            const rowStart = (y * w) * 4;
            const dest = (y * sheetWidth + frame * frameWidth + maxShift + dx) * 4;
            out.set(pixels.subarray(rowStart, rowStart + w * 4), dest);
        }
    }
    return { frameWidth, height: h, frames, pixels: out };
}

/** One baked sheet's place on a shared canvas (`packShearSheets`). */
export interface ShearCell {
    readonly x: number;
    readonly y: number;
}

/**
 * Where each plant's baked sheet sits on ONE shared canvas: shelves `width`
 * px wide, tallest first, each sheet `pad` px clear of its neighbours (its
 * top and bottom rows are repeated into that pad when drawn, the way a lone
 * texture clamps at its edge). `w` is a whole baked sheet's width (every
 * frame). A sheet wider than `width` widens the canvas.
 */
export function packShearSheets(
    sheets: readonly { readonly id: string; readonly w: number; readonly h: number }[],
    width: number,
    pad = 1,
): { readonly cells: ReadonlyMap<string, ShearCell>; readonly width: number; readonly height: number } {
    const canvasWidth = Math.max(width, ...sheets.map(sheet => sheet.w + 2 * pad));
    const order = [...sheets].sort((a, b) => b.h - a.h || b.w - a.w || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const cells = new Map<string, ShearCell>();
    let x = 0;
    let y = 0;
    let rowH = 0;
    for (const sheet of order) {
        const cellW = sheet.w + 2 * pad;
        const cellH = sheet.h + 2 * pad;
        if (x + cellW > canvasWidth) {
            y += rowH;
            x = 0;
            rowH = 0;
        }
        cells.set(sheet.id, { x: x + pad, y: y + pad });
        x += cellW;
        rowH = Math.max(rowH, cellH);
    }
    return { cells, width: canvasWidth, height: Math.max(1, y + rowH) };
}
