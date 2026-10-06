/**
 * Turns a wardrobe source icon (`docs/art/wardrobe-src/Wear_*.None.png`, 16x16
 * RGBA) into the ASCII `pixels` rows an `AccessoryDefinition` carries:
 * decode → trim → area-downscale → quantise to `ACCESSORY_PALETTE`, the
 * source's black outline kept, in the palette's own outline colour.
 *
 * Pure and dependency-free so the unit suite can pin it; the PNG's zlib
 * stream is inflated by whoever calls `decodePng` (the CLI passes
 * `node:zlib`'s `inflateSync`). Nothing in the shipped app imports this —
 * the game reads the rows `scripts/convert-wardrobe-art.ts` printed, never
 * the PNGs.
 */

export interface RgbaImage {
    width: number;
    height: number;
    /** Row-major RGBA, 4 bytes a pixel, straight (not premultiplied) alpha. */
    data: Uint8Array;
}

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

/**
 * The PNG subset the source art uses, plus the other 8-bit colour types a
 * re-export might produce: greyscale, RGB, indexed (with `tRNS`), grey+alpha
 * and RGBA, non-interlaced — and the packed 1/2/4-bit depths of indexed and
 * greyscale, which the CDN's optimised `objects/` sheets use (the furniture
 * projection audit reads those). Anything else throws rather than guessing.
 */
export function decodePng(bytes: Uint8Array, inflate: (data: Uint8Array) => Uint8Array): RgbaImage {
    if (PNG_SIGNATURE.some((value, i) => bytes[i] !== value)) throw new Error('not a PNG');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let width = 0;
    let height = 0;
    let bitDepth = 0;
    let colourType = 0;
    let palette: Uint8Array | null = null;
    let transparency: Uint8Array | null = null;
    const idat: Uint8Array[] = [];
    for (let offset = 8; offset < bytes.length;) {
        const length = view.getUint32(offset);
        const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
        const body = bytes.subarray(offset + 8, offset + 8 + length);
        if (type === 'IHDR') {
            width = view.getUint32(offset + 8);
            height = view.getUint32(offset + 12);
            bitDepth = body[8];
            colourType = body[9];
            if (body[12] !== 0) throw new Error('interlaced PNGs are not supported');
        } else if (type === 'PLTE') palette = body;
        else if (type === 'tRNS') transparency = body;
        else if (type === 'IDAT') idat.push(body);
        else if (type === 'IEND') break;
        offset += 12 + length;
    }
    const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[colourType];
    const packed = channels === 1 && (bitDepth === 1 || bitDepth === 2 || bitDepth === 4);
    if (!channels || (bitDepth !== 8 && !packed)) {
        throw new Error(`unsupported PNG: colour type ${colourType}, depth ${bitDepth}`);
    }
    const joined = new Uint8Array(idat.reduce((sum, part) => sum + part.length, 0));
    idat.reduce((at, part) => { joined.set(part, at); return at + part.length; }, 0);
    const raw = inflate(joined);
    // Filters work on BYTES, a packed row's "left" being the byte before.
    const stride = Math.ceil((width * channels * bitDepth) / 8);
    const step = packed ? 1 : channels;
    const bytesOut = new Uint8Array(height * stride);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
        for (let x = 0; x < stride; x++) {
            const left = x >= step ? bytesOut[y * stride + x - step] : 0;
            const up = y > 0 ? bytesOut[(y - 1) * stride + x] : 0;
            const corner = x >= step && y > 0 ? bytesOut[(y - 1) * stride + x - step] : 0;
            bytesOut[y * stride + x] = (line[x] + unfilter(filter, left, up, corner)) & 0xff;
        }
    }
    const pixels = packed ? unpackSamples(bytesOut, width, height, stride, bitDepth) : bytesOut;
    const data = new Uint8Array(width * height * 4);
    // A packed grey sample is scaled to 0-255; a packed index is used as is.
    const grey = (value: number) => (packed ? (value * 255) / ((1 << bitDepth) - 1) : value);
    for (let i = 0; i < width * height; i++) {
        const at = i * channels;
        let rgba: [number, number, number, number];
        if (colourType === 6) rgba = [pixels[at], pixels[at + 1], pixels[at + 2], pixels[at + 3]];
        else if (colourType === 2) rgba = [pixels[at], pixels[at + 1], pixels[at + 2], 255];
        else if (colourType === 4) rgba = [pixels[at], pixels[at], pixels[at], pixels[at + 1]];
        else if (colourType === 0) rgba = [grey(pixels[at]), grey(pixels[at]), grey(pixels[at]), 255];
        else {
            const index = pixels[at];
            if (!palette) throw new Error('indexed PNG without PLTE');
            rgba = [palette[index * 3], palette[index * 3 + 1], palette[index * 3 + 2], transparency?.[index] ?? 255];
        }
        data.set(rgba, i * 4);
    }
    return { width, height, data };
}

/** One byte a sample from rows of 1-, 2- or 4-bit samples, most significant bits first. */
function unpackSamples(bytes: Uint8Array, width: number, height: number, stride: number, bitDepth: number): Uint8Array {
    const samples = new Uint8Array(width * height);
    const perByte = 8 / bitDepth;
    const mask = (1 << bitDepth) - 1;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const byte = bytes[y * stride + Math.floor(x / perByte)];
            samples[y * width + x] = (byte >> (8 - bitDepth * ((x % perByte) + 1))) & mask;
        }
    }
    return samples;
}

function unfilter(filter: number, left: number, up: number, corner: number): number {
    switch (filter) {
        case 0: return 0;
        case 1: return left;
        case 2: return up;
        case 3: return (left + up) >> 1;
        case 4: {
            const estimate = left + up - corner;
            const [a, b, c] = [Math.abs(estimate - left), Math.abs(estimate - up), Math.abs(estimate - corner)];
            return a <= b && a <= c ? left : b <= c ? up : corner;
        }
        default: throw new Error(`bad PNG filter ${filter}`);
    }
}

/** The pixel at (x, y) is drawn — alpha at or over `ALPHA_CUTOFF`. */
const ALPHA_CUTOFF = 128;

/** Crop to the opaque pixels' bounding box. A fully transparent image trims to 0x0. */
export function trimImage(image: RgbaImage): RgbaImage {
    let [minX, minY, maxX, maxY] = [image.width, image.height, -1, -1];
    for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
            if (image.data[(y * image.width + x) * 4 + 3] < ALPHA_CUTOFF) continue;
            minX = Math.min(minX, x); maxX = Math.max(maxX, x);
            minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        }
    }
    if (maxX < 0) return { width: 0, height: 0, data: new Uint8Array(0) };
    const width = maxX - minX + 1;
    const height = maxY - minY + 1;
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
        const from = ((minY + y) * image.width + minX) * 4;
        data.set(image.data.subarray(from, from + width * 4), y * width * 4);
    }
    return { width, height, data };
}

/**
 * Box-filter resample to `width` x `height`: every target pixel is the
 * coverage-weighted mean of the source area under it, colour weighted by
 * alpha so a transparent neighbour never darkens an edge. Not nearest — a
 * 16→11 nearest drops whole rows and columns of a 1px outline.
 */
export function areaDownscale(image: RgbaImage, width: number, height: number): RgbaImage {
    const data = new Uint8Array(width * height * 4);
    const sx = image.width / width;
    const sy = image.height / height;
    for (let ty = 0; ty < height; ty++) {
        for (let tx = 0; tx < width; tx++) {
            let [r, g, b, a, area] = [0, 0, 0, 0, 0];
            const [x0, x1, y0, y1] = [tx * sx, (tx + 1) * sx, ty * sy, (ty + 1) * sy];
            for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
                const cy = Math.min(y + 1, y1) - Math.max(y, y0);
                for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
                    const weight = (Math.min(x + 1, x1) - Math.max(x, x0)) * cy;
                    const at = (y * image.width + x) * 4;
                    const alpha = image.data[at + 3] / 255;
                    r += image.data[at] * alpha * weight;
                    g += image.data[at + 1] * alpha * weight;
                    b += image.data[at + 2] * alpha * weight;
                    a += alpha * weight;
                    area += weight;
                }
            }
            const out = (ty * width + tx) * 4;
            if (a > 0) data.set([r / a, g / a, b / a].map(Math.round), out);
            data[out + 3] = Math.round(a / area * 255);
        }
    }
    return { width, height, data };
}

/** sRGB (0–255) → CIELAB, D65. */
function toLab([r, g, b]: readonly [number, number, number]): [number, number, number] {
    const linear = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const [lr, lg, lb] = [linear(r), linear(g), linear(b)];
    const f = (t: number) => t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116;
    const fx = f((0.4124 * lr + 0.3576 * lg + 0.1805 * lb) / 0.95047);
    const fy = f(0.2126 * lr + 0.7152 * lg + 0.0722 * lb);
    const fz = f((0.0193 * lr + 0.1192 * lg + 0.9505 * lb) / 1.08883);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/**
 * Nearest palette symbol for one colour, by CIELAB distance. Plain RGB
 * distance sends a bright red to the palette's dark maroon `4` rather than
 * its rose `5`, which is the wrong half of "nearest" for a hat.
 */
export function nearestSymbol(rgb: readonly [number, number, number], palette: Readonly<Record<string, string>>): string {
    const [l, a, b] = toLab(rgb);
    let best = '';
    let bestDistance = Infinity;
    for (const [symbol, hex] of Object.entries(palette)) {
        const value = parseInt(hex.slice(1), 16);
        const [pl, pa, pb] = toLab([value >> 16, (value >> 8) & 0xff, value & 0xff]);
        const distance = (l - pl) ** 2 + (a - pa) ** 2 + (b - pb) ** 2;
        if (distance < bestDistance) [best, bestDistance] = [symbol, distance];
    }
    return best;
}

export interface QuantiseOptions {
    palette: Readonly<Record<string, string>>;
    /**
     * The palette symbol the source's near-black outline is drawn in. The
     * PixelLab art outlines in pure black; the existing set outlines in the
     * palette's softer `0`, and a piece in `9` would read as a different style.
     */
    outline: string;
    /**
     * How much of a drawn pixel's area has to be outline for it to stay
     * outline (default `OUTLINE_SHARE`). A plain area-average blends a 1px
     * outline into whatever sits beside it, so a downscale either loses the
     * outline or, inked along every edge, turns a thin chain or ribbon into
     * nothing BUT outline — outline coverage is tracked apart from the fill
     * colour so each pixel can be decided on its own.
     */
    outlineShare?: number;
}

/** A source pixel at or under this in every channel is outline, not colour. */
const OUTLINE_LEVEL = 48;
/** See `QuantiseOptions.outlineShare`. */
export const OUTLINE_SHARE = 0.5;

function isOutline(data: Uint8Array, at: number): boolean {
    return data[at + 3] >= ALPHA_CUTOFF && Math.max(data[at], data[at + 1], data[at + 2]) <= OUTLINE_LEVEL;
}

/**
 * Downscale (or, at the same size, read) the art as three planes: the drawn
 * area, the outline's share of it, and the mean colour of what is NOT
 * outline. `quantiseToPalette` decides each pixel from those.
 */
function sampleArt(image: RgbaImage, width: number, height: number) {
    const ink = new Uint8Array(image.data.length);
    const fill = new Uint8Array(image.data);
    for (let at = 0; at < image.data.length; at += 4) {
        if (!isOutline(image.data, at)) continue;
        ink.set([255, 255, 255, 255], at);
        fill[at + 3] = 0;
    }
    const scale = (data: Uint8Array) => {
        const source = { width: image.width, height: image.height, data };
        return width === image.width && height === image.height ? source : areaDownscale(source, width, height);
    };
    return { width, height, drawn: scale(image.data), ink: scale(ink), fill: scale(fill) };
}

/** One row per pixel row: `'.'` where transparent, otherwise a palette symbol. */
export function quantiseToPalette(image: RgbaImage, options: QuantiseOptions): string[] {
    return quantiseSamples(sampleArt(image, image.width, image.height), options);
}

function quantiseSamples(samples: ReturnType<typeof sampleArt>, options: QuantiseOptions): string[] {
    const share = options.outlineShare ?? OUTLINE_SHARE;
    const rows: string[] = [];
    for (let y = 0; y < samples.height; y++) {
        let row = '';
        for (let x = 0; x < samples.width; x++) {
            const at = (y * samples.width + x) * 4;
            const drawn = samples.drawn.data[at + 3];
            if (drawn < ALPHA_CUTOFF) { row += '.'; continue; }
            const fill = samples.fill.data;
            row += samples.ink.data[at + 3] >= share * drawn || fill[at + 3] === 0
                ? options.outline
                : nearestSymbol([fill[at], fill[at + 1], fill[at + 2]], options.palette);
        }
        rows.push(row);
    }
    return rows;
}

/** Drop fully transparent rows and columns from the outside of `rows`. */
export function trimRows(rows: readonly string[]): string[] {
    const drawn = (row: string) => /[^.]/.test(row);
    const top = rows.findIndex(drawn);
    if (top < 0) return [];
    const bottom = rows.length - [...rows].reverse().findIndex(drawn);
    const kept = rows.slice(top, bottom);
    const left = Math.min(...kept.map(row => row.search(/[^.]/)).filter(i => i >= 0));
    const right = Math.max(...kept.map(row => row.replace(/\.+$/, '').length));
    return kept.map(row => row.slice(left, right));
}

/**
 * The largest size inside `maxWidth` x `maxHeight` with the art's own aspect
 * ratio — never upscaled, never below one pixel.
 */
export function fitSize(width: number, height: number, maxWidth: number, maxHeight: number): { width: number; height: number } {
    const scale = Math.min(1, maxWidth / width, maxHeight / height);
    return {
        width: Math.max(1, Math.min(maxWidth, Math.round(width * scale))),
        height: Math.max(1, Math.min(maxHeight, Math.round(height * scale))),
    };
}

export interface CropRect { x: number; y: number; width: number; height: number }

/** The `rect` of `image` (clamped to it). */
export function cropImage(image: RgbaImage, rect: CropRect): RgbaImage {
    const x = Math.max(0, rect.x);
    const y = Math.max(0, rect.y);
    const width = Math.max(0, Math.min(rect.width, image.width - x));
    const height = Math.max(0, Math.min(rect.height, image.height - y));
    const data = new Uint8Array(width * height * 4);
    for (let row = 0; row < height; row++) {
        const from = ((y + row) * image.width + x) * 4;
        data.set(image.data.subarray(from, from + width * 4), row * width * 4);
    }
    return { width, height, data };
}

export interface ConvertOptions extends QuantiseOptions {
    /** The slot's box in art pixels; the trimmed art is fitted inside it. */
    maxWidth: number;
    maxHeight: number;
    /** Keep only this part of the TRIMMED art — a goggle strap the lenses would shrink to fit. */
    crop?: CropRect;
}

/** The whole pipeline: trim, area-downscale into the slot's box, quantise. */
export function convertWardrobeArt(image: RgbaImage, options: ConvertOptions): string[] {
    let trimmed = trimImage(image);
    if (options.crop) trimmed = trimImage(cropImage(trimmed, options.crop));
    if (!trimmed.width) throw new Error('the source art is fully transparent');
    const size = fitSize(trimmed.width, trimmed.height, options.maxWidth, options.maxHeight);
    // A downscale can leave a fully transparent margin row or column behind.
    return trimRows(quantiseSamples(sampleArt(trimmed, size.width, size.height), options));
}
