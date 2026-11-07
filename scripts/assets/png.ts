import { deflateSync, inflateSync } from 'node:zlib';

/**
 * The smallest PNG codec the café art build needs (`scripts/build-cafe-art.ts`):
 * 8-bit RGBA, non-interlaced, every filter type on read and filter 0 on
 * write. Built on `node:zlib` alone, so the build runs from a bare checkout
 * with no image library in the app's dependencies.
 *
 * Anything else (a palette PNG, 16-bit, Adam7) is refused by name rather than
 * decoded wrong: the PixelLab exports and everything this build writes are
 * all the one shape.
 */
export interface Rgba {
    width: number;
    height: number;
    /** `width * height * 4` bytes, row-major, straight (not premultiplied) alpha. */
    data: Uint8Array;
}

const SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function blank(width: number, height: number): Rgba {
    return { width, height, data: new Uint8Array(width * height * 4) };
}

export function decodePng(bytes: Uint8Array): Rgba {
    for (let i = 0; i < SIGNATURE.length; i++) {
        if (bytes[i] !== SIGNATURE[i]) throw new Error('not a PNG');
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let at = 8;
    let width = 0;
    let height = 0;
    const idat: Uint8Array[] = [];
    while (at < bytes.length) {
        const length = view.getUint32(at);
        const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
        const body = bytes.subarray(at + 8, at + 8 + length);
        if (type === 'IHDR') {
            width = view.getUint32(at + 8);
            height = view.getUint32(at + 12);
            const [depth, colour, , , interlace] = body.subarray(8, 13);
            if (depth !== 8 || colour !== 6 || interlace !== 0) {
                throw new Error(`unsupported PNG: depth ${depth}, colour type ${colour}, interlace ${interlace}`);
            }
        } else if (type === 'IDAT') {
            idat.push(body);
        } else if (type === 'IEND') {
            break;
        }
        at += 12 + length;
    }
    const raw = inflateSync(Buffer.concat(idat));
    const stride = width * 4;
    const data = new Uint8Array(width * height * 4);
    let read = 0;
    for (let y = 0; y < height; y++) {
        const filter = raw[read++];
        const row = y * stride;
        for (let x = 0; x < stride; x++) {
            const left = x >= 4 ? data[row + x - 4] : 0;
            const up = y > 0 ? data[row - stride + x] : 0;
            const upLeft = x >= 4 && y > 0 ? data[row - stride + x - 4] : 0;
            let value = raw[read++];
            switch (filter) {
                case 0:
                    break;
                case 1:
                    value += left;
                    break;
                case 2:
                    value += up;
                    break;
                case 3:
                    value += (left + up) >> 1;
                    break;
                case 4: {
                    const p = left + up - upLeft;
                    const pa = Math.abs(p - left);
                    const pb = Math.abs(p - up);
                    const pc = Math.abs(p - upLeft);
                    value += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
                    break;
                }
                default:
                    throw new Error(`bad PNG filter ${filter} on row ${y}`);
            }
            data[row + x] = value & 0xff;
        }
    }
    return { width, height, data };
}

const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[n] = c >>> 0;
    }
    return table;
})();

function crc32(bytes: Uint8Array): number {
    let c = 0xffffffff;
    for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, body: Uint8Array): Uint8Array {
    const out = new Uint8Array(12 + body.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, body.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(body, 8);
    view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
    return out;
}

/** Encode, filter 0 on every row: deterministic bytes for the same pixels. */
export function encodePng(image: Rgba): Uint8Array {
    const header = new Uint8Array(13);
    const view = new DataView(header.buffer);
    view.setUint32(0, image.width);
    view.setUint32(4, image.height);
    header.set([8, 6, 0, 0, 0], 8);
    const stride = image.width * 4;
    const raw = new Uint8Array((stride + 1) * image.height);
    for (let y = 0; y < image.height; y++) {
        raw.set(image.data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
    }
    const parts = [
        SIGNATURE,
        chunk('IHDR', header),
        chunk('IDAT', deflateSync(raw, { level: 9 })),
        chunk('IEND', new Uint8Array(0)),
    ];
    return Buffer.concat(parts);
}

/** One pixel as `#rrggbb` (alpha ignored). */
export function hexAt(image: Rgba, x: number, y: number): string {
    const i = (y * image.width + x) * 4;
    return '#' + [0, 1, 2].map(k => image.data[i + k].toString(16).padStart(2, '0')).join('');
}

export function alphaAt(image: Rgba, x: number, y: number): number {
    return image.data[(y * image.width + x) * 4 + 3];
}

export function setHex(image: Rgba, x: number, y: number, hex: string | null): void {
    const i = (y * image.width + x) * 4;
    if (hex === null) {
        image.data.fill(0, i, i + 4);
        return;
    }
    const value = parseInt(hex.slice(1), 16);
    image.data[i] = (value >> 16) & 0xff;
    image.data[i + 1] = (value >> 8) & 0xff;
    image.data[i + 2] = value & 0xff;
    image.data[i + 3] = 255;
}

/** A `w`×`h` copy of `src` from (`sx`, `sy`). */
export function crop(src: Rgba, sx: number, sy: number, w: number, h: number): Rgba {
    const out = blank(w, h);
    for (let y = 0; y < h; y++) {
        out.data.set(src.data.subarray(((sy + y) * src.width + sx) * 4, ((sy + y) * src.width + sx + w) * 4), y * w * 4);
    }
    return out;
}

/** Copy `src` into `dst` at (`dx`, `dy`); transparent source pixels leave `dst` as it was. */
export function blit(dst: Rgba, src: Rgba, dx: number, dy: number): void {
    for (let y = 0; y < src.height; y++) {
        for (let x = 0; x < src.width; x++) {
            const s = (y * src.width + x) * 4;
            if (src.data[s + 3] === 0) continue;
            const tx = dx + x;
            const ty = dy + y;
            if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;
            dst.data.set(src.data.subarray(s, s + 4), (ty * dst.width + tx) * 4);
        }
    }
}

/** Quarter turns clockwise. */
export function rotate(src: Rgba, quarters: number): Rgba {
    let out = src;
    for (let q = 0; q < ((quarters % 4) + 4) % 4; q++) {
        const next = blank(out.height, out.width);
        for (let y = 0; y < out.height; y++) {
            for (let x = 0; x < out.width; x++) {
                const s = (y * out.width + x) * 4;
                const d = (x * next.width + (next.width - 1 - y)) * 4;
                next.data.set(out.data.subarray(s, s + 4), d);
            }
        }
        out = next;
    }
    return out;
}

export function mirror(src: Rgba): Rgba {
    const out = blank(src.width, src.height);
    for (let y = 0; y < src.height; y++) {
        for (let x = 0; x < src.width; x++) {
            const s = (y * src.width + x) * 4;
            out.data.set(src.data.subarray(s, s + 4), (y * src.width + (src.width - 1 - x)) * 4);
        }
    }
    return out;
}

/** Pixel art from rows of characters: `'.'` is transparent, every other character a key of `inks`. */
export function fromRows(rows: readonly string[], inks: Readonly<Record<string, string>>): Rgba {
    const width = rows[0].length;
    const out = blank(width, rows.length);
    rows.forEach((row, y) => {
        if (row.length !== width) throw new Error(`row ${y} is ${row.length} wide, not ${width}`);
        [...row].forEach((ch, x) => {
            if (ch === '.') return;
            const hex = inks[ch];
            if (!hex) throw new Error(`no ink for '${ch}'`);
            setHex(out, x, y, hex);
        });
    });
    return out;
}
