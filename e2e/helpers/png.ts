import { inflateSync } from 'node:zlib';

/** A decoded PNG: 8-bit RGBA, row-major, four bytes per pixel. */
export interface DecodedPng {
    width: number;
    height: number;
    rgba: Uint8Array;
}

/**
 * Decode the PNG `page.screenshot()` returns, in Node.
 *
 * A screenshot decoded inside the page (`createImageBitmap` + a 2D
 * canvas) costs ~0.6s a cut on a software-GL runner, on the same main
 * thread the game is drawing on. Chromium's screenshots are 8-bit,
 * non-interlaced RGB or RGBA, which is all this reads. It throws on
 * anything else rather than guessing.
 */
export function decodePng(buffer: Buffer): DecodedPng {
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (!signature.every((byte, i) => buffer[i] === byte)) throw new Error('decodePng: not a PNG');
    let width = 0;
    let height = 0;
    let channels = 0;
    const idat: Buffer[] = [];
    for (let at = 8; at < buffer.length; ) {
        const length = buffer.readUInt32BE(at);
        const type = buffer.toString('latin1', at + 4, at + 8);
        const data = buffer.subarray(at + 8, at + 8 + length);
        if (type === 'IHDR') {
            width = data.readUInt32BE(0);
            height = data.readUInt32BE(4);
            const [depth, colour, , , interlace] = [data[8], data[9], data[10], data[11], data[12]];
            channels = colour === 6 ? 4 : colour === 2 ? 3 : 0;
            if (depth !== 8 || channels === 0 || interlace !== 0) {
                throw new Error(`decodePng: unsupported depth ${depth} / colour ${colour} / interlace ${interlace}`);
            }
        } else if (type === 'IDAT') {
            idat.push(data);
        } else if (type === 'IEND') {
            break;
        }
        at += 12 + length;
    }
    const raw = inflateSync(Buffer.concat(idat));
    const stride = width * channels;
    const rows = new Uint8Array(height * stride);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        const src = y * (stride + 1) + 1;
        const out = y * stride;
        for (let x = 0; x < stride; x++) {
            const a = x >= channels ? rows[out + x - channels] : 0;
            const b = y > 0 ? rows[out - stride + x] : 0;
            const c = x >= channels && y > 0 ? rows[out - stride + x - channels] : 0;
            let predictor: number;
            switch (filter) {
                case 0: predictor = 0; break;
                case 1: predictor = a; break;
                case 2: predictor = b; break;
                case 3: predictor = (a + b) >> 1; break;
                case 4: {
                    const p = a + b - c;
                    const pa = Math.abs(p - a);
                    const pb = Math.abs(p - b);
                    const pc = Math.abs(p - c);
                    predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
                    break;
                }
                default:
                    throw new Error(`decodePng: bad filter ${filter} on row ${y}`);
            }
            rows[out + x] = (raw[src + x] + predictor) & 0xff;
        }
    }
    if (channels === 4) return { width, height, rgba: rows };
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0, j = 0; i < rows.length; i += 3, j += 4) {
        rgba[j] = rows[i];
        rgba[j + 1] = rows[i + 1];
        rgba[j + 2] = rows[i + 2];
        rgba[j + 3] = 255;
    }
    return { width, height, rgba };
}
