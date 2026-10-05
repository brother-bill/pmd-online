import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { RASTER_GRID_PX, worldTextRaster } from './canvas-text';
import {
    bubbleShift,
    bubbleWrapWidth,
    canvasTextScaleOf,
    cssPxPerGamePx,
    screenTextSize,
    setCanvasTextScale,
} from './screen-text-size';

/**
 * The on-screen floor for canvas text (owner 2026-10-05, iPhone 13 Pro in
 * portrait: "I can't read what people are saying").
 *
 * The two screens the PR describes, as the canvas reports them:
 * - 1280×720 desktop window: game 1920 wide in a 1280 CSS px canvas, DPR 1.
 * - 390×844 portrait phone: game 2338 wide (`deviceGameWidth`) in a 390 CSS
 *   px canvas, DPR 3 — so 1170 device px across.
 */
const DESKTOP = { cssPerGame: 1280 / 1920, devicePerGame: 1280 / 1920 };
const PHONE = { cssPerGame: 390 / 2338, devicePerGame: 1170 / 2338 };
/** The square's camera; the 24px districts run at 3. */
const SQUARE_ZOOM = 4;
const BUBBLE_TEXT_WORLD_PX = 8;

function sizeOn(
    screen: { cssPerGame: number; devicePerGame: number },
    zoom: number,
    textScale = 1,
) {
    return screenTextSize({
        requestedWorldPx: BUBBLE_TEXT_WORLD_PX,
        cssPxPerWorldPx: zoom * screen.cssPerGame,
        textScale,
        devicePxPerWorldPx: zoom * screen.devicePerGame,
    });
}

describe('screenTextSize — a minimum on-screen size for bubble text', () => {
    it('raises a small portrait phone to the minimum', () => {
        for (const zoom of [3, SQUARE_ZOOM]) {
            const today = BUBBLE_TEXT_WORLD_PX * zoom * PHONE.cssPerGame;
            // The report: 4–5 CSS px.
            expect(today).toBeLessThan(6);

            const size = sizeOn(PHONE, zoom);
            expect(size.floored).toBe(true);
            expect(size.cssPx!).toBeGreaterThanOrEqual(BALANCE.chatBubbleMinTextCssPx);
            // Rounded UP to a whole raster, never past one more step.
            const step = (RASTER_GRID_PX / (zoom * PHONE.devicePerGame)) * zoom * PHONE.cssPerGame;
            expect(size.cssPx!).toBeLessThan(BALANCE.chatBubbleMinTextCssPx + step + 1e-9);
            // …and that raster is what worldTextRaster then uses, unchanged:
            // the floor survives its round-to-nearest.
            const raster = worldTextRaster(zoom, size.sizeWorldPx, {
                x: PHONE.devicePerGame,
                y: PHONE.devicePerGame,
            });
            expect(raster.sizeWorldPx).toBeCloseTo(size.sizeWorldPx, 9);
            expect(raster.sizeWorldPx * zoom * PHONE.cssPerGame).toBeGreaterThanOrEqual(
                BALANCE.chatBubbleMinTextCssPx - 1e-9,
            );
            // The frame grows on a whole-number grid.
            expect(Number.isInteger(size.unit)).toBe(true);
            expect(size.unit).toBeGreaterThanOrEqual(2);
            expect(size.unit).toBeLessThanOrEqual(size.scale);
        }
    });

    it('leaves a desktop window exactly as it was', () => {
        for (const zoom of [3, SQUARE_ZOOM]) {
            const size = sizeOn(DESKTOP, zoom);
            expect(size.floored).toBe(false);
            expect(size.sizeWorldPx).toBe(BUBBLE_TEXT_WORLD_PX);
            expect(size.scale).toBe(1);
            expect(size.unit).toBe(1);
            // 16 CSS px at both zooms once the raster has snapped it (a DPR 1
            // glyph box is a whole multiple of 16 px) — above the floor.
            expect(size.cssPx!).toBeCloseTo(16, 9);
            expect(size.cssPx!).toBeGreaterThan(BALANCE.chatBubbleMinTextCssPx);
        }
    });

    it('floors what the raster DRAWS, not what was asked for', () => {
        // A 150% Windows laptop: 8 world px asks for 14.4 CSS px, but the
        // raster rounds 1.35 texels-per-grid-px down to 1 — 10.7 CSS px.
        const cssPxPerWorldPx = 1.8;
        const devicePxPerWorldPx = 2.7;
        const asked = screenTextSize({ requestedWorldPx: 8, cssPxPerWorldPx });
        expect(asked.floored).toBe(false);
        const size = screenTextSize({ requestedWorldPx: 8, cssPxPerWorldPx, devicePxPerWorldPx });
        expect(size.floored).toBe(true);
        expect(size.cssPx!).toBeGreaterThanOrEqual(BALANCE.chatBubbleMinTextCssPx);
        const raster = worldTextRaster(1, size.sizeWorldPx, { x: devicePxPerWorldPx, y: devicePxPerWorldPx });
        expect(raster.sizeWorldPx * cssPxPerWorldPx).toBeCloseTo(size.cssPx!, 9);
    });

    it('scales with the player text-size preference, floor included', () => {
        // On the desktop it multiplies today's size…
        expect(sizeOn(DESKTOP, SQUARE_ZOOM, 2).sizeWorldPx).toBe(16);
        expect(sizeOn(DESKTOP, SQUARE_ZOOM, 0.75).sizeWorldPx).toBe(6);
        // …and on the phone it multiplies the floor.
        const big = sizeOn(PHONE, SQUARE_ZOOM, 2);
        expect(big.cssPx!).toBeGreaterThanOrEqual(BALANCE.chatBubbleMinTextCssPx * 2);
        expect(big.sizeWorldPx).toBeGreaterThan(sizeOn(PHONE, SQUARE_ZOOM).sizeWorldPx);
        const small = sizeOn(PHONE, SQUARE_ZOOM, 0.75);
        expect(small.cssPx!).toBeGreaterThanOrEqual(BALANCE.chatBubbleMinTextCssPx * 0.75);
        expect(small.sizeWorldPx).toBeLessThanOrEqual(sizeOn(PHONE, SQUARE_ZOOM).sizeWorldPx);
    });

    it('clamps an off-grid preference the way the DOM does', () => {
        expect(sizeOn(DESKTOP, SQUARE_ZOOM, 40).sizeWorldPx).toBe(16);
        expect(sizeOn(DESKTOP, SQUARE_ZOOM, Number.NaN).sizeWorldPx).toBe(8);
    });

    it('applies only the preference when the canvas cannot be measured', () => {
        const unmeasured = (textScale: number) =>
            screenTextSize({ requestedWorldPx: 8, cssPxPerWorldPx: null, textScale });
        expect(unmeasured(1)).toEqual({
            sizeWorldPx: 8,
            scale: 1,
            unit: 1,
            floored: false,
            cssPx: null,
        });
        expect(unmeasured(1.5).sizeWorldPx).toBe(12);
    });
});

describe('bubbleWrapWidth — wraps rather than overflowing a narrow view', () => {
    it('grows the wrap with the text, so a raised line holds as many characters', () => {
        expect(bubbleWrapWidth(130, 3, 2338 / SQUARE_ZOOM, 24)).toBe(390);
    });

    it('caps it inside the visible world on a narrow screen', () => {
        const view = 2338 / SQUARE_ZOOM;
        const chrome = 40;
        const wrap = bubbleWrapWidth(130, 6, view, chrome);
        expect(wrap).toBe(view * BALANCE.chatBubbleMaxViewFraction - chrome);
        // The box (wrap + chrome) fits the view.
        expect(wrap + chrome).toBeLessThan(view);
    });

    it('leaves a desktop bubble at the scene width', () => {
        expect(bubbleWrapWidth(110, 1, 1920 / SQUARE_ZOOM, 8)).toBe(110);
    });

    it('never goes non-positive, and needs a view to cap at all', () => {
        expect(bubbleWrapWidth(130, 3, 10, 40)).toBe(1);
        expect(bubbleWrapWidth(130, 3, null, 40)).toBe(390);
    });
});

describe('bubbleShift — inside the camera, tail on the speaker', () => {
    it('stays put when the box fits', () => {
        expect(bubbleShift(300, 100, 0, 600, 40)).toBe(0);
    });

    it('slides in from either edge by whole frame units', () => {
        const left = bubbleShift(20.5, 100, 0, 600, 40, 3);
        expect(left).toBeGreaterThanOrEqual(29.5);
        expect(left % 3).toBe(0);
        const right = bubbleShift(590, 100, 0, 600, 60, 2);
        expect(right).toBe(-40);
    });

    it('stops where the tail would leave the box', () => {
        expect(bubbleShift(0, 100, 0, 600, 40)).toBe(40);
        expect(bubbleShift(600, 100, 0, 600, 41, 2)).toBe(-40);
    });

    it('centres a box wider than the view, as far as the tail allows', () => {
        expect(bubbleShift(10, 200, 0, 100, 500)).toBe(40);
        expect(bubbleShift(10, 200, 0, 100, 20)).toBe(20);
    });

    it('never slides with no room or no view', () => {
        expect(bubbleShift(0, 100, 0, 600, 0)).toBe(0);
        expect(bubbleShift(0, 100, 0, 0, 40)).toBe(0);
    });
});

describe('the canvas facts a bubble reads per frame', () => {
    it('reads CSS px per game px off Phaser displayScale', () => {
        expect(cssPxPerGamePx({ scale: { displayScale: { x: 2338 / 390 } } })).toBeCloseTo(
            PHONE.cssPerGame,
            12,
        );
        expect(cssPxPerGamePx({ scale: { displayScale: { x: Infinity } } })).toBeNull();
        expect(cssPxPerGamePx({})).toBeNull();
        expect(cssPxPerGamePx(undefined)).toBeNull();
    });

    it('keeps the text-size preference per game, clamped', () => {
        const one = {};
        const two = {};
        expect(canvasTextScaleOf(one)).toBe(1);
        setCanvasTextScale(one, 1.5);
        setCanvasTextScale(two, 9);
        expect(canvasTextScaleOf(one)).toBe(1.5);
        expect(canvasTextScaleOf(two)).toBe(2);
        expect(canvasTextScaleOf(undefined)).toBe(1);
    });
});
