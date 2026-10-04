/* global Buffer -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// Minimal dependency-free PNG I/O for the world-map art pipeline.
//
// Writes 8-bit RGBA, non-interlaced. Reads the same, plus 8-bit RGB, grey,
// grey+alpha and indexed (with tRNS) — every shape this pipeline and the
// CDN's object sheets use. Node's built-in zlib does the compression, so the
// package reproduces on any box with Node 22 and nothing installed.
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[n] = c >>> 0;
    }
    return table;
})();

function crc32(buf) {
    let c = 0xffffffff;
    for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
}

/** An RGBA8 image: `{ width, height, data: Uint8Array(width*height*4) }`. */
export function createImage(width, height) {
    return { width, height, data: new Uint8Array(width * height * 4) };
}

export function encodePng(image) {
    const { width, height, data } = image;
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // RGBA
    const stride = width * 4;
    const raw = Buffer.alloc((stride + 1) * height);
    for (let y = 0; y < height; y++) {
        raw[y * (stride + 1)] = 0; // filter: none (deterministic bytes)
        Buffer.from(data.buffer, data.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
    }
    return Buffer.concat([
        SIGNATURE,
        chunk('IHDR', ihdr),
        chunk('IDAT', deflateSync(raw, { level: 9 })),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

export function writePng(path, image) {
    writeFileSync(path, encodePng(image));
}

function paeth(a, b, c) {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    return pb <= pc ? b : c;
}

export function decodePng(buf) {
    if (!buf.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG');
    let pos = 8;
    let width = 0;
    let height = 0;
    let depth = 0;
    let colorType = 0;
    let palette = null;
    let trns = null;
    const idat = [];
    while (pos < buf.length) {
        const len = buf.readUInt32BE(pos);
        const type = buf.toString('ascii', pos + 4, pos + 8);
        const data = buf.subarray(pos + 8, pos + 8 + len);
        if (type === 'IHDR') {
            width = data.readUInt32BE(0);
            height = data.readUInt32BE(4);
            depth = data[8];
            colorType = data[9];
            if (data[12] !== 0) throw new Error('interlaced PNG not supported');
        } else if (type === 'PLTE') palette = data;
        else if (type === 'tRNS') trns = data;
        else if (type === 'IDAT') idat.push(data);
        pos += 12 + len;
    }
    if (depth !== 8) throw new Error(`bit depth ${depth} not supported`);
    const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
    const raw = inflateSync(Buffer.concat(idat));
    const stride = width * channels;
    const pixels = new Uint8Array(stride * height);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
        for (let x = 0; x < stride; x++) {
            const a = x >= channels ? pixels[y * stride + x - channels] : 0;
            const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
            const c = x >= channels && y > 0 ? pixels[(y - 1) * stride + x - channels] : 0;
            const v = line[x];
            const out = [v, v + a, v + b, v + ((a + b) >> 1), v + paeth(a, b, c)][filter];
            pixels[y * stride + x] = out & 0xff;
        }
    }
    const image = createImage(width, height);
    for (let i = 0; i < width * height; i++) {
        const o = i * 4;
        const s = i * channels;
        if (colorType === 6) image.data.set(pixels.subarray(s, s + 4), o);
        else if (colorType === 2) image.data.set([pixels[s], pixels[s + 1], pixels[s + 2], 255], o);
        else if (colorType === 0) image.data.set([pixels[s], pixels[s], pixels[s], 255], o);
        else if (colorType === 4) image.data.set([pixels[s], pixels[s], pixels[s], pixels[s + 1]], o);
        else {
            const idx = pixels[s];
            image.data.set(
                [palette[idx * 3], palette[idx * 3 + 1], palette[idx * 3 + 2], trns && idx < trns.length ? trns[idx] : 255],
                o,
            );
        }
    }
    return image;
}

export function readPng(path) {
    return decodePng(readFileSync(path));
}
