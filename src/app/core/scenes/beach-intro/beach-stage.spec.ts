import { describe, expect, it } from 'vitest';
import { BEACH_STAGE, PLACEHOLDER_BANDS, paintPlaceholderBeach } from './beach-stage';
import { extractWaterMask, isWaterPixel } from '../district/district-water-mask';
import { waterShimmerFrame } from '../district/district-water-shimmer';
import { BALANCE } from '../../../shared/config/balance.config';

/**
 * The placeholder beach, judged on the pixels the scene puts on screen: the
 * water window has to find the sea, all of the sea that moves, and nothing
 * else — the sky shares its hue family, which is the mistake to catch.
 */
const { width, height } = BEACH_STAGE;
const painted = paintPlaceholderBeach(width, height);

describe('the placeholder beach', () => {
    it('fills the stage, opaque, and paints the same beach every visit', () => {
        expect(painted.data.length).toBe(width * height * 4);
        const again = paintPlaceholderBeach(width, height).data;
        // Plain loops: `toEqual` over 900k bytes costs seconds on a busy box.
        let transparent = 0;
        let different = 0;
        for (let at = 0; at < painted.data.length; at++) {
            if (at % 4 === 3 && painted.data[at] !== 255) transparent++;
            if (again[at] !== painted.data[at]) different++;
        }
        expect(transparent).toBe(0);
        expect(different).toBe(0);
    });

    it('fills a whole 1920×1080 canvas at the outdoor zoom', () => {
        expect([width * BEACH_STAGE.zoom, height * BEACH_STAGE.zoom]).toEqual([1920, 1080]);
    });

    it('the water window finds the sea and only the sea', () => {
        const mask = extractWaterMask(painted, BEACH_STAGE.water.mask);
        const { horizon, foam } = PLACEHOLDER_BANDS;
        expect(mask.regions).toHaveLength(1);
        expect(mask.bounds).not.toBeNull();
        expect(mask.bounds!.y).toBeGreaterThanOrEqual(horizon);
        expect(mask.bounds!.y + mask.bounds!.h).toBeLessThanOrEqual(foam + 6);
        // Most of the open sea moves — the shoreline keeps its erosion.
        expect(mask.px).toBeGreaterThan(width * (foam - horizon) * 0.8);
        for (let y = 0; y < horizon; y++) {
            for (let x = 0; x < width; x++) {
                const at = (y * width + x) * 4;
                const d = painted.data;
                if (isWaterPixel(d[at], d[at + 1], d[at + 2], BEACH_STAGE.water.mask)) {
                    throw new Error(`sky pixel (${x},${y}) reads as water`);
                }
            }
        }
    });

    it('paints the sea one flat colour under its glints, so the shimmer has no grid', () => {
        // Anything in the water window that is not the surface colour fades
        // in 16px cells; only glints (brighter than the surface) may differ.
        const mask = extractWaterMask(painted, BEACH_STAGE.water.mask);
        const surface = BEACH_STAGE.water.surface;
        let darker = 0;
        for (let i = 0; i < mask.data.length; i++) {
            if (!mask.data[i]) continue;
            const at = i * 4;
            if (painted.data[at] < surface[0] || painted.data[at + 2] < surface[2]) darker++;
        }
        expect(darker).toBe(0);
    });

    it('has glints for the shimmer to breathe, densest under the sun', () => {
        const mask = extractWaterMask(painted, BEACH_STAGE.water.mask);
        const surface = BEACH_STAGE.water.surface;
        const frames = [0, BALANCE.districtWaterShimmerFrames / 2].map(frame =>
            waterShimmerFrame(painted, mask, surface, frame),
        );
        let moving = 0;
        for (let at = 0; at < frames[0].length; at++) if (frames[0][at] !== frames[1][at]) moving++;
        expect(moving).toBeGreaterThan(1000);

        const glintsIn = (x0: number, x1: number): number => {
            let count = 0;
            for (let y = PLACEHOLDER_BANDS.horizon; y < PLACEHOLDER_BANDS.foam; y++) {
                for (let x = x0; x < x1; x++) {
                    const at = (y * width + x) * 4;
                    if (painted.data[at] > surface[0] + 40) count++;
                }
            }
            return count;
        };
        const sun = PLACEHOLDER_BANDS.sun.x;
        expect(glintsIn(sun - 30, sun + 30)).toBeGreaterThan(glintsIn(40, 100) * 4);
    });

    it('lays the hero and the Partner on dry sand, and their ways in and out off the stage', () => {
        for (const point of [BEACH_STAGE.hero, BEACH_STAGE.partnerStop, BEACH_STAGE.parentStop]) {
            expect(point.x).toBeGreaterThan(0);
            expect(point.x).toBeLessThan(width);
            expect(point.y).toBeGreaterThan(PLACEHOLDER_BANDS.dry);
            expect(point.y).toBeLessThan(height);
        }
        expect(BEACH_STAGE.partnerEntry.x).toBeGreaterThan(width);
        // The story box covers the bottom quarter of the canvas for most of
        // the scene; a sprite's feet there would be a body under the dialog
        // (the first runtime pass, 2026-10-13, staged both under it).
        const boxTop = height * 0.75;
        for (const point of [BEACH_STAGE.hero, BEACH_STAGE.partnerStop, BEACH_STAGE.partnerEntry, BEACH_STAGE.parentStop]) {
            expect(point.y).toBeLessThan(boxTop - 24);
        }
        expect(BEACH_STAGE.exit.x).toBeLessThan(0);
        // Smeargle comes from town and stops on the town side of the pair.
        expect(BEACH_STAGE.parentStop.x).toBeLessThan(BEACH_STAGE.hero.x);
        // The Partner walks in along the wet sand, never through the sea.
        expect(BEACH_STAGE.partnerEntry.y).toBeGreaterThan(PLACEHOLDER_BANDS.foam + 6);
        expect(BEACH_STAGE.partnerEntry.y).toBeLessThan(PLACEHOLDER_BANDS.dry - 4);
    });
});
