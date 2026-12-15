/**
 * TEST-ONLY picture files for PS-11's specs, built byte by byte so each spec
 * says exactly what a file holds: chunks, segments, blocks and what follows
 * them. CRCs are written as zero, because nothing here checks them (the
 * browser's decoder does).
 */

const encoder = new TextEncoder();

export function bytesOf(text: string): Uint8Array<ArrayBuffer> {
    return encoder.encode(text);
}

export function concat(...parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of parts) {
        out.set(part, at);
        at += part.length;
    }
    return out;
}

/** One PNG chunk: length, type, data and a zero CRC. */
export function pngChunk(type: string, data: Uint8Array | string = new Uint8Array(0)): Uint8Array<ArrayBuffer> {
    const body = typeof data === 'string' ? bytesOf(data) : data;
    const out = new Uint8Array(12 + body.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, body.length);
    out.set(bytesOf(type), 4);
    out.set(body, 8);
    return out;
}

export function ihdr(width: number, height: number): Uint8Array<ArrayBuffer> {
    const data = new Uint8Array(13);
    const view = new DataView(data.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    data.set([8, 6, 0, 0, 0], 8);
    return pngChunk('IHDR', data);
}

/** A PNG: the signature, IHDR, `between` (any chunks), one IDAT and IEND. */
export function pngFile(width: number, height: number, between: readonly Uint8Array[] = [], idat = new Uint8Array([0x78, 0x9c, 1, 2, 3, 4])): Uint8Array<ArrayBuffer> {
    return concat(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr(width, height), ...between, pngChunk('IDAT', idat), pngChunk('IEND'));
}

/** A phone photo's EXIF block, its GPS position written out where a spec can look for it. */
export const EXIF_GPS = 'GPSLatitude=51.5007N;GPSLongitude=0.1246W';

function segment(marker: number, data: Uint8Array): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(4 + data.length);
    out[0] = 0xff;
    out[1] = marker;
    new DataView(out.buffer).setUint16(2, data.length + 2);
    out.set(data, 4);
    return out;
}

/**
 * A baseline JPEG: SOI, an APP1 EXIF block holding `EXIF_GPS`, `extra`
 * segments, a frame header of `width` × `height`, a scan and EOI, then
 * `trailer`.
 */
export function jpegFile(width: number, height: number, opts: { extra?: readonly Uint8Array[]; trailer?: Uint8Array } = {}): Uint8Array<ArrayBuffer> {
    const sof = new Uint8Array(15);
    const view = new DataView(sof.buffer);
    sof[0] = 8;
    view.setUint16(1, height);
    view.setUint16(3, width);
    sof.set([3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1], 5);
    return concat(
        new Uint8Array([0xff, 0xd8]),
        segment(0xe1, concat(bytesOf('Exif\0\0'), bytesOf(EXIF_GPS))),
        ...(opts.extra ?? []),
        segment(0xc0, sof),
        segment(0xda, new Uint8Array([3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0])),
        new Uint8Array([0x12, 0x34, 0xff, 0x00, 0x56]),
        new Uint8Array([0xff, 0xd9]),
        opts.trailer ?? new Uint8Array(0),
    );
}

/** A JPEG comment segment (COM). */
export function jpegComment(text: string): Uint8Array<ArrayBuffer> {
    return segment(0xfe, bytesOf(text));
}

/** A GIF89a: a two-color table, one image block, then the trailer, then `trailer`. */
export function gifFile(width: number, height: number, trailer: Uint8Array = new Uint8Array(0)): Uint8Array<ArrayBuffer> {
    const head = new Uint8Array(13);
    const view = new DataView(head.buffer);
    head.set(bytesOf('GIF89a'), 0);
    view.setUint16(6, width, true);
    view.setUint16(8, height, true);
    head[10] = 0x80;
    const table = new Uint8Array([0, 0, 0, 255, 255, 255]);
    const control = new Uint8Array([0x21, 0xf9, 4, 0, 0, 0, 0, 0]);
    const descriptor = new Uint8Array(10);
    const d = new DataView(descriptor.buffer);
    descriptor[0] = 0x2c;
    d.setUint16(5, width, true);
    d.setUint16(7, height, true);
    const pixels = new Uint8Array([2, 2, 0x4c, 0x01, 0]);
    return concat(head, table, control, descriptor, pixels, new Uint8Array([0x3b]), trailer);
}

/** A lossless WebP of `width` × `height` (its VP8L header only), its RIFF closing the file, then `trailer`. */
export function webpFile(width: number, height: number, trailer: Uint8Array = new Uint8Array(0)): Uint8Array<ArrayBuffer> {
    const data = new Uint8Array(5);
    data[0] = 0x2f;
    new DataView(data.buffer).setUint32(1, ((width - 1) | ((height - 1) << 14)) >>> 0, true);
    const chunk = concat(bytesOf('VP8L'), le32(data.length), data, new Uint8Array(data.length & 1));
    return concat(bytesOf('RIFF'), le32(4 + chunk.length), bytesOf('WEBP'), chunk, trailer);
}

/** A ZIP's End Of Central Directory record with no comment: the last 22 bytes a ZIP reader looks for. */
export function zipDirectoryEnd(): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(22);
    out.set([0x50, 0x4b, 0x05, 0x06], 0);
    return out;
}

/** A ZIP local file header, then the directory end: what a GIFAR or a JPEG-ZIP appends. */
export function zipFile(): Uint8Array<ArrayBuffer> {
    return concat(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), bytesOf('META-INF/MANIFEST.MF'), zipDirectoryEnd());
}

function le32(value: number): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(4);
    new DataView(out.buffer).setUint32(0, value, true);
    return out;
}

/** Where `needle` sits in `bytes`, or -1. */
export function indexOfBytes(bytes: Uint8Array, needle: Uint8Array): number {
    outer: for (let i = 0; i + needle.length <= bytes.length; i++) {
        for (let j = 0; j < needle.length; j++) if (bytes[i + j] !== needle[j]) continue outer;
        return i;
    }
    return -1;
}
