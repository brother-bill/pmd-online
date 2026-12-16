import { SCENE_PACK_LIMITS } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { PAINTED_STAGE_SIZE } from './painted-anchors';

/**
 * A player's own picture, from the file they picked to the PNG the picture
 * store keeps (doc 90 §6, PS-11). In order:
 *
 * 1. **Size first.** A file over `BALANCE.playerStories.pictureFileBytes`
 *    (4 MiB) is refused from `Blob.size`, before a byte of it is read.
 * 2. **The type from its bytes**, never from its name or the browser's
 *    MIME type: PNG, JPEG, WebP or GIF by their magic. SVG is refused by
 *    name (`svg`), because it is a document that can carry script and
 *    external references, and so is everything else (`notAPicture`).
 * 3. **The file read as its type claims** (`inspectPicture`): its header's
 *    size, and for PNG, GIF and WebP its whole chunk or block structure, to
 *    the format's own end. A file that is two things at once is a
 *    `polyglot` and refused: bytes after a PNG's IEND, a GIF's trailer or a
 *    WebP's RIFF, markup a browser would run as a page (`<script`, `<svg`,
 *    `<html` …), a ZIP's directory closing the file, or a PDF header. A
 *    JPEG may carry bytes after its end, because phones write their own
 *    trailers there (a Samsung's, a motion photo's video); the markup, ZIP
 *    and PDF checks still read all of it.
 * 4. **Decoded by the browser** (`createImageBitmap`, upright by the
 *    photo's own orientation, a GIF's first frame) from a Blob typed by
 *    step 2, then drawn to fit 640×360 (`fitPicture`) and **re-encoded to
 *    PNG**. Nothing of the original survives but its pixels: the EXIF block,
 *    a phone photo's GPS position included, is never copied, and
 *    `stripPngMetadata` then keeps only the chunks a picture needs, so no
 *    encoder's own metadata (eXIf, text, time) is kept either.
 *
 * Pure but for the codec (`PictureCodec`), which a spec replaces: jsdom has
 * no `createImageBitmap` or canvas.
 */

export const PICTURE_KINDS = ['png', 'jpeg', 'webp', 'gif'] as const;
export type PictureKind = (typeof PICTURE_KINDS)[number];

/** Each kind's MIME type: the Blob the decoder is handed is typed by its bytes, not the file's claim. */
export const PICTURE_MIME: Readonly<Record<PictureKind, string>> = {
    png: 'image/png',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
};

/** Why a picked file was refused: each has a sentence under the editor's `pictures.refused` keys. */
export const PICTURE_REFUSALS = ['tooLarge', 'empty', 'svg', 'notAPicture', 'damaged', 'polyglot', 'tooManyPixels', 'undecodable'] as const;
export type PictureRefusal = (typeof PICTURE_REFUSALS)[number];

export type PictureInspection =
    | { readonly ok: true; readonly kind: PictureKind; readonly width: number; readonly height: number }
    | { readonly ok: false; readonly reason: Exclude<PictureRefusal, 'tooLarge' | 'undecodable'> };

export type PictureImport =
    | { readonly ok: true; readonly kind: PictureKind; readonly png: Uint8Array<ArrayBuffer>; readonly width: number; readonly height: number }
    | { readonly ok: false; readonly reason: PictureRefusal };

/** A picture as the browser decoded it, ready to be drawn at a size and written as PNG. */
export interface DecodedPicture {
    readonly width: number;
    readonly height: number;
    /** The picture drawn at `width` × `height` (nearest-neighbor unless `smooth`), as PNG bytes; null when the browser cannot. */
    toPng(width: number, height: number, smooth: boolean): Promise<Uint8Array | null>;
    close(): void;
}

/** The browser's decoder and encoder, behind a seam a spec fills. */
export interface PictureCodec {
    /** Null when the browser cannot decode it as an image. */
    decode(blob: Blob): Promise<DecodedPicture | null>;
}

// ── step 1 and the whole run ────────────────────────────────────────────

/**
 * A picked file to the PNG the store keeps, or the reason it was refused.
 * Never throws for what the file holds.
 */
export async function importPicture(file: Blob, codec: PictureCodec = browserPictureCodec): Promise<PictureImport> {
    if (file.size > BALANCE.playerStories.pictureFileBytes) return { ok: false, reason: 'tooLarge' };
    if (file.size === 0) return { ok: false, reason: 'empty' };
    const bytes = await readBlobBytes(file);
    const inspected = inspectPicture(bytes);
    if (!inspected.ok) return inspected;
    const encoded = await withDeadline(reencode(bytes, inspected.kind, codec), BALANCE.playerStories.pictureReencodeMs);
    if (!encoded) return { ok: false, reason: 'undecodable' };
    return { ok: true, kind: inspected.kind, ...encoded };
}

async function reencode(
    bytes: Uint8Array<ArrayBuffer>,
    kind: PictureKind,
    codec: PictureCodec,
): Promise<{ png: Uint8Array<ArrayBuffer>; width: number; height: number } | null> {
    const decoded = await codec.decode(new Blob([bytes], { type: PICTURE_MIME[kind] })).catch(() => null);
    if (!decoded) return null;
    try {
        if (!(decoded.width > 0 && decoded.height > 0)) return null;
        const fit = fitPicture(decoded.width, decoded.height);
        const out = await decoded.toPng(fit.width, fit.height, fit.smooth).catch(() => null);
        const png = out && stripPngMetadata(out);
        if (!png) return null;
        const size = pngSize(png);
        if (!size || size.width !== fit.width || size.height !== fit.height) return null;
        return { png, width: size.width, height: size.height };
    } finally {
        decoded.close();
    }
}

// ── step 2: the type from the bytes ───────────────────────────────────────

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

/** What the bytes say they are: one of the four, `svg`, or null for anything else. */
export function sniffPicture(bytes: Uint8Array): PictureKind | 'svg' | null {
    if (startsWith(bytes, PNG_SIGNATURE)) return 'png';
    if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
    if (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a') return 'gif';
    if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'webp';
    return looksLikeSvg(bytes) ? 'svg' : null;
}

/** Markup that opens an `<svg` element in its first 4 KiB, after any byte-order mark and white space. */
function looksLikeSvg(bytes: Uint8Array): boolean {
    let at = startsWith(bytes, [0xef, 0xbb, 0xbf]) ? 3 : 0;
    while (at < bytes.length && (bytes[at] === 0x20 || bytes[at] === 0x09 || bytes[at] === 0x0a || bytes[at] === 0x0d)) at++;
    if (bytes[at] !== 0x3c) return false;
    return ascii(bytes, at, 4096).toLowerCase().includes('<svg');
}

// ── step 3: the file read as its type claims ──────────────────────────────

/**
 * Read a file as the type its bytes claim: its pixel size from its header,
 * its structure to its end, and every sign that it is something else too.
 */
export function inspectPicture(bytes: Uint8Array): PictureInspection {
    if (bytes.length === 0) return { ok: false, reason: 'empty' };
    const kind = sniffPicture(bytes);
    if (kind === 'svg') return { ok: false, reason: 'svg' };
    if (!kind) return { ok: false, reason: 'notAPicture' };
    const read = STRUCTURE[kind](bytes);
    if (read === 'damaged' || read === 'polyglot') return { ok: false, reason: read };
    if (holdsAnotherFormat(bytes)) return { ok: false, reason: 'polyglot' };
    if (read.width * read.height > BALANCE.playerStories.pictureDecodePixels) return { ok: false, reason: 'tooManyPixels' };
    return { ok: true, kind, width: read.width, height: read.height };
}

type StructureRead = { readonly width: number; readonly height: number } | 'damaged' | 'polyglot';

const STRUCTURE: Readonly<Record<PictureKind, (bytes: Uint8Array) => StructureRead>> = {
    png: readPngStructure,
    jpeg: readJpegStructure,
    gif: readGifStructure,
    webp: readWebpStructure,
};

/** One PNG chunk: its type and where its data sits. */
interface PngChunk {
    readonly type: string;
    readonly start: number;
    readonly end: number;
}

/**
 * A PNG's chunks from the signature to IEND, or 'damaged' when one runs off
 * the end or IEND never comes. `rest` is where the file goes on after IEND.
 */
function pngChunks(bytes: Uint8Array): { chunks: PngChunk[]; rest: number } | 'damaged' {
    if (!startsWith(bytes, PNG_SIGNATURE)) return 'damaged';
    const view = viewOf(bytes);
    const chunks: PngChunk[] = [];
    let at: number = PNG_SIGNATURE.length;
    while (at + 12 <= bytes.length) {
        const length = view.getUint32(at);
        const type = ascii(bytes, at + 4, 4);
        if (!/^[A-Za-z]{4}$/.test(type) || length > 0x7fffffff) return 'damaged';
        const end = at + 12 + length;
        if (end > bytes.length) return 'damaged';
        chunks.push({ type, start: at, end });
        at = end;
        if (type === 'IEND') return chunks[0]?.type === 'IHDR' ? { chunks, rest: at } : 'damaged';
    }
    return 'damaged';
}

function readPngStructure(bytes: Uint8Array): StructureRead {
    const walked = pngChunks(bytes);
    if (walked === 'damaged') return 'damaged';
    const size = pngSize(bytes);
    if (!size) return 'damaged';
    return walked.rest === bytes.length ? size : 'polyglot';
}

/** A PNG's size from its IHDR, which the PNG spec puts first with a length of 13. */
function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
    if (bytes.length < 24 || !startsWith(bytes, PNG_SIGNATURE)) return null;
    const view = viewOf(bytes);
    if (view.getUint32(8) !== 13 || ascii(bytes, 12, 4) !== 'IHDR') return null;
    const width = view.getUint32(16);
    const height = view.getUint32(20);
    return width > 0 && height > 0 ? { width, height } : null;
}

/** The JPEG markers that start a frame and name its size (SOF0 to SOF15 but DHT, JPG and DAC). */
const JPEG_SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

/**
 * A JPEG's size from its frame header, walking its segments from SOI. What
 * follows the frame is not walked: a JPEG may carry a phone's trailer after
 * its end (see the file's comment), so only the other-format checks read it.
 */
function readJpegStructure(bytes: Uint8Array): StructureRead {
    const view = viewOf(bytes);
    let at = 2;
    while (at + 4 <= bytes.length) {
        if (bytes[at] !== 0xff) return 'damaged';
        const marker = bytes[at + 1]!;
        if (marker === 0xff) {
            at++;
            continue;
        }
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
            at += 2;
            continue;
        }
        // Image data or the end before any frame header: nothing to size it by.
        if (marker === 0xda || marker === 0xd9) return 'damaged';
        const length = view.getUint16(at + 2);
        if (length < 2 || at + 2 + length > bytes.length) return 'damaged';
        if (JPEG_SOF.has(marker)) {
            if (length < 7) return 'damaged';
            const height = view.getUint16(at + 5);
            const width = view.getUint16(at + 7);
            return width > 0 && height > 0 ? { width, height } : 'damaged';
        }
        at += 2 + length;
    }
    return 'damaged';
}

/** A GIF's size from its screen descriptor, its blocks walked to the trailer, which must close the file. */
function readGifStructure(bytes: Uint8Array): StructureRead {
    if (bytes.length < 14) return 'damaged';
    const view = viewOf(bytes);
    const width = view.getUint16(6, true);
    const height = view.getUint16(8, true);
    if (width === 0 || height === 0) return 'damaged';
    const tableSize = (flags: number): number => ((flags & 0x80) !== 0 ? 3 * 2 ** ((flags & 0x07) + 1) : 0);
    let at = 13 + tableSize(bytes[10]!);
    /** Past a run of sub-blocks (a length byte, that many bytes, … a zero), or -1 off the end. */
    const skipSubBlocks = (from: number): number => {
        let p = from;
        while (p < bytes.length) {
            const n = bytes[p]!;
            p += 1;
            if (n === 0) return p;
            p += n;
        }
        return -1;
    };
    while (at < bytes.length) {
        const introducer = bytes[at]!;
        if (introducer === 0x3b) return at + 1 === bytes.length ? { width, height } : 'polyglot';
        if (introducer === 0x21) {
            at = skipSubBlocks(at + 2);
        } else if (introducer === 0x2c) {
            if (at + 10 > bytes.length) return 'damaged';
            at = skipSubBlocks(at + 10 + tableSize(bytes[at + 9]!) + 1);
        } else {
            return 'damaged';
        }
        if (at < 0) return 'damaged';
    }
    return 'damaged';
}

/** A WebP's size from its first chunk, every chunk walked to the RIFF's end, which must be the file's. */
function readWebpStructure(bytes: Uint8Array): StructureRead {
    if (bytes.length < 20) return 'damaged';
    const view = viewOf(bytes);
    const riffEnd = 8 + view.getUint32(4, true);
    if (riffEnd > bytes.length) return 'damaged';
    if (riffEnd < bytes.length) return 'polyglot';
    let at = 12;
    let size: { width: number; height: number } | null = null;
    while (at + 8 <= riffEnd) {
        const type = ascii(bytes, at, 4);
        const length = view.getUint32(at + 4, true);
        const data = at + 8;
        if (data + length > riffEnd) return 'damaged';
        if (at === 12) size = webpSize(bytes, view, type, data, length);
        at = data + length + (length & 1);
    }
    if (at !== riffEnd || !size) return 'damaged';
    return size;
}

function webpSize(bytes: Uint8Array, view: DataView, type: string, data: number, length: number): { width: number; height: number } | null {
    if (type === 'VP8 ' && length >= 10 && bytes[data + 3] === 0x9d && bytes[data + 4] === 0x01 && bytes[data + 5] === 0x2a) {
        return nonZero(view.getUint16(data + 6, true) & 0x3fff, view.getUint16(data + 8, true) & 0x3fff);
    }
    if (type === 'VP8L' && length >= 5 && bytes[data] === 0x2f) {
        const bits = view.getUint32(data + 1, true);
        return nonZero((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    }
    if (type === 'VP8X' && length >= 10) {
        const u24 = (p: number): number => bytes[p]! | (bytes[p + 1]! << 8) | (bytes[p + 2]! << 16);
        return nonZero(u24(data + 4) + 1, u24(data + 7) + 1);
    }
    return null;
}

/**
 * Markup a browser would run as a page, wherever it sits. Each opens with
 * `<` and names an element that loads or runs something; picture metadata
 * (XMP is `<x:xmpmeta>` and `<rdf:…>`) holds none of them.
 */
const MARKUP_SIGNS = ['<script', '<svg', '<html', '<iframe', '<body', '<object', '<embed', '<?php', '<!doctype html'] as const;

/** A sign that the file is another format too: markup, a ZIP's closing directory, or a PDF's header. */
export function holdsAnotherFormat(bytes: Uint8Array): boolean {
    return holdsMarkup(bytes) || endsWithZipDirectory(bytes) || ascii(bytes, 0, 1024).includes('%PDF-');
}

function holdsMarkup(bytes: Uint8Array): boolean {
    const signs = MARKUP_SIGNS.map(sign => [...sign].map(char => char.charCodeAt(0)));
    for (let at = bytes.indexOf(0x3c); at >= 0; at = bytes.indexOf(0x3c, at + 1)) {
        for (const sign of signs) {
            let i = 1;
            while (i < sign.length && lowerAscii(bytes[at + i]) === sign[i]) i++;
            if (i === sign.length) return true;
        }
    }
    return false;
}

/**
 * A ZIP (a JAR, an Office file) is read from its end: its End Of Central
 * Directory record sits in the last 64 KiB, and its comment's length runs
 * exactly to the file's last byte. Only that exact fit counts, so four bytes
 * of picture data that happen to read `PK\x05\x06` are not a ZIP.
 */
function endsWithZipDirectory(bytes: Uint8Array): boolean {
    const view = viewOf(bytes);
    const from = Math.max(0, bytes.length - 22 - 0xffff);
    for (let at = bytes.length - 22; at >= from; at--) {
        if (bytes[at] === 0x50 && bytes[at + 1] === 0x4b && bytes[at + 2] === 0x05 && bytes[at + 3] === 0x06) {
            if (at + 22 + view.getUint16(at + 20, true) === bytes.length) return true;
        }
    }
    return false;
}

// ── step 4: the size it is drawn at, and the PNG kept ───────────────────

/**
 * The size a decoded picture is drawn at (doc 90 §6 step 4): within
 * `SCENE_PACK_LIMITS.imageWidth` × `imageHeight` (640×360, twice the blank
 * stage), its shape kept.
 *
 * - **At or below the stage** (320×180): pixel art. It is scaled up by the
 *   largest whole factor that still fits, nearest-neighbor, so each of its
 *   pixels stays a square block on the stage.
 * - **Between the stage and the limit**: kept at its own size.
 * - **Larger**: scaled down to fit, smoothed.
 */
export function fitPicture(width: number, height: number): { width: number; height: number; smooth: boolean } {
    const maxW = SCENE_PACK_LIMITS.imageWidth;
    const maxH = SCENE_PACK_LIMITS.imageHeight;
    if (width <= PAINTED_STAGE_SIZE.width && height <= PAINTED_STAGE_SIZE.height) {
        const factor = Math.max(1, Math.min(Math.floor(maxW / width), Math.floor(maxH / height)));
        return { width: width * factor, height: height * factor, smooth: false };
    }
    if (width <= maxW && height <= maxH) return { width, height, smooth: false };
    const scale = Math.min(maxW / width, maxH / height);
    return {
        width: Math.min(maxW, Math.max(1, Math.round(width * scale))),
        height: Math.min(maxH, Math.max(1, Math.round(height * scale))),
        smooth: true,
    };
}

/**
 * The chunks a stored picture may hold: its header, palette, transparency,
 * pixels and end, and the color facts a decoder reads. Everything else an
 * encoder might write (eXIf, tEXt, iTXt, zTXt, tIME, iCCP, pHYs …) is
 * dropped, so the picture's metadata never reaches the store whatever the
 * browser's encoder does.
 */
export const KEPT_PNG_CHUNKS: ReadonlySet<string> = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'cHRM', 'sBIT']);

/** The PNG with only `KEPT_PNG_CHUNKS`, or null when it is not a whole PNG. */
export function stripPngMetadata(png: Uint8Array): Uint8Array<ArrayBuffer> | null {
    const walked = pngChunks(png);
    if (walked === 'damaged') return null;
    const kept = walked.chunks.filter(chunk => KEPT_PNG_CHUNKS.has(chunk.type));
    const out = new Uint8Array(PNG_SIGNATURE.length + kept.reduce((sum, chunk) => sum + chunk.end - chunk.start, 0));
    out.set(PNG_SIGNATURE, 0);
    let at: number = PNG_SIGNATURE.length;
    for (const chunk of kept) {
        out.set(png.subarray(chunk.start, chunk.end), at);
        at += chunk.end - chunk.start;
    }
    return out;
}

/** The chunk types of a PNG, in order (a spec's view of what was kept). */
export function pngChunkTypes(png: Uint8Array): string[] {
    const walked = pngChunks(png);
    return walked === 'damaged' ? [] : walked.chunks.map(chunk => chunk.type);
}

// ── the browser's codec ───────────────────────────────────────────────────

/**
 * `createImageBitmap` to decode (upright by the photo's own orientation;
 * a GIF's first frame), a canvas to draw and encode: an `OffscreenCanvas`
 * where there is one, a detached `<canvas>` otherwise.
 */
export const browserPictureCodec: PictureCodec = {
    async decode(blob) {
        if (typeof createImageBitmap !== 'function') return null;
        let bitmap: ImageBitmap;
        try {
            bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
        } catch {
            return null;
        }
        return {
            width: bitmap.width,
            height: bitmap.height,
            async toPng(width, height, smooth) {
                const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : pageCanvas(width, height);
                if (!canvas) return null;
                const context = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
                if (!context) return null;
                context.imageSmoothingEnabled = smooth;
                if (smooth) context.imageSmoothingQuality = 'high';
                context.drawImage(bitmap, 0, 0, width, height);
                const out = canvas instanceof HTMLCanvasElement
                    ? await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
                    : await canvas.convertToBlob({ type: 'image/png' });
                return out ? readBlobBytes(out) : null;
            },
            close() {
                bitmap.close();
            },
        };
    },
};

function pageCanvas(width: number, height: number): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

// ── bytes ─────────────────────────────────────────────────────────────────

/** A Blob's bytes: `arrayBuffer()` where the Blob has it, a FileReader where it does not (jsdom). */
export function readBlobBytes(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
    if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer().then(buffer => new Uint8Array(buffer));
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
        reader.onerror = () => reject(reader.error ?? new Error('picture unreadable'));
        reader.readAsArrayBuffer(blob);
    });
}

function withDeadline<T>(work: Promise<T | null>, ms: number): Promise<T | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>(resolve => {
        timer = setTimeout(() => resolve(null), ms);
    });
    return Promise.race([work.catch(() => null), late]).finally(() => clearTimeout(timer));
}

function startsWith(bytes: Uint8Array, prefix: readonly number[]): boolean {
    return bytes.length >= prefix.length && prefix.every((byte, i) => bytes[i] === byte);
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
    return String.fromCharCode(...bytes.subarray(start, Math.min(bytes.length, start + length)));
}

function lowerAscii(byte: number | undefined): number {
    return byte !== undefined && byte >= 0x41 && byte <= 0x5a ? byte + 0x20 : (byte ?? -1);
}

function viewOf(bytes: Uint8Array): DataView {
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function nonZero(width: number, height: number): { width: number; height: number } | null {
    return width > 0 && height > 0 ? { width, height } : null;
}
