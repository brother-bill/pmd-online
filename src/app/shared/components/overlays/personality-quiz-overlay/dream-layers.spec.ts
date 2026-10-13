import { describe, expect, it } from 'vitest';
import { DREAM_BACK, DREAM_FRONT, dreamLayerBackground, dreamLayerSvg } from './dream-layers';

describe('dream layers', () => {
    for (const [name, layer] of [['back', DREAM_BACK], ['front', DREAM_FRONT]] as const) {
        it(`${name}: keeps the old strip's size, so the overlay's percentage scroll keeps its speed`, () => {
            const svg = dreamLayerSvg(layer);
            expect(svg).toContain(`width="${layer.width}" height="${layer.height}"`);
            expect(layer.height).toBe(240);
            // Whole waves in whole-pixel cells: the image repeats without a seam.
            expect(Number.isInteger(layer.width / layer.waves)).toBe(true);
            expect(svg).toContain(`<pattern id="w" width="${layer.width / layer.waves}"`);
        });

        it(`${name}: draws the outermost shade first, each inside the last, and all of it inside the tile`, () => {
            const heights = layer.bands.map(band => band.height);
            expect([...heights].sort((a, b) => b - a)).toEqual(heights);
            const fills = [...dreamLayerSvg(layer).matchAll(/<path d="[^"]+" fill="(#[0-9a-f]{6})"/g)].map(m => m[1]);
            expect(fills).toEqual(layer.bands.map(band => band.colour));
            // The widest band still fits the tile at the wave's peak.
            expect(layer.centre - layer.amplitude - heights[0] / 2).toBeGreaterThanOrEqual(0);
            expect(layer.centre + layer.amplitude + heights[0] / 2).toBeLessThanOrEqual(layer.height);
        });

        it(`${name}: the wave starts and ends each cell at the same height, so cells meet`, () => {
            const path = /d="M([^"]+)"/.exec(dreamLayerSvg(layer))![1];
            const points = path.split('L').map(point => point.split(',').map(Number));
            const period = layer.width / layer.waves;
            const at = (x: number) => points.find(([px]) => Math.abs(px - x) < 1e-6)![1];
            expect(at(0)).toBeCloseTo(at(period), 6);
            expect(at(-period)).toBeCloseTo(at(2 * period), 6);
        });
    }

    it('is an inline image, so the quiz fetches nothing for its background', () => {
        const css = dreamLayerBackground(DREAM_BACK);
        expect(css.startsWith('url("data:image/svg+xml,')).toBe(true);
        expect(decodeURIComponent(css.slice('url("data:image/svg+xml,'.length, -2))).toBe(dreamLayerSvg(DREAM_BACK));
    });
});
