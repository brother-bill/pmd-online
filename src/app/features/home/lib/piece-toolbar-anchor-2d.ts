import { inkRowsOf } from '../../../shared/lib/canvas-text/ink-bounds';

/** A box: x, y, width and height (a camera's world view, its viewport, a client rect). */
export interface Box2d {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/**
 * A point in the 2D room's world to CLIENT px (#4474 part 3): where the
 * piece toolbar stands over the 2D room, the way the 3D views project the
 * piece's top. The camera's world view maps onto its viewport (game px),
 * and the game's size onto the canvas's on-page box, whatever the scale
 * mode and the render scale made of it.
 *
 * Null when the point is outside what the camera shows, or any box is
 * empty: a bar for a piece off screen would be clamped somewhere it is not.
 */
export function roomPointToClient(
    world: { readonly x: number; readonly y: number },
    view: Box2d,
    viewport: Box2d,
    game: { readonly width: number; readonly height: number },
    canvas: Box2d,
): { x: number; y: number } | null {
    if (view.width <= 0 || view.height <= 0 || game.width <= 0 || game.height <= 0 || canvas.width <= 0 || canvas.height <= 0) {
        return null;
    }
    const fx = (world.x - view.x) / view.width;
    const fy = (world.y - view.y) / view.height;
    if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return null;
    const gx = viewport.x + fx * viewport.width;
    const gy = viewport.y + fy * viewport.height;
    return {
        x: Math.round(canvas.x + (gx * canvas.width) / game.width),
        y: Math.round(canvas.y + (gy * canvas.height) / game.height),
    };
}

/** A box in the 2D room's world, or on the page: its edges. */
export interface Edges2d {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

/**
 * A box in the 2D room's world to CLIENT px: the piece toolbar's anchor
 * over the 2D room, the piece's (the cursor's outline and its label) whole
 * box, as the 3D views publish the piece's projected box, so the bar
 * centres on it, stands above its top and flips below its base. The same
 * mapping as `roomPointToClient`, edge by edge.
 *
 * A box partly off camera keeps its edges past the canvas (the bar clamps
 * itself inside its box); null when none of it is on camera, or any box is
 * empty.
 */
export function roomBoxToClient(
    world: Edges2d,
    view: Box2d,
    viewport: Box2d,
    game: { readonly width: number; readonly height: number },
    canvas: Box2d,
): Edges2d | null {
    if (view.width <= 0 || view.height <= 0 || game.width <= 0 || game.height <= 0 || canvas.width <= 0 || canvas.height <= 0) {
        return null;
    }
    if (world.right < view.x || world.left > view.x + view.width || world.bottom < view.y || world.top > view.y + view.height) {
        return null;
    }
    const x = (wx: number) =>
        Math.round(canvas.x + ((viewport.x + ((wx - view.x) / view.width) * viewport.width) * canvas.width) / game.width);
    const y = (wy: number) =>
        Math.round(canvas.y + ((viewport.y + ((wy - view.y) / view.height) * viewport.height) * canvas.height) / game.height);
    return { left: x(world.left), top: y(world.top), right: x(world.right), bottom: y(world.bottom) };
}

/** The smallest box holding every one of `boxes` (absent ones skipped); null with none. */
export function unionEdges2d(...boxes: readonly (Edges2d | null | undefined)[]): Edges2d | null {
    let out: Edges2d | null = null;
    for (const box of boxes) {
        if (!box) continue;
        out = out
            ? { left: Math.min(out.left, box.left), top: Math.min(out.top, box.top), right: Math.max(out.right, box.right), bottom: Math.max(out.bottom, box.bottom) }
            : box;
    }
    return out;
}

/** Rows of a picture holding ink, top and one past the bottom, out of `height` (`InkRows`, in the picture's own px). */
export interface OpaqueRows {
    readonly top: number;
    readonly bottom: number;
    readonly height: number;
}

/**
 * A piece picture's drawn box trimmed to its opaque rows: `bounds` is the
 * picture as displayed (its whole frame, transparent margin included) and
 * `rows` where in that frame the art is. A picture whose top third is
 * empty canvas (the driftwood table's turnaround) stands the bar on the
 * table, not on the empty canvas. Untrimmed when `rows` is null (an
 * unreadable texture) or empty.
 */
export function opaqueEdges2d(bounds: Edges2d, rows: OpaqueRows | null): Edges2d {
    if (!rows || rows.height <= 0 || rows.bottom <= rows.top) return bounds;
    const h = bounds.bottom - bounds.top;
    return {
        left: bounds.left,
        right: bounds.right,
        top: bounds.top + (rows.top / rows.height) * h,
        bottom: bounds.top + (rows.bottom / rows.height) * h,
    };
}

/** What `frameOpaqueRows` reads of a Phaser frame: its source image, its cut and its trim. */
export interface OpaqueFrameLike {
    readonly source: { readonly image: unknown };
    readonly cutX: number;
    readonly cutY: number;
    readonly cutWidth: number;
    readonly cutHeight: number;
    readonly realHeight: number;
    readonly trimmed: boolean;
    readonly data?: { readonly spriteSourceSize?: { readonly y?: number } };
}

/** A texel counts as the piece from this alpha up: the 3D cards' alpha test (`PIECE_ALPHA_TEST`, 0.5) is the same line. */
export const OPAQUE_ALPHA_THRESHOLD = 128;

const opaqueRowsCache = new WeakMap<object, OpaqueRows | null>();

/**
 * Where a Phaser frame's art is, top to bottom, in its REAL height (an
 * atlas-trimmed frame's own offset added back), read once off its source
 * image and cached on the frame. Null when the image cannot be read (no
 * 2D context, as under jsdom, or a canvas the browser will not read back),
 * and the caller keeps the whole picture.
 */
export function frameOpaqueRows(frame: OpaqueFrameLike, doc: Document = document): OpaqueRows | null {
    if (opaqueRowsCache.has(frame)) return opaqueRowsCache.get(frame) ?? null;
    let rows: OpaqueRows | null = null;
    try {
        const image = frame.source.image as CanvasImageSource | null;
        const w = Math.round(frame.cutWidth);
        const h = Math.round(frame.cutHeight);
        const context = image && w > 0 && h > 0 ? doc.createElement('canvas').getContext('2d', { willReadFrequently: true }) : null;
        if (context && image) {
            context.canvas.width = w;
            context.canvas.height = h;
            context.drawImage(image, frame.cutX, frame.cutY, w, h, 0, 0, w, h);
            const ink = inkRowsOf(context.getImageData(0, 0, w, h).data, w, h, OPAQUE_ALPHA_THRESHOLD);
            const offset = frame.trimmed ? frame.data?.spriteSourceSize?.y ?? 0 : 0;
            const height = frame.trimmed ? frame.realHeight : h;
            if (ink) rows = { top: ink.top + offset, bottom: ink.bottom + offset, height };
        }
    } catch {
        rows = null;
    }
    opaqueRowsCache.set(frame, rows);
    return rows;
}

/**
 * A placed piece's sprite as drawn, world px: its bounds (origin, display
 * size and sway applied) trimmed to its frame's opaque rows.
 */
export function pieceArtEdges(sprite: {
    getBounds(): { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
    readonly frame: OpaqueFrameLike;
}): Edges2d {
    const bounds = sprite.getBounds();
    return opaqueEdges2d({ left: bounds.left, top: bounds.top, right: bounds.right, bottom: bounds.bottom }, frameOpaqueRows(sprite.frame));
}

/**
 * What the 2D room's piece toolbar stands on, world px:
 *
 * - over a placed piece with its art drawn (`art`, `pieceArtEdges`), the
 *   art: the bar centres on it and stands just over its opaque top, never
 *   over the cursor's floor outline behind a low piece. The outline's base
 *   still counts below, so a flipped bar never covers it;
 * - otherwise (carrying, or a piece whose art is not in) the outline, and
 *   the words drawn over it (`words`: "fits" / "blocked"), which the bar
 *   must not cover.
 */
export function pieceToolbarBox2d(outline: Edges2d, art: Edges2d | null, words: Edges2d | null): Edges2d {
    if (art) return { left: art.left, top: art.top, right: art.right, bottom: Math.max(art.bottom, outline.bottom) };
    return unionEdges2d(outline, words) ?? outline;
}
