import { describe, expect, it } from 'vitest';

import { rgbToLab, type Rgb } from '../../../../shared/lib/color/cielab';
import { clusterSamples, kmeansLab, maskedAlbedoSamples, mergeNear } from './cluster';

const OPTIONS = { k: 4, iterations: 16, seed: 7, mergeDeltaE: 9, minShare: 0.02 };

function repeat(rgb: Rgb, n: number): Rgb[] {
    return Array.from({ length: n }, () => rgb);
}

/** RGBA bytes from a list of pixels. */
function rgba(pixels: readonly (readonly [number, number, number, number])[]): Uint8Array {
    return Uint8Array.from(pixels.flat());
}

describe('maskedAlbedoSamples', () => {
    it('keeps only the pixels the black and the white backdrop agree on', () => {
        const onBlack = rgba([[10, 20, 30, 255], [20, 25, 30, 255], [0, 0, 0, 255]]);
        const onWhite = rgba([[10, 20, 30, 255], [140, 145, 150, 255], [255, 255, 255, 255]]);
        expect(maskedAlbedoSamples(onBlack, onWhite, 100)).toEqual([[10, 20, 30]]);
    });

    it('lets a tolerance through for rounding', () => {
        const onBlack = rgba([[10, 20, 30, 255]]);
        const onWhite = rgba([[11, 20, 29, 255]]);
        expect(maskedAlbedoSamples(onBlack, onWhite, 100)).toEqual([]);
        expect(maskedAlbedoSamples(onBlack, onWhite, 100, 1)).toEqual([[10, 20, 30]]);
    });

    it('keeps at most the cap, on an even stride across the model', () => {
        const albedo = rgba(Array.from({ length: 100 }, (_, i) => [i, 0, 0, 255] as const));
        const samples = maskedAlbedoSamples(albedo, albedo, 10);
        expect(samples).toHaveLength(10);
        expect(samples.map(([r]) => r)).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90]);
    });

    it('refuses buffers of two sizes', () => {
        expect(() => maskedAlbedoSamples(new Uint8Array(8), new Uint8Array(4), 10)).toThrow();
    });
});

describe('kmeansLab', () => {
    it('finds two well-apart colors as two centers', () => {
        const points = [...repeat([200, 30, 30], 30), ...repeat([30, 30, 200], 10)].map(rgbToLab);
        const centers = kmeansLab(points, 2, 10, 1).sort((p, q) => q.count - p.count);
        expect(centers.map(center => center.count)).toEqual([30, 10]);
        expect(centers[0].lab.L).toBeCloseTo(rgbToLab([200, 30, 30]).L, 5);
    });

    it('returns fewer centers than k when there are fewer colors', () => {
        expect(kmeansLab(repeat([90, 90, 90], 5).map(rgbToLab), 6, 10, 1)).toHaveLength(1);
        expect(kmeansLab([], 6, 10, 1)).toEqual([]);
    });

    it('is the same answer for the same seed', () => {
        const points = Array.from({ length: 200 }, (_, i) => rgbToLab([(i * 37) % 256, (i * 91) % 256, (i * 53) % 256]));
        expect(kmeansLab(points, 5, 12, 42)).toEqual(kmeansLab(points, 5, 12, 42));
    });
});

describe('mergeNear', () => {
    it('merges centers nearer than the limit into their count-weighted mean', () => {
        const merged = mergeNear([
            { lab: { L: 50, a: 0, b: 0 }, count: 3 },
            { lab: { L: 54, a: 0, b: 0 }, count: 1 },
            { lab: { L: 90, a: 0, b: 0 }, count: 2 },
        ], 9);
        expect(merged).toEqual([
            { lab: { L: 51, a: 0, b: 0 }, count: 4 },
            { lab: { L: 90, a: 0, b: 0 }, count: 2 },
        ]);
    });
});

describe('clusterSamples', () => {
    it('gives each color its share of the model, largest first, and drops a speck', () => {
        const samples = [...repeat([120, 72, 40], 60), ...repeat([200, 40, 40], 39), [10, 240, 10] as Rgb];
        const clusters = clusterSamples(samples, OPTIONS);
        expect(clusters.map(cluster => cluster.share)).toEqual([0.6, 0.39]);
    });

    it('answers nothing for a model with no samples', () => {
        expect(clusterSamples([], OPTIONS)).toEqual([]);
    });
});
