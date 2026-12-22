// Colors to and from a position on the painting's sea ramp.
//
// The painting's water is six flat colors mixed by a 4x4 Bayer grid
// (`rampPick` in pipeline/paint-backdrop.mjs). An animation model smears that
// grid, so a drawn frame is read as a position on the ramp (2.4 is a bit past
// the third color) and then mixed again on the same grid. A pixel the model
// left alone comes back as the painting's own color.
import { bayer, clamp, hex, lerp } from '../../pipeline/raster.mjs';
import { toLab } from '../../pipeline/finish.mjs';
import { SEA } from './region.mjs';

const RAMP_RGB = SEA.map(hex);
const RAMP_LAB = RAMP_RGB.map(toLab);

/** Where a color sits on the ramp: the nearest point on the line through its six colors. */
export function rampPosition(rgb) {
    const p = toLab(rgb);
    let best = Infinity;
    let at = 0;
    for (let i = 0; i < RAMP_LAB.length - 1; i++) {
        const a = RAMP_LAB[i];
        const d = RAMP_LAB[i + 1].map((v, k) => v - a[k]);
        const len = d.reduce((sum, v) => sum + v * v, 0);
        const t = clamp(d.reduce((sum, v, k) => sum + v * (p[k] - a[k]), 0) / len, 0, 1);
        const off = d.reduce((sum, v, k) => sum + (a[k] + v * t - p[k]) ** 2, 0);
        if (off < best) {
            best = off;
            at = i + t;
        }
    }
    return at;
}

/** The ramp color for a position at a painting pixel, mixed as the painter mixes it. */
export function dithered(position, x, y) {
    const v = clamp(position + (bayer(x, y) - 0.5) * 0.85, 0, SEA.length - 1);
    return RAMP_RGB[Math.round(v)];
}

/** The unmixed color for a position, for the smooth guide. */
export function blended(position) {
    const i = Math.min(Math.floor(position), SEA.length - 2);
    return RAMP_RGB[i].map((v, k) => Math.round(lerp(v, RAMP_RGB[i + 1][k], position - i)));
}
