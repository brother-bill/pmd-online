/**
 * The camp world's noise (ticket #3338): a hashed value noise and its fbm,
 * the camp vertical slice's, so the hills, the ground colours and the
 * scatter land where the slice put them for the same input. Pure and
 * deterministic: no three.js, no `Math.random`. A seeded STREAM is
 * `mulberry32` from `@singularity/pmd-contracts`, never a copy here.
 */
import { clamp01 } from '../../../../shared/lib/util/clamp';

/** A lattice point's hash, in [0, 1). */
export function hash2(i: number, j: number): number {
    let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}

/** Smooth value noise over the integer lattice, in [-1, 1]. */
export function valueNoise(x: number, y: number): number {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = x - i;
    const fy = y - j;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = hash2(i, j);
    const b = hash2(i + 1, j);
    const c = hash2(i, j + 1);
    const d = hash2(i + 1, j + 1);
    return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}

/** Fractal sum of `octaves` value noises, each twice the frequency and half the amplitude. */
export function fbm(x: number, y: number, octaves = 4): number {
    let sum = 0;
    let amplitude = 0.5;
    let frequency = 1;
    for (let k = 0; k < octaves; k++) {
        sum += amplitude * valueNoise(x * frequency + k * 17.3, y * frequency - k * 9.1);
        frequency *= 2;
        amplitude *= 0.5;
    }
    return sum;
}

/**
 * The most `fbm(x, y, octaves)` reaches either way: `valueNoise` lies in
 * [-1, 1], and the octaves' amplitudes sum to 1 - 0.5^octaves (0.75 for two).
 */
export const fbmBound = (octaves = 4) => 1 - 0.5 ** octaves;

/** A cheap 3D noise from three 2D ones, for bumping a rock or a canopy core. */
export function noise3(x: number, y: number, z: number): number {
    return (valueNoise(x, y) + valueNoise(y + 31.7, z) + valueNoise(z - 17.1, x)) / 3;
}

/** Hermite step of `x` from `edge0` to `edge1`, clamped to [0, 1]. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
    const t = clamp01((x - edge0) / (edge1 - edge0));
    return t * t * (3 - 2 * t);
}

export function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}
