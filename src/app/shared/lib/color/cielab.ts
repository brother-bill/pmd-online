/**
 * sRGB to CIELAB and back (D65 white, the sRGB primaries), for the material
 * audit and the furniture palette (`furniture-palette.config.ts`). Lab is where the audit measures how far apart two colors look: a
 * CIE76 distance (`deltaE`) of about 2 is the smallest a viewer notices,
 * and the audit's merge distance is several times that.
 */

export interface Lab {
    readonly L: number;
    readonly a: number;
    readonly b: number;
}

/** An sRGB color, each channel 0 to 255. */
export type Rgb = readonly [number, number, number];

/** D65 reference white, Y = 1. */
const WHITE = { x: 0.95047, y: 1, z: 1.08883 } as const;
const EPSILON = 216 / 24389;
const KAPPA = 24389 / 27;

function toLinear(channel: number): number {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function fromLinear(linear: number): number {
    const c = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, c)) * 255);
}

function f(t: number): number {
    return t > EPSILON ? Math.cbrt(t) : (KAPPA * t + 16) / 116;
}

function fInverse(t: number): number {
    const cube = t * t * t;
    return cube > EPSILON ? cube : (116 * t - 16) / KAPPA;
}

export function rgbToLab([r8, g8, b8]: Rgb): Lab {
    const r = toLinear(r8);
    const g = toLinear(g8);
    const b = toLinear(b8);
    const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / WHITE.x;
    const y = (0.2126729 * r + 0.7151522 * g + 0.072175 * b) / WHITE.y;
    const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / WHITE.z;
    const fx = f(x);
    const fy = f(y);
    const fz = f(z);
    return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

/** Back to sRGB, each channel rounded and clamped into 0 to 255 (a Lab outside the gamut lands on its edge). */
export function labToRgb({ L, a, b }: Lab): Rgb {
    const fy = (L + 16) / 116;
    const fx = fy + a / 500;
    const fz = fy - b / 200;
    const x = fInverse(fx) * WHITE.x;
    const y = (L > KAPPA * EPSILON ? fy * fy * fy : L / KAPPA) * WHITE.y;
    const z = fInverse(fz) * WHITE.z;
    return [
        fromLinear(3.2404542 * x - 1.5371385 * y - 0.4985314 * z),
        fromLinear(-0.969266 * x + 1.8760108 * y + 0.041556 * z),
        fromLinear(0.0556434 * x - 0.2040259 * y + 1.0572252 * z),
    ];
}

/** CIE76: the straight-line distance in Lab. */
export function deltaE(p: Lab, q: Lab): number {
    return Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b);
}

/** Lab's polar form: chroma C* and hue h° (degrees, 0 to 360 from +a* toward +b*). */
export function labToLch({ L, a, b }: Lab): { readonly L: number; readonly C: number; readonly h: number } {
    const h = (Math.atan2(b, a) * 180) / Math.PI;
    return { L, C: Math.hypot(a, b), h: h < 0 ? h + 360 : h };
}

/** `#rrggbb`, lower case. */
export function rgbToHex([r, g, b]: Rgb): string {
    return `#${[r, g, b].map(channel => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
}

/** `#rrggbb` (either case) back to its channels; anything else is an error, never a guess. */
export function hexToRgb(hex: string): Rgb {
    const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    if (!match) throw new Error(`not a #rrggbb color: ${hex}`);
    return [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)];
}
