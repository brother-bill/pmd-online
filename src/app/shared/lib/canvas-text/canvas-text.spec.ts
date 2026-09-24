import { describe, expect, it } from 'vitest';
import {
    RASTER_GRID_PX,
    textureScreenScale,
    textureScreenScaleY,
    worldTextRaster,
} from './canvas-text';
import { backingStoreFor } from './device-pixel-canvas';

/**
 * The raster rule behind every world label and every chat bubble (W7a).
 *
 * The owner's 2026-09-15 playtest was "the chat bubbles I am seeing are a
 * little blurry", and the cause was arithmetic, not art: callers computed
 * `Math.round(zoom × scale × devicePixelRatio)` themselves. Two things are
 * wrong with that and both are pinned here.
 *
 * 1. **The screen's density is measured, not guessed.** Multiplying by
 *    `devicePixelRatio` was wrong while the canvas was a fixed 1920×1080
 *    backing store (the surplus was dropped by NEAREST), and leaving it out
 *    was wrong too: the browser then stretched that store onto the screen,
 *    nearest-neighbour, at 0.67 / 1.33 / … device px per canvas px (R22).
 *    The backing store is now on device pixels (`device-pixel-canvas.ts`) and
 *    the raster takes its measured render scale — device px per game px.
 * 2. **The resolution must be whole.** `Text.updateText()` does
 *    `canvas.width = w * resolution`, which the DOM truncates, while
 *    `frame.setSize()` keeps the fractional value — so a fractional
 *    resolution leaves the quad sampling past the texture's last column.
 *
 * The one invariant every case below re-checks: 16 × resolution (texels in
 * the raster) === sizeWorldPx × zoom × renderScale (device pixels it covers).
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

/**
 * R22: the render scale is device px per game px, measured from the canvas's
 * device box. These are the boxes the Playwright probe runs (the shared
 * page's 1280×720 at four DPRs), a full 1080p screen, a 125 % 1440p screen,
 * and the portrait phone, whose game is 2338 wide.
 */
describe('worldTextRaster — one texel per DEVICE pixel (R22)', () => {
    const SCREENS = [
        { name: '1280x720 @1', game: [1920, 1080], device: [1280, 720] },
        { name: '1280x720 @1.25', game: [1920, 1080], device: [1600, 900] },
        { name: '1280x720 @1.5', game: [1920, 1080], device: [1920, 1080] },
        { name: '1280x720 @2', game: [1920, 1080], device: [2560, 1440] },
        { name: '2048x1152 @1.25', game: [1920, 1080], device: [2560, 1440] },
        { name: '1765x993 @1', game: [1920, 1080], device: [1765, 993] },
        { name: 'phone 390x180 @3', game: [2338, 1080], device: [1170, 540] },
        { name: 'phone 390x180 @1', game: [2338, 1080], device: [390, 180] },
    ] as const;

    for (const screen of SCREENS) {
        it(`${screen.name}: exactly 1 device px per texel at every zoom`, () => {
            const { scale } = backingStoreFor(
                screen.game[0],
                screen.game[1],
                screen.device[0],
                screen.device[1],
            );
            for (const zoom of [1, 2, 3, 4, 5]) {
                for (const size of [6, 8, 12, 22, 56]) {
                    const raster = worldTextRaster(zoom, size, scale);
                    const where = `${screen.name} zoom ${zoom} size ${size}`;
                    expect(Number.isInteger(raster.resolution), where).toBe(true);
                    expect(textureScreenScale(raster, zoom, scale), where).toBeCloseTo(1, 12);
                    expect(textureScreenScaleY(raster, zoom, scale), where).toBeCloseTo(1, 12);
                    // …and idempotent under the bubble's resolve-then-resolve
                    const again = worldTextRaster(zoom, raster.sizeWorldPx, scale);
                    expect(again.resolution, where).toBe(raster.resolution);
                }
            }
        });
    }

    it('keeps the square exact on a 1.5x screen: 8 world px is 48 device px, res 3', () => {
        const raster = worldTextRaster(4, 8, { x: 1.5, y: 1.5 });
        expect(raster.resolution).toBe(3);
        expect(raster.sizeWorldPx).toBe(8);
    });

    it('defaults to render scale 1 — the pre-R22 numbers, for a scene without a game', () => {
        expect(worldTextRaster(4, 8)).toEqual(worldTextRaster(4, 8, { x: 1, y: 1 }));
    });
});
