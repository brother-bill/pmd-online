import { mulberry32 } from '@singularity/pmd-contracts';

import { deltaE, rgbToLab, type Lab, type Rgb } from '../../../../shared/lib/color/cielab';

/**
 * The material audit's clustering: a model's albedo pixels, the backdrop
 * masked out, gathered into a handful of colors in CIELAB (k-means, seeded,
 * so the same pixels always give the same clusters), with the share of the
 * model each one covers.
 */

/** One sampled color of a model and how much of it it covers. */
export interface LabCluster {
    readonly lab: Lab;
    /** Samples in it. */
    readonly count: number;
    /** `count` over every sample of the model, 0 to 1. */
    readonly share: number;
}

export interface ClusterOptions {
    readonly k: number;
    readonly iterations: number;
    readonly seed: number;
    /** Clusters nearer than this (CIE76) are merged into one. */
    readonly mergeDeltaE: number;
    /** A cluster under this share is dropped from the answer. */
    readonly minShare: number;
}

/**
 * The model's pixels from the albedo pass, drawn twice: once over a black
 * backdrop and once over a white one. A pixel the two agree on is the
 * model's alone; one they disagree on took some of the backdrop (a
 * coverage edge, a cut-out leaf's fringe, glass), so it is left out. The
 * kept ones are taken on an even stride that keeps at most `maxSamples`.
 * Both buffers are RGBA, one pixel every four bytes, the same size.
 */
export function maskedAlbedoSamples(
    onBlack: ArrayLike<number>,
    onWhite: ArrayLike<number>,
    maxSamples: number,
    tolerance = 0,
): Rgb[] {
    if (onBlack.length !== onWhite.length) throw new Error(`albedo passes of ${onBlack.length} and ${onWhite.length} bytes`);
    const covered: number[] = [];
    for (let i = 0; i < onBlack.length; i += 4) {
        if (
            Math.abs(onBlack[i] - onWhite[i]) <= tolerance
            && Math.abs(onBlack[i + 1] - onWhite[i + 1]) <= tolerance
            && Math.abs(onBlack[i + 2] - onWhite[i + 2]) <= tolerance
        ) covered.push(i);
    }
    const stride = Math.max(1, covered.length / Math.max(1, maxSamples));
    const samples: Rgb[] = [];
    for (let s = 0; s < covered.length && samples.length < maxSamples; s += stride) {
        const i = covered[Math.floor(s)];
        samples.push([onBlack[i], onBlack[i + 1], onBlack[i + 2]]);
    }
    return samples;
}

/** Each sample in Lab, each distinct color converted once. */
export function samplesToLab(samples: readonly Rgb[]): Lab[] {
    const cache = new Map<number, Lab>();
    return samples.map(rgb => {
        const key = (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
        let lab = cache.get(key);
        if (!lab) {
            lab = rgbToLab(rgb);
            cache.set(key, lab);
        }
        return lab;
    });
}

function squared(p: Lab, q: Lab): number {
    const dL = p.L - q.L;
    const da = p.a - q.a;
    const db = p.b - q.b;
    return dL * dL + da * da + db * db;
}

function nearest(point: Lab, centers: readonly Lab[]): number {
    let best = 0;
    let bestD = Infinity;
    for (let c = 0; c < centers.length; c++) {
        const d = squared(point, centers[c]);
        if (d < bestD) {
            bestD = d;
            best = c;
        }
    }
    return best;
}

/**
 * k-means over `points` in Lab, seeded with k-means++ (each next center
 * drawn in proportion to its squared distance from the nearest one taken),
 * so it is the same answer for the same input. Fewer than `k` centers come
 * back when there are fewer distinct colors. Each center's sample count is
 * beside it; an empty center is dropped.
 */
export function kmeansLab(points: readonly Lab[], k: number, iterations: number, seed: number): { lab: Lab; count: number }[] {
    if (!points.length || k <= 0) return [];
    const random = mulberry32(seed);
    const centers: Lab[] = [points[Math.floor(random() * points.length)]];
    const nearestD = points.map(point => squared(point, centers[0]));
    while (centers.length < k) {
        const total = nearestD.reduce((sum, d) => sum + d, 0);
        if (total <= 0) break;
        let pick = random() * total;
        let index = 0;
        while (index < points.length - 1 && pick >= nearestD[index]) {
            pick -= nearestD[index];
            index += 1;
        }
        const center = points[index];
        centers.push(center);
        for (let i = 0; i < points.length; i++) nearestD[i] = Math.min(nearestD[i], squared(points[i], center));
    }

    const assignment = new Int32Array(points.length).fill(-1);
    for (let round = 0; round < Math.max(1, iterations); round++) {
        let moved = false;
        for (let i = 0; i < points.length; i++) {
            const c = nearest(points[i], centers);
            if (assignment[i] !== c) {
                assignment[i] = c;
                moved = true;
            }
        }
        const sums = centers.map(() => ({ L: 0, a: 0, b: 0, n: 0 }));
        for (let i = 0; i < points.length; i++) {
            const sum = sums[assignment[i]];
            sum.L += points[i].L;
            sum.a += points[i].a;
            sum.b += points[i].b;
            sum.n += 1;
        }
        sums.forEach((sum, c) => {
            if (sum.n) centers[c] = { L: sum.L / sum.n, a: sum.a / sum.n, b: sum.b / sum.n };
        });
        if (!moved && round > 0) break;
    }
    const counts = centers.map(() => 0);
    for (let i = 0; i < points.length; i++) counts[assignment[i]] += 1;
    return centers.map((lab, c) => ({ lab, count: counts[c] })).filter(center => center.count > 0);
}

/** Merge the nearest pair while it is nearer than `limit` (CIE76): the merged center is their count-weighted mean. */
export function mergeNear(centers: readonly { lab: Lab; count: number }[], limit: number): { lab: Lab; count: number }[] {
    const merged = centers.map(center => ({ ...center }));
    for (;;) {
        let pair: [number, number] | null = null;
        let best = limit;
        for (let i = 0; i < merged.length; i++) {
            for (let j = i + 1; j < merged.length; j++) {
                const d = deltaE(merged[i].lab, merged[j].lab);
                if (d < best) {
                    best = d;
                    pair = [i, j];
                }
            }
        }
        if (!pair) return merged;
        const [i, j] = pair;
        const p = merged[i];
        const q = merged[j];
        const n = p.count + q.count;
        merged[i] = {
            lab: {
                L: (p.lab.L * p.count + q.lab.L * q.count) / n,
                a: (p.lab.a * p.count + q.lab.a * q.count) / n,
                b: (p.lab.b * p.count + q.lab.b * q.count) / n,
            },
            count: n,
        };
        merged.splice(j, 1);
    }
}

/**
 * A model's colors: its samples clustered (`kmeansLab`), near clusters
 * merged (`mergeNear`), each given its share of every sample, the ones
 * under `minShare` dropped, largest first.
 */
export function clusterSamples(samples: readonly Rgb[], options: ClusterOptions): LabCluster[] {
    if (!samples.length) return [];
    const points = samplesToLab(samples);
    const centers = mergeNear(kmeansLab(points, options.k, options.iterations, options.seed), options.mergeDeltaE);
    return centers
        .map(center => ({ lab: center.lab, count: center.count, share: center.count / points.length }))
        .filter(cluster => cluster.share >= options.minShare)
        .sort((p, q) => q.count - p.count);
}
