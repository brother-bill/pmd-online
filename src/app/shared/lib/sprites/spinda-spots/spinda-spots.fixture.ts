import type { OffsetFrame } from '../accessory-pose';
import { SPINDA_PORTRAIT_RAMPS, SPINDA_SPRITE_RAMPS } from './spot-ramps';
import type { SpindaCoat, SpotRamps } from './spot-ramps';

/**
 * A small synthetic Spinda for the painter's specs, drawn in a coat's own
 * ramps: a head and a body with a black outline, the three fur shades (the
 * rim shade beside the outline, mid fur low on the head and body, light fur
 * elsewhere), two ears and two hands in the light spot shade drawn against
 * the silhouette's edge, two eyes (an outline ring round the darkest spot
 * shade), and two stock spots on the face, one light and one mid. It is
 * symmetric about x = 16 but for the stock spots.
 *
 * The head dot sits at (14, 21), so a DOWN frame's head (`SPINDA_HEAD[0]`:
 * dx 1.5, dy -4.5, rx 8, ry 6) is centered on (16, 17).
 */

export const FIXTURE_W = 32;
export const FIXTURE_H = 40;
export const FIXTURE_DOT = { x: 14, y: 21 } as const;
/** The head the fixture is drawn with (a little larger than the painter's ellipse, as SpriteCollab's heads are). */
const HEAD = { cx: 16, cy: 17, rx: 9.5, ry: 7.5 };
const BODY = { cx: 16, cy: 30, rx: 7.5, ry: 7 };
const EARS = [{ cx: 9.5, cy: 10, rx: 3, ry: 4 }, { cx: 22.5, cy: 10, rx: 3, ry: 4 }];
/** Eye centers: an outline ring round one pixel of the darkest spot shade. */
export const FIXTURE_EYES = [{ x: 13, y: 17 }, { x: 18, y: 17 }] as const;

export type FixturePart = 'empty' | 'outline' | 'fur' | 'ear' | 'hand' | 'eye-ring' | 'eye' | 'spot-light' | 'spot-mid';

const inside = (e: { cx: number; cy: number; rx: number; ry: number }, x: number, y: number) => {
    const nx = (x + 0.5 - e.cx) / e.rx;
    const ny = (y + 0.5 - e.cy) / e.ry;
    return nx * nx + ny * ny <= 1;
};

/** What each pixel of the fixture is, row by row. */
export function fixtureParts(stockSpots = true): FixturePart[] {
    const silhouette = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < FIXTURE_W && y < FIXTURE_H && (inside(HEAD, x, y) || inside(BODY, x, y) || EARS.some(e => inside(e, x, y)));
    const parts: FixturePart[] = [];
    for (let y = 0; y < FIXTURE_H; y++) {
        for (let x = 0; x < FIXTURE_W; x++) {
            if (!silhouette(x, y)) parts.push('empty');
            else if (!silhouette(x + 1, y) || !silhouette(x - 1, y) || !silhouette(x, y + 1) || !silhouette(x, y - 1)) parts.push('outline');
            else if (!inside(HEAD, x, y) && EARS.some(e => inside(e, x, y))) parts.push('ear');
            else if (!inside(HEAD, x, y) && y >= 28 && y <= 30 && (x <= 10 || x >= 21)) parts.push('hand');
            else parts.push('fur');
        }
    }
    const put = (x: number, y: number, part: FixturePart) => {
        parts[y * FIXTURE_W + x] = part;
    };
    for (const eye of FIXTURE_EYES) {
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) put(eye.x + dx, eye.y + dy, dx || dy ? 'eye-ring' : 'eye');
    }
    if (stockSpots) {
        for (let y = 12; y <= 14; y++) for (let x = 11; x <= 13; x++) put(x, y, 'spot-light');
        for (let y = 19; y <= 20; y++) for (let x = 19; x <= 21; x++) put(x, y, 'spot-mid');
    }
    return parts;
}

/** One pixel's color in a coat's ramps, or null for a transparent one. */
function colorOf(part: FixturePart, x: number, y: number, parts: readonly FixturePart[], ramps: SpotRamps): number | null {
    switch (part) {
        case 'empty':
            return null;
        case 'outline':
        case 'eye-ring':
            return ramps.outline;
        case 'ear':
        case 'hand':
        case 'spot-light':
            return ramps.spot[0];
        case 'spot-mid':
            return ramps.spot[1];
        case 'eye':
            return ramps.spot[ramps.spot.length - 1];
        case 'fur': {
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) if (parts[(y + dy) * FIXTURE_W + x + dx] === 'outline') return ramps.fur[2];
            }
            return y >= 20 ? ramps.fur[1] : ramps.fur[0];
        }
    }
}

/** The fixture's RGBA pixels in one coat, `count` copies side by side (an atlas of `count` frames). */
export function fixturePixels(coat: SpindaCoat, count = 1, stockSpots = true): Uint8ClampedArray {
    const ramps = SPINDA_SPRITE_RAMPS[coat];
    const parts = fixtureParts(stockSpots);
    const width = FIXTURE_W * count;
    const out = new Uint8ClampedArray(width * FIXTURE_H * 4);
    for (let y = 0; y < FIXTURE_H; y++) {
        for (let x = 0; x < FIXTURE_W; x++) {
            const c = colorOf(parts[y * FIXTURE_W + x], x, y, parts, ramps);
            if (c === null) continue;
            for (let k = 0; k < count; k++) {
                const i = (y * width + k * FIXTURE_W + x) * 4;
                out[i] = (c >> 16) & 255;
                out[i + 1] = (c >> 8) & 255;
                out[i + 2] = c & 255;
                out[i + 3] = 255;
            }
        }
    }
    return out;
}

/** The fixture frame's dots: the head dot only. */
export const FIXTURE_OFFSETS: OffsetFrame = { black: [{ x: FIXTURE_DOT.x, y: FIXTURE_DOT.y }] };

/** Re-color pixels from one coat's sprite ramps into another's (fur for fur, spot for spot, shade for shade). */
export function recolor(pixels: Uint8ClampedArray, from: SpindaCoat, to: SpindaCoat, table: 'sprite' | 'portrait' = 'sprite'): Uint8ClampedArray {
    const rampsOf = table === 'sprite' ? SPINDA_SPRITE_RAMPS : SPINDA_PORTRAIT_RAMPS;
    const a = rampsOf[from];
    const b = rampsOf[to];
    const map = new Map<number, number>();
    a.fur.forEach((c, k) => map.set(c, b.fur[k]));
    a.spot.forEach((c, k) => map.set(c, b.spot[k]));
    map.set(a.outline, b.outline);
    const out = new Uint8ClampedArray(pixels);
    for (let i = 0; i < out.length; i += 4) {
        if (!out[i + 3]) continue;
        const c = map.get((out[i] << 16) | (out[i + 1] << 8) | out[i + 2]);
        if (c === undefined) continue;
        out[i] = (c >> 16) & 255;
        out[i + 1] = (c >> 8) & 255;
        out[i + 2] = c & 255;
    }
    return out;
}

/** FNV-1a over the bytes, as 8 hex digits: a pin for a painted frame. */
export function pixelHash(pixels: Uint8ClampedArray | Uint8Array): string {
    let h = 0x811c9dc5;
    for (const byte of pixels) {
        h ^= byte;
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
}

/** The RGB of pixel (x, y) in an atlas `width` wide, or null when it is transparent. */
export function rgbAtPixel(pixels: Uint8ClampedArray | Uint8Array, width: number, x: number, y: number): number | null {
    const i = (y * width + x) * 4;
    return pixels[i + 3] ? (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2] : null;
}
