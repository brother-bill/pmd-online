import { isCanvasRenderer, type RendererHolder } from './canvas-renderer';

/**
 * A four-corner gradient rectangle that works on both renderers.
 *
 * On WebGL this is exactly `fillGradientStyle` + `fillRect`, the calls every
 * site made before. On Canvas it is a grid of flat bands instead: Phaser
 * 4.2.1's `GraphicsCanvasRenderer` steps over only five of the eight values
 * `fillGradientStyle` pushes, so the three colors after them are read as
 * commands (a stray `ARC`, a `FILL_RECT`...) and the fill that follows takes
 * whatever fill style was set before. Each band is the bilinear blend of the
 * corners at its middle, and bands meet on whole pixels so no seam of the
 * clear color shows between them.
 */

/** Corners in `fillGradientStyle`'s order: top left, top right, bottom left, bottom right. */
export type Corners = readonly [number, number, number, number];

export interface GradientRect {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

/** One flat band of the Canvas stand-in. */
export interface GradientCell extends GradientRect {
    readonly color: number;
    readonly alpha: number;
}

/** Bands along an axis whose corners differ (one along an axis that does not). */
export const GRADIENT_BANDS = 16;

/** The flat cells that stand in for a gradient on Canvas (pure, for the spec). */
export function gradientCells(rect: GradientRect, colors: Corners, alphas: Corners, bands = GRADIENT_BANDS): GradientCell[] {
    if (rect.w <= 0 || rect.h <= 0) return [];
    const [tl, tr, bl, br] = colors;
    const [atl, atr, abl, abr] = alphas;
    const varies = (a: number, b: number) => a !== b;
    const acrossX = varies(tl, tr) || varies(bl, br) || varies(atl, atr) || varies(abl, abr);
    const acrossY = varies(tl, bl) || varies(tr, br) || varies(atl, abl) || varies(atr, abr);
    const cols = acrossX ? Math.max(1, Math.min(bands, Math.round(rect.w))) : 1;
    const rows = acrossY ? Math.max(1, Math.min(bands, Math.round(rect.h))) : 1;
    // Whole-pixel edges, so neighbors share a boundary and leave no gap.
    const edge = (start: number, size: number, n: number, i: number) => (i === n ? start + size : Math.round(start + (size * i) / n));
    const out: GradientCell[] = [];
    for (let r = 0; r < rows; r++) {
        const y0 = edge(rect.y, rect.h, rows, r);
        const y1 = edge(rect.y, rect.h, rows, r + 1);
        if (y1 <= y0) continue;
        const v = rows === 1 ? 0.5 : (r + 0.5) / rows;
        for (let c = 0; c < cols; c++) {
            const x0 = edge(rect.x, rect.w, cols, c);
            const x1 = edge(rect.x, rect.w, cols, c + 1);
            if (x1 <= x0) continue;
            const u = cols === 1 ? 0.5 : (c + 0.5) / cols;
            out.push({
                x: x0,
                y: y0,
                w: x1 - x0,
                h: y1 - y0,
                color: blendColor(tl, tr, bl, br, u, v),
                alpha: lerp(lerp(atl, atr, u), lerp(abl, abr, u), v),
            });
        }
    }
    return out;
}

/** The slice of `Phaser.GameObjects.Graphics` this draws with. */
export interface GradientGraphics {
    fillGradientStyle(tl: number, tr: number, bl: number, br: number, atl?: number, atr?: number, abl?: number, abr?: number): unknown;
    fillStyle(color: number, alpha?: number): unknown;
    fillRect(x: number, y: number, w: number, h: number): unknown;
}

/**
 * Fill `rect` with a corner gradient: the real one on WebGL, flat bands on
 * Canvas (`renderer` is the scene, game or renderer to ask). `alphas` may be
 * one number for all four corners, as `fillGradientStyle` takes it.
 */
export function fillGradientRect(
    graphics: GradientGraphics,
    renderer: RendererHolder,
    rect: GradientRect,
    colors: Corners,
    alphas: Corners | number = 1,
): void {
    const a: Corners = typeof alphas === 'number' ? [alphas, alphas, alphas, alphas] : alphas;
    if (!isCanvasRenderer(renderer)) {
        graphics.fillGradientStyle(colors[0], colors[1], colors[2], colors[3], a[0], a[1], a[2], a[3]);
        graphics.fillRect(rect.x, rect.y, rect.w, rect.h);
        return;
    }
    for (const cell of gradientCells(rect, colors, a)) {
        if (cell.alpha <= 0) continue;
        graphics.fillStyle(cell.color, cell.alpha);
        graphics.fillRect(cell.x, cell.y, cell.w, cell.h);
    }
}

function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

function blendColor(tl: number, tr: number, bl: number, br: number, u: number, v: number): number {
    const channel = (shift: number) => {
        const at = (c: number) => (c >> shift) & 0xff;
        return Math.round(lerp(lerp(at(tl), at(tr), u), lerp(at(bl), at(br), u), v)) & 0xff;
    };
    return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}
