import type { FurnitureDef } from '../../config/furniture-registry';
import type { RgbaImage } from '../wardrobe/wardrobe-art';

type BoxViewRow = Pick<FurnitureDef, 'footprint' | 'art' | 'boxTop' | 'feet'>;

/** A box's cut and composed drawing, in display pixels (doc 58 §2.6). */
export function boxView(def: BoxViewRow, rot: number) {
    const w = def.art?.w ?? def.footprint.w * 16;
    const h = def.art?.h ?? def.footprint.h * 16;
    const top = def.boxTop!;
    const bottom = h - (def.feet ?? 0);
    const depth = def.footprint.h * 16;
    const odd = rot % 2 === 1;
    const width = odd ? depth : w;
    const topHeight = odd ? w * top / depth : top;
    return {
        w: width, h: topHeight + h - top,
        top: { x: 0, y: 0, w, h: top },
        front: { x: 0, y: top, w, h: bottom - top },
        topHeight, frontHeight: bottom - top,
        turn: rot % 4,
        // Scaling is applied after the exact quarter turn.
        scaleX: width / (odd ? top : w),
        scaleY: topHeight / (odd ? w : top),
        back: rot % 4 === 2,
    };
}

export function boxViewKey(id: string, rot: number): string {
    return `furniture-${id}-box-${rot}`;
}

/** A texel the GPU keeps under the pieces' `alphaTest` of 0.5. */
const OPAQUE_ALPHA = 128;

/** An opaque texel whose brightest channel is at most this is outline ink, never a body color. */
export const BOX_INK_MAX = 72;

/**
 * The darkest a generated side or back texel may be, as its brightest
 * channel. Shading a dark piece's body color can land near black, which
 * reads as a hole or a slab (the 2026-11-19 room: a dresser and a piano
 * whose backs were their own outline ink), so a shaded color is lifted to
 * this, keeping its hue.
 */
export const BOX_FACE_FLOOR = 64;

/** Sides are the edge colors shaded this much; the back, `BOX_BACK_SHADE`. */
export const BOX_SIDE_SHADE = 0.8;
export const BOX_BACK_SHADE = 0.65;

/** The back's one-pixel outline, along the silhouette. */
export const BOX_BACK_EDGE: readonly number[] = [99, 90, 99];

/** How far (source px) inside a side a row's outermost texel may stop and still meet it. */
const BOX_SIDE_REACH = 1;

/** One source row of a box's front strip. */
export interface BoxEdgeRow {
    /** The row's outermost opaque columns, inclusive. */
    readonly first: number;
    readonly last: number;
    /** The body color nearest each edge, unshaded: the first opaque texel inward that is not ink. */
    readonly left: readonly number[];
    readonly right: readonly number[];
}

/**
 * Where a box's front art really is inside its canvas. A drawing is often
 * narrower than its picture (the dresser's art stops six source px short of
 * its canvas's left edge), so the sides stand on the art's own edges, not
 * the canvas's, and the back is cut to the front's silhouette, or it shows
 * past the front as a slab.
 */
export interface BoxSilhouette {
    readonly width: number;
    readonly height: number;
    /** The source column the left side stands on (its left edge), and the right side's right edge (exclusive). */
    readonly left: number;
    readonly right: number;
    /** One per source row: null outside the front strip, or for a row with no opaque texel. */
    readonly rows: readonly (BoxEdgeRow | null)[];
}

function isOpaque(image: RgbaImage, x: number, y: number): boolean {
    return image.data[(y * image.width + x) * 4 + 3] >= OPAQUE_ALPHA;
}

function rgbAt(image: RgbaImage, x: number, y: number): number[] {
    const i = (y * image.width + x) * 4;
    return [image.data[i], image.data[i + 1], image.data[i + 2]];
}

function isInk(rgb: readonly number[]): boolean {
    return Math.max(rgb[0], rgb[1], rgb[2]) <= BOX_INK_MAX;
}

/** The front's modal opaque RGB; ties choose the first encountered pixel. */
export function boxFrontColor(
    image: RgbaImage, top: number, bottom: number,
    accept: (rgb: readonly number[]) => boolean = () => true,
): readonly number[] {
    const counts = new Map<number, number>();
    let best = 0;
    let count = 0;
    for (let y = Math.max(0, Math.floor(top)); y < Math.min(image.height, Math.ceil(bottom)); y++) {
        for (let x = 0; x < image.width; x++) {
            const i = (y * image.width + x) * 4;
            if (image.data[i + 3] < OPAQUE_ALPHA) continue;
            if (!accept([image.data[i], image.data[i + 1], image.data[i + 2]])) continue;
            const rgb = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
            counts.set(rgb, (counts.get(rgb) ?? 0) + 1);
        }
    }
    for (const [rgb, n] of counts) {
        if (n > count) { best = rgb; count = n; }
    }
    return [best >> 16, (best >> 8) & 255, best & 255];
}

/** A color shaded by `shade`, then lifted to `BOX_FACE_FLOOR` if that left it near black. */
export function shadeBoxFace(rgb: readonly number[], shade: number): number[] {
    const shaded = rgb.slice(0, 3).map(c => c * shade);
    const max = Math.max(...shaded);
    if (max <= 0) return [BOX_FACE_FLOOR, BOX_FACE_FLOOR, BOX_FACE_FLOOR];
    const lift = max >= BOX_FACE_FLOOR ? 1 : BOX_FACE_FLOOR / max;
    return shaded.map(c => Math.min(255, Math.round(c * lift)));
}

/** The lower median. */
function median(values: number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor((sorted.length - 1) / 2)];
}

/** The front strip's silhouette, its sides' columns and the body color at each edge of each row. */
export function boxSilhouette(image: RgbaImage, top: number, bottom: number): BoxSilhouette {
    const from = Math.max(0, Math.floor(top));
    const to = Math.min(image.height, Math.ceil(bottom));
    const found: { first: number; last: number; left: number[] | null; right: number[] | null }[] = [];
    const rowAt = new Map<number, number>();
    for (let y = from; y < to; y++) {
        let first = -1;
        let last = -1;
        for (let x = 0; x < image.width; x++) {
            if (!isOpaque(image, x, y)) continue;
            if (first < 0) first = x;
            last = x;
        }
        if (first < 0) continue;
        const middle = (first + last) / 2;
        let left: number[] | null = null;
        for (let x = first; x <= middle && !left; x++) {
            if (isOpaque(image, x, y) && !isInk(rgbAt(image, x, y))) left = rgbAt(image, x, y);
        }
        let right: number[] | null = null;
        for (let x = last; x >= middle && !right; x--) {
            if (isOpaque(image, x, y) && !isInk(rgbAt(image, x, y))) right = rgbAt(image, x, y);
        }
        rowAt.set(y, found.length);
        found.push({ first, last, left, right });
    }
    // A row that is all ink at an edge borrows the nearest row's color there,
    // then the other edge's, then the front's commonest body color.
    const body = boxFrontColor(image, top, bottom, rgb => !isInk(rgb));
    const anyBody = found.some(row => row.left || row.right);
    const fallback = anyBody ? body : boxFrontColor(image, top, bottom);
    const nearest = (index: number, side: 'left' | 'right'): number[] | null => {
        for (let d = 1; d < found.length; d++) {
            const above = found[index - d]?.[side];
            if (above) return above;
            const below = found[index + d]?.[side];
            if (below) return below;
        }
        return null;
    };
    const rows: (BoxEdgeRow | null)[] = Array.from({ length: image.height }, () => null);
    found.forEach((row, index) => {
        const left = row.left ?? nearest(index, 'left') ?? row.right ?? nearest(index, 'right') ?? [...fallback];
        const right = row.right ?? nearest(index, 'right') ?? row.left ?? nearest(index, 'left') ?? [...fallback];
        rows[from + index] = { first: row.first, last: row.last, left, right };
    });
    if (!found.length) return { width: image.width, height: image.height, left: 0, right: image.width, rows };
    return {
        width: image.width, height: image.height,
        left: median(found.map(row => row.first)),
        right: median(found.map(row => row.last)) + 1,
        rows,
    };
}

/**
 * One side of a box as a one-column strip in source rows: each row of the
 * front strip that reaches that side, in its edge color shaded
 * `BOX_SIDE_SHADE`; every other row (above the strip, a row the art does
 * not reach the side on, a fully transparent row) clear, so it does not draw.
 */
export function boxSide(silhouette: BoxSilhouette, side: 'left' | 'right'): RgbaImage {
    const data = new Uint8Array(silhouette.height * 4);
    silhouette.rows.forEach((row, y) => {
        if (!row) return;
        const reaches = side === 'left'
            ? row.first <= silhouette.left + BOX_SIDE_REACH
            : row.last + 1 >= silhouette.right - BOX_SIDE_REACH;
        if (reaches) data.set([...shadeBoxFace(side === 'left' ? row.left : row.right, BOX_SIDE_SHADE), 255], y * 4);
    });
    return { width: 1, height: silhouette.height, data };
}

/**
 * The back, seen from behind: the front strip's silhouette mirrored, in the
 * edge colors shaded `BOX_BACK_SHADE`, with a one-pixel `BOX_BACK_EDGE`
 * outline along that silhouette. Where the front is clear the back is too,
 * so it never shows past the front's art.
 */
export function boxBack(image: RgbaImage, top: number, bottom: number, silhouette = boxSilhouette(image, top, bottom)): RgbaImage {
    const width = image.width;
    const height = Math.max(1, Math.round(bottom - top));
    const sourceRow = (y: number) => Math.min(image.height - 1, Math.max(0, Math.floor(top + (y + 0.5) * (bottom - top) / height)));
    const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height &&
        isOpaque(image, width - 1 - x, sourceRow(y));
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
        const row = silhouette.rows[sourceRow(y)];
        for (let x = 0; x < width; x++) {
            if (!row || !solid(x, y)) continue;
            const edge = !solid(x - 1, y) || !solid(x + 1, y) || !solid(x, y - 1) || !solid(x, y + 1);
            const front = width - 1 - x;
            const nearer = front - row.first <= row.last - front ? row.left : row.right;
            data.set([...(edge ? BOX_BACK_EDGE : shadeBoxFace(nearer, BOX_BACK_SHADE)), 255], (y * width + x) * 4);
        }
    }
    return { width, height, data };
}

/** A box atlas's width for a picture this wide: the picture, its back, two side columns. */
export function boxAtlasWidth(sourceWidth: number): number {
    return sourceWidth * 2 + 2;
}

/**
 * A box's one texture for the 3D views (one material, one draw call): the
 * picture, then its back (`boxBack`, as wide as the picture, from the top
 * row down), then one column for the left side and one for the right
 * (`boxSide`), all in source rows.
 */
export function boxAtlas(image: RgbaImage, top: number, bottom: number): RgbaImage {
    const silhouette = boxSilhouette(image, top, bottom);
    const back = boxBack(image, top, bottom, silhouette);
    const sides = [boxSide(silhouette, 'left'), boxSide(silhouette, 'right')];
    const width = boxAtlasWidth(image.width);
    const data = new Uint8Array(width * image.height * 4);
    for (let y = 0; y < image.height; y++) {
        data.set(image.data.subarray(y * image.width * 4, (y + 1) * image.width * 4), y * width * 4);
        sides.forEach((side, i) => data.set(side.data.subarray(y * 4, y * 4 + 4), (y * width + image.width * 2 + i) * 4));
    }
    for (let y = 0; y < back.height; y++) {
        data.set(back.data.subarray(y * back.width * 4, (y + 1) * back.width * 4), (y * width + image.width) * 4);
    }
    return { width, height: image.height, data };
}

/** Exact quarter-turn sampling followed by nearest-neighbour resampling. */
export function composeBoxView(def: FurnitureDef, image: RgbaImage, rot: number): RgbaImage {
    const view = boxView(def, rot);
    const artW = def.art?.w ?? def.footprint.w * 16;
    const artH = def.art?.h ?? def.footprint.h * 16;
    const sourceTop = view.top.h * image.height / artH;
    const sourceBottom = (artH - (def.feet ?? 0)) * image.height / artH;
    const back = boxBack(image, sourceTop, sourceBottom);
    const width = Math.max(1, Math.round(view.w * image.width / artW));
    const height = Math.max(1, Math.round(view.h * image.height / artH));
    const topHeight = Math.max(1, Math.round(view.topHeight * image.height / artH));
    const frontHeight = Math.max(1, Math.round(view.frontHeight * image.height / artH));
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < Math.min(height, topHeight + frontHeight); y++) {
        for (let x = 0; x < width; x++) {
            let source = image;
            let sx: number;
            let sy: number;
            let shade = 1;
            if (y < topHeight) {
                const topRows = Math.max(1, Math.round(sourceTop));
                const odd = view.turn % 2 === 1;
                const tx = Math.floor((x + 0.5) * (odd ? topRows : image.width) / width);
                const ty = Math.floor((y + 0.5) * (odd ? image.width : topRows) / topHeight);
                // First sample the turned raster, then invert its exact quarter turn.
                const pixel = [
                    [tx, ty],
                    [ty, topRows - 1 - tx],
                    [image.width - 1 - tx, topRows - 1 - ty],
                    [image.width - 1 - ty, tx],
                ][view.turn];
                [sx, sy] = pixel;
            } else {
                source = view.back ? back : image;
                sx = Math.min(source.width - 1, Math.floor((x + 0.5) * source.width / width));
                sy = view.back
                    ? Math.min(back.height - 1, Math.floor((y - topHeight) * back.height / frontHeight))
                    : Math.min(image.height - 1, Math.floor(sourceTop + (y - topHeight) * (sourceBottom - sourceTop) / frontHeight));
                if (!view.back) shade = 0.8;
            }
            const i = (sy * source.width + sx) * 4;
            const target = (y * width + x) * 4;
            for (let c = 0; c < 3; c++) data[target + c] = Math.round(source.data[i + c] * shade);
            data[target + 3] = source.data[i + 3];
        }
    }
    return { width, height, data };
}

/** Additional top depth, leaving the original source pixels at their native display scale. */
export function floorTopExtension(def: Pick<FurnitureDef, 'floorTop' | 'art' | 'footprint'>, sourceHeight: number): number {
    if (!def.floorTop) return 0;
    const scale = (def.art?.h ?? def.footprint.h * 16) / sourceHeight;
    return Math.max(0, def.footprint.h * 16 - (def.floorTop.y + def.floorTop.h) * scale);
}

/** Insert blanket pixels inside the top, never beyond the headboard or below the feet. */
export function composeFloorTop(def: FurnitureDef, image: RgbaImage): RgbaImage {
    if (!def.floorTop) return image;
    const crop = def.floorTop;
    const artH = def.art?.h ?? def.footprint.h * 16;
    const extra = Math.round(floorTopExtension(def, image.height) * image.height / artH);
    const width = image.width;
    const height = image.height + extra;
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
        if (y < crop.y || y >= crop.y + extra) {
            const sy = y < crop.y ? y : y - extra;
            data.set(image.data.subarray(sy * width * 4, (sy + 1) * width * 4), y * width * 4);
        } else {
            const sy = crop.y + (y - crop.y) % crop.h;
            const start = (sy * width + crop.x) * 4;
            data.set(image.data.subarray(start, start + crop.w * 4), (y * width + crop.x) * 4);
        }
    }
    return { width, height, data };
}
