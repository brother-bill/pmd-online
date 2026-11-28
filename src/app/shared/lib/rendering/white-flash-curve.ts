import { BALANCE } from '../../config/balance.config';
import { FLASH_WINDOW_SEC } from '../lights/rgb-rig';
import { clamp01 } from '../util/clamp';

/**
 * The one white flash's curve (owner R9, numbers in `BALANCE.whiteFlash`).
 *
 * Framework-free on purpose: the Phaser binding (`white-flash.ts`) and the
 * DOM's title wash (`TitleVideoService.fadeOut`) both read it, and the DOM
 * side must not pull Phaser into the boot chunk to do so.
 */

/** What one white flash draws, from a call site's nominal length. */
export interface WhiteFlashShape {
    /** The most white it ever puts over the picture, 0..1. */
    readonly peak: number;
    readonly riseMs: number;
    readonly fadeMs: number;
    /** `riseMs + fadeMs`: how long the flash is on screen. */
    readonly totalMs: number;
}

/**
 * The shortest time between two flash onsets, so that no sequence of them
 * can make more than three flashes in any one second (WCAG 2.2, 2.3.1).
 * One millisecond over a third, so three of them already span past a second.
 */
export const MIN_FLASH_SPACING_MS = Math.floor(FLASH_WINDOW_SEC * 1000) + 1;

/**
 * The CSS twin of {@link easeInOutSine} (easings.net's sine in-out), for a
 * white fade the DOM draws.
 */
export const WHITE_FADE_CSS_EASING = 'cubic-bezier(0.37, 0, 0.63, 1)';

/** Sine in-out, 0..1 to 0..1: soft at both ends. */
export function easeInOutSine(t: number): number {
    return 0.5 - Math.cos(Math.PI * clamp01(t)) / 2;
}

/** Sine out, 0..1 to 0..1: quick to start, soft to arrive. */
export function easeOutSine(t: number): number {
    return Math.sin((Math.PI / 2) * clamp01(t));
}

/**
 * Shape a flash a call site asked for `nominalMs` of. Under reduced motion
 * the timing is the same (the beat keeps its rhythm and its sound) and only
 * the peak drops to a wash too faint to count as a flash at all.
 */
export function whiteFlashShape(nominalMs: number, reducedMotion: boolean): WhiteFlashShape {
    const tuning = BALANCE.whiteFlash;
    const nominal = Number.isFinite(nominalMs) ? Math.max(0, nominalMs) : 0;
    const fadeMs = Math.max(tuning.minFadeMs, Math.round(nominal * tuning.fadeStretch));
    const riseMs = tuning.riseMs;
    return {
        peak: reducedMotion ? tuning.reducedMotionPeak : tuning.peak,
        riseMs,
        fadeMs,
        totalMs: riseMs + fadeMs,
    };
}

/** The flash's white, 0..peak, `elapsedMs` after it started. */
export function whiteFlashAlpha(shape: WhiteFlashShape, elapsedMs: number): number {
    if (!(elapsedMs > 0) || elapsedMs >= shape.totalMs) return 0;
    if (elapsedMs < shape.riseMs) return shape.peak * easeOutSine(elapsedMs / shape.riseMs);
    return shape.peak * (1 - easeInOutSine((elapsedMs - shape.riseMs) / shape.fadeMs));
}

/**
 * A white fade's cover at `progress` (0..1 of its length): rising to full
 * white fading out, falling from it fading in. It still reaches full white,
 * so what is swapped under it stays hidden.
 */
export function whiteFadeAlpha(progress: number, fadingOut: boolean): number {
    const eased = easeInOutSine(progress);
    return fadingOut ? eased : 1 - eased;
}

/** From one flash's onset to the next one's, for a call site's gap. */
export function flashOnsetSpacingMs(shape: WhiteFlashShape, gapMs: number): number {
    const gap = Number.isFinite(gapMs) ? Math.max(0, gapMs) : 0;
    return Math.max(shape.totalMs + gap, MIN_FLASH_SPACING_MS);
}
