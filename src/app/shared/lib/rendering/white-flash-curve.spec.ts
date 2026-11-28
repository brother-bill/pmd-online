import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { FLASH_LUMINANCE_LIMIT, relativeLuminance } from '../lights/rgb-rig';
import {
    MIN_FLASH_SPACING_MS,
    WHITE_FADE_CSS_EASING,
    easeInOutSine,
    flashOnsetSpacingMs,
    whiteFadeAlpha,
    whiteFlashAlpha,
    whiteFlashShape,
} from './white-flash-curve';

/** Every nominal length a call site asks for today. */
const NOMINALS = [
    ...Object.values(BALANCE.screenFlash),
    BALANCE.keeperDirections.flash.ms,
    180, // CutsceneDirector.flashWhite's default
    160, // the reward scene, Team Alakazam's double flash
];

/** Paint `alpha` of white over `colour` the way the canvas blends (sRGB-encoded). */
function overWhite(colour: number, alpha: number): number {
    const mix = (shift: number) => {
        const channel = (colour >> shift) & 0xff;
        return Math.round(channel + alpha * (255 - channel));
    };
    return (mix(16) << 16) | (mix(8) << 8) | mix(0);
}

describe('the white flash curve', () => {
    it('never puts full white on screen, and reduced motion puts much less', () => {
        expect(BALANCE.whiteFlash.peak).toBeLessThan(1);
        expect(BALANCE.whiteFlash.reducedMotionPeak).toBeGreaterThan(0);
        expect(BALANCE.whiteFlash.reducedMotionPeak).toBeLessThan(BALANCE.whiteFlash.peak / 4);
    });

    it('fades out longer than any call site asked for', () => {
        for (const nominal of NOMINALS) {
            const shape = whiteFlashShape(nominal, false);
            expect(shape.fadeMs, `${nominal}ms`).toBeGreaterThan(nominal);
            expect(shape.totalMs).toBe(shape.riseMs + shape.fadeMs);
        }
    });

    it('rises to its peak, then only falls, from nothing to nothing', () => {
        const shape = whiteFlashShape(180, false);
        expect(whiteFlashAlpha(shape, 0)).toBe(0);
        expect(whiteFlashAlpha(shape, shape.riseMs)).toBeCloseTo(shape.peak, 9);
        expect(whiteFlashAlpha(shape, shape.totalMs)).toBe(0);
        let last = 0;
        for (let t = 1; t <= shape.riseMs; t++) {
            const alpha = whiteFlashAlpha(shape, t);
            expect(alpha).toBeGreaterThanOrEqual(last);
            last = alpha;
        }
        for (let t = shape.riseMs; t < shape.totalMs; t++) {
            const alpha = whiteFlashAlpha(shape, t);
            expect(alpha).toBeLessThanOrEqual(last + 1e-12);
            expect(alpha).toBeLessThanOrEqual(shape.peak);
            last = alpha;
        }
    });

    it('keeps the timing under reduced motion: only the peak changes', () => {
        const full = whiteFlashShape(140, false);
        const calm = whiteFlashShape(140, true);
        expect(calm.totalMs).toBe(full.totalMs);
        expect(calm.peak).toBe(BALANCE.whiteFlash.reducedMotionPeak);
    });

    it('the reduced-motion wash is no general flash on any background (WCAG 2.3.1)', () => {
        const peak = BALANCE.whiteFlash.reducedMotionPeak;
        let worst = 0;
        for (let level = 0; level <= 255; level++) {
            const backgrounds = [(level << 16) | (level << 8) | level, level << 16, level << 8, level];
            for (const colour of backgrounds) {
                const delta = relativeLuminance(overWhite(colour, peak)) - relativeLuminance(colour);
                worst = Math.max(worst, delta);
            }
        }
        expect(worst).toBeLessThan(FLASH_LUMINANCE_LIMIT);
    });

    it('cannot make three flashes a second, whatever gap a call site asks', () => {
        expect(3 * MIN_FLASH_SPACING_MS).toBeGreaterThan(1000);
        for (const nominal of [0, ...NOMINALS]) {
            for (const gap of [0, 90, 160, -50, Number.NaN]) {
                expect(flashOnsetSpacingMs(whiteFlashShape(nominal, false), gap)).toBeGreaterThanOrEqual(MIN_FLASH_SPACING_MS);
            }
        }
        // A gap that is already long enough is the call site's own.
        const shape = whiteFlashShape(180, false);
        expect(flashOnsetSpacingMs(shape, 160)).toBe(shape.totalMs + 160);
    });

    it('a white fade still covers fully, and starts and ends softer than a linear one', () => {
        expect(whiteFadeAlpha(0, true)).toBe(0);
        expect(whiteFadeAlpha(1, true)).toBeCloseTo(1, 12);
        expect(whiteFadeAlpha(0, false)).toBe(1);
        expect(whiteFadeAlpha(1, false)).toBeCloseTo(0, 12);
        expect(whiteFadeAlpha(0.1, true)).toBeLessThan(0.1);
        expect(whiteFadeAlpha(0.9, true)).toBeGreaterThan(0.9);
        for (const p of [0.2, 0.5, 0.7]) expect(whiteFadeAlpha(p, false)).toBeCloseTo(1 - whiteFadeAlpha(p, true), 12);
    });

    it('the DOM wash uses the same curve as the camera', () => {
        const [x1, y1, x2, y2] = /cubic-bezier\(([^)]+)\)/.exec(WHITE_FADE_CSS_EASING)![1]!.split(',').map(Number);
        const bezier = (u: number, a: number, b: number) => 3 * (1 - u) ** 2 * u * a + 3 * (1 - u) * u ** 2 * b + u ** 3;
        for (let u = 0; u <= 1; u += 0.05) {
            const x = bezier(u, x1!, x2!);
            expect(bezier(u, y1!, y2!)).toBeCloseTo(easeInOutSine(x), 1);
        }
    });
});
