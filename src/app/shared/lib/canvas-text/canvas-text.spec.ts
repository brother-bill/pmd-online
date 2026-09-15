import { describe, expect, it } from 'vitest';
import { RASTER_GRID_PX, worldTextRaster } from './canvas-text';

/**
 * The raster rule behind every world label and every chat bubble (W7a).
 *
 * The owner's 2026-09-15 playtest was "the chat bubbles I am seeing are a
 * little blurry", and the cause was arithmetic, not art: callers computed
 * `Math.round(zoom × scale × devicePixelRatio)` themselves. Two things are
 * wrong with that and both are pinned here.
 *
 * 1. **dpr is not a term.** The game canvas is a FIXED backing store
 *    (`scale: { width: 1920, height: 1080, mode: FIT }`), and Phaser's
 *    ScaleManager never reads `devicePixelRatio`. Camera zoom is the entire
 *    world-px → canvas-px conversion; multiplying by dpr asks for a raster
 *    denser than the canvas can hold, and `pixelArt: true` pins Text to
 *    NEAREST, so the surplus is dropped rather than downsampled.
 * 2. **The resolution must be whole.** `Text.updateText()` does
 *    `canvas.width = w * resolution`, which the DOM truncates, while
 *    `frame.setSize()` keeps the fractional value — so a fractional
 *    resolution leaves the quad sampling past the texture's last column.
 *
 * The one invariant every case below re-checks: 16 × resolution (texels in
 * the raster) === sizeWorldPx × zoom (pixels it covers on the canvas).
 */

/** Float slack: `sizeWorldPx` is 16 × resolution / zoom and 32/3 is not exact. */
const EPSILON = 1e-9;

describe('worldTextRaster — one texel per canvas pixel', () => {
    it('leaves the hub alone: zoom 4, size 8 is already exact', () => {
        // The square's own numbers (HUB_DESCRIPTOR.zoom 4, bubbles at 8).
        const raster = worldTextRaster(4, 8);
        expect(raster.resolution).toBe(2);
        expect(raster.sizeWorldPx).toBe(8);
        expect(raster.scale).toBe(0.5);
    });

    it('snaps the districts, where size 8 at zoom 3 was never legal', () => {
        // doc 32 §2's rule is "pick sizes where zoom × size/16 is an
        // integer", and 3 × 8/16 = 1.5 is not one. The old code rounded that
        // to 2 and NEAREST threw away every fourth texel row.
        const raster = worldTextRaster(3, 8);
        expect(raster.resolution).toBe(2);
        expect(raster.sizeWorldPx).toBeCloseTo(32 / 3, 10);
    });

    it('brings the dungeon back down from 5x over-rasterised', () => {
        // dungeon.scene.ts asked for `ceil(5 × dpr)` — 80 texels drawn across
        // 40 canvas px at the default zoom 5.
        const raster = worldTextRaster(5, 8);
        expect(raster.resolution).toBe(3);
        expect(raster.sizeWorldPx).toBeCloseTo(9.6, 10);
    });

    it('never returns a fractional resolution, at any zoom or size', () => {
        for (let zoom = 1; zoom <= 10; zoom++) {
            for (const size of [4, 6, 7, 8, 10, 12, 16, 24, 32]) {
                const raster = worldTextRaster(zoom, size);
                expect(
                    Number.isInteger(raster.resolution),
                    `zoom ${zoom} size ${size} rasterised at ${raster.resolution}`,
                ).toBe(true);
                expect(raster.resolution).toBeGreaterThanOrEqual(1);
            }
        }
    });

    it('holds 16 x resolution === sizeWorldPx x zoom everywhere', () => {
        // THE invariant. A bubble whose metrics break it is a blurry bubble.
        for (let zoom = 1; zoom <= 10; zoom += 0.5) {
            for (const size of [4, 6, 7, 8, 10, 12, 16, 24, 32]) {
                const { resolution, sizeWorldPx } = worldTextRaster(zoom, size);
                expect(
                    Math.abs(RASTER_GRID_PX * resolution - sizeWorldPx * zoom),
                    `zoom ${zoom} size ${size}`,
                ).toBeLessThan(EPSILON);
            }
        }
    });

    it('is idempotent — feeding back the snapped size changes nothing', () => {
        // createSpeechBubble resolves the raster, then hands the snapped size
        // to addWorldText, which resolves it again. The second pass must not
        // drift, or the text and the box it is measured into disagree.
        for (let zoom = 1; zoom <= 10; zoom++) {
            for (const size of [4, 7, 8, 13, 16]) {
                const once = worldTextRaster(zoom, size);
                const twice = worldTextRaster(zoom, once.sizeWorldPx);
                expect(twice.resolution, `zoom ${zoom} size ${size}`).toBe(once.resolution);
            }
        }
    });

    it('floors at 1 rather than rasterising a label into nothing', () => {
        // A pinched-out dungeon camera (zoom 1) with small text would round
        // to 0 and Phaser forces `resolution === 0` back to 1 anyway.
        expect(worldTextRaster(1, 4).resolution).toBe(1);
        expect(worldTextRaster(0.5, 4).resolution).toBe(1);
    });
});
