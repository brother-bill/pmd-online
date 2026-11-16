import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import type { GrayImage } from '../app/features/home/view-3d/camp/camp-heightfield';
import { decodePng } from '../app/shared/lib/wardrobe/wardrobe-art';

/**
 * A committed 8-bit greyscale PNG (a camp heightmap, `public/maps/heightmaps/`)
 * as the bytes `decodeCampHeightfield` takes, for a spec or a script that
 * wants to read what `author-camp-heightmap.ts` wrote.
 *
 * The decoder is the wardrobe's `decodePng`, which already reads every
 * colour type into RGBA; this only insists on the one the heightmap
 * contract names — colour type 0 at 8 bits — and keeps one channel. A PNG
 * saved by an editor as RGB would still DECODE, and would still be wrong,
 * so the check is on the header rather than on the pixels coming out equal.
 */

const IHDR_BIT_DEPTH = 24;
const IHDR_COLOUR_TYPE = 25;

export function decodeGrayPng(bytes: Uint8Array): GrayImage {
    const bitDepth = bytes[IHDR_BIT_DEPTH];
    const colourType = bytes[IHDR_COLOUR_TYPE];
    if (colourType !== 0 || bitDepth !== 8) {
        throw new Error(`expected an 8-bit greyscale PNG (colour type 0), got colour type ${colourType} at ${bitDepth} bits`);
    }
    const { width, height, data } = decodePng(bytes, buffer => new Uint8Array(inflateSync(buffer)));
    const gray = new Uint8Array(width * height);
    for (let i = 0; i < gray.length; i++) gray[i] = data[i * 4];
    return { w: width, h: height, data: gray };
}

export function readGrayPng(path: string): GrayImage {
    return decodeGrayPng(new Uint8Array(readFileSync(path)));
}
