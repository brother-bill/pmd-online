/**
 * Repack an atlas's frames to their opaque boxes (doc 94 §6.1): the layout
 * a spotted Spinda's painted copy is written in (`spotted-atlas.ts`). Pure:
 * RGBA pixels in, a layout and packed pixels out.
 *
 * SpriteCollab's Anim atlases are untrimmed grids, and most of each cell is
 * transparent: Spinda's dungeon set is 6.54 MB of RGBA, of which its frames'
 * opaque boxes are 1.09 MB. A frame here keeps only that box, and the caller
 * registers it as a trimmed frame (its `sourceSize` the stock frame's, its
 * `spriteSourceSize` where the box sat), so it draws exactly as before.
 */

/** A rectangle in an atlas's pixels. */
export interface AtlasRect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** Where one frame went: its opaque box in the source pixels, and that box's top-left in the packed pixels. */
export interface PackedFrame {
    /** The opaque box in the source pixels; a frame that draws nothing keeps a 1×1 box at its cut's corner. */
    box: AtlasRect;
    /** True when the frame draws nothing: its packed pixel stays transparent. */
    empty: boolean;
    x: number;
    y: number;
}

export interface RepackedLayout {
    width: number;
    height: number;
    /** One per input rect, in the same order. */
    frames: PackedFrame[];
}

/**
 * Transparent px between two packed boxes. Every stock cell has a transparent
 * margin round its drawing, so a sample a hair outside a frame read nothing;
 * a gutter keeps that true when boxes sit side by side. On the real dungeon
 * set it costs 8% (1.23 MB packed against 1.14 MB with none).
 */
export const REPACK_GUTTER = 1;

/** Widths tried, as multiples of the square root of the boxes' area: the packing keeps the smallest. */
const WIDTH_STEPS = Array.from({ length: 29 }, (_, k) => 0.6 + k * 0.05);

/** The box `rect`'s opaque pixels fill, in the pixels' own coordinates; null when every pixel in it is transparent. */
export function opaqueBox(pixels: ArrayLike<number>, width: number, rect: AtlasRect): AtlasRect | null {
    const height = Math.floor(pixels.length / 4 / width);
    const rx0 = Math.max(0, rect.x);
    const ry0 = Math.max(0, rect.y);
    const rx1 = Math.min(width, rect.x + rect.w);
    const ry1 = Math.min(height, rect.y + rect.h);
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -1;
    let y1 = -1;
    for (let y = ry0; y < ry1; y++) {
        const row = y * width;
        for (let x = rx0; x < rx1; x++) {
            if (!pixels[(row + x) * 4 + 3]) continue;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            y1 = y;
        }
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * Shelf-pack `sizes`: tallest first, left to right, a new shelf when the row
 * is full, `gutter` px between neighbors. Several widths are tried and the
 * smallest area kept (a few dozen frames: microseconds).
 */
export function packBoxes(
    sizes: readonly { w: number; h: number }[],
    gutter = REPACK_GUTTER,
): { width: number; height: number; at: { x: number; y: number }[] } {
    if (!sizes.length) return { width: 1, height: 1, at: [] };
    const order = sizes.map((_, i) => i).sort((a, b) => sizes[b].h - sizes[a].h || sizes[b].w - sizes[a].w || a - b);
    let area = 0;
    let widest = 0;
    for (const s of sizes) {
        area += (s.w + gutter) * (s.h + gutter);
        widest = Math.max(widest, s.w);
    }
    let best: { width: number; height: number; at: { x: number; y: number }[] } | null = null;
    for (const step of WIDTH_STEPS) {
        const limit = Math.max(widest, Math.ceil(Math.sqrt(area) * step));
        const at: { x: number; y: number }[] = new Array(sizes.length);
        let x = 0;
        let y = 0;
        let shelf = 0;
        let width = 0;
        for (const i of order) {
            const { w, h } = sizes[i];
            if (x > 0 && x + w > limit) {
                y += shelf + gutter;
                x = 0;
                shelf = 0;
            }
            at[i] = { x, y };
            width = Math.max(width, x + w);
            x += w + gutter;
            shelf = Math.max(shelf, h);
        }
        const height = y + shelf;
        if (!best || width * height < best.width * best.height) best = { width, height, at };
    }
    return best!;
}

/** The layout `rects` (each frame's cut in the source pixels) repack to: each frame's opaque box, shelf-packed. */
export function repackLayout(pixels: ArrayLike<number>, width: number, rects: readonly AtlasRect[]): RepackedLayout {
    const boxes = rects.map(rect => {
        const box = opaqueBox(pixels, width, rect);
        return box ? { box, empty: false } : { box: { x: rect.x, y: rect.y, w: 1, h: 1 }, empty: true };
    });
    const packed = packBoxes(boxes.map(({ box }) => box));
    return {
        width: packed.width,
        height: packed.height,
        frames: boxes.map(({ box, empty }, i) => ({ box, empty, x: packed.at[i].x, y: packed.at[i].y })),
    };
}

/** Copy each frame's box from `pixels` (`width` wide) into `out`, the layout's packed RGBA (`layout.width` wide, zeroed). */
export function copyPacked(
    pixels: Uint8ClampedArray | Uint8Array,
    width: number,
    layout: RepackedLayout,
    out: Uint8ClampedArray | Uint8Array,
): void {
    for (const frame of layout.frames) {
        if (frame.empty) continue;
        const { box } = frame;
        for (let row = 0; row < box.h; row++) {
            const from = ((box.y + row) * width + box.x) * 4;
            out.set(pixels.subarray(from, from + box.w * 4), ((frame.y + row) * layout.width + frame.x) * 4);
        }
    }
}
