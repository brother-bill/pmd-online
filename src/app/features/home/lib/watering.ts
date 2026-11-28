import { hashString } from '@singularity/pmd-contracts';

/**
 * The watering sequence (doc 31 §2.1: "`Water_Spout_Drop` ×3 then
 * `Water_Spout_Splash` through the particle event"), as ONE timeline that the
 * 2D plot plays (`PlotScene.playWateringVfx`) and the camp's 3D view plays
 * again from the frame's `water` effect (`Camp3dWater`), and the look a bed
 * wears for the rest of the day it drank (owner #4607: "cant tell if a plant
 * is watered or not"): darker soil and a quiet twinkle, at every stage, in
 * 2D (`placed-props.ts`) and 3D (`Camp3dGardenMarks`). A PURE module: no
 * Phaser, no three.js.
 *
 * Short keys, resolved through `ParticleLoaderService.resolveParticleKey`
 * (or `.sheet`) — never spelled with a `.None`/`.Dir8` suffix here, because
 * the suffix is a fact about how the dump cut that sheet and a wrong guess
 * is a watering that silently plays nothing (the same rule
 * `room-effects.config.ts` states).
 */
export const WATERING = {
    dropParticle: 'Water_Spout_Drop',
    splashParticle: 'Water_Spout_Splash',
    /**
     * The watered bed's sparkle, twinkling over the bed until the day rolls:
     * `Screen_Sparkle_RSE.None` in the CDN's `particle/manifest.json`, one
     * row of four 16 px frames (a blue speck, a white star, a cyan star, a
     * blue speck). Water-colored and small, so it never reads as the
     * radiant flower's still gold star. None under Reduce Motion, where the
     * dark soil alone says it.
     *
     * It is a TWINKLE, not a loop of the sheet (owner, 2026-11-27: "very
     * bright and fast. it should be more of a subtle twinkle and fade"). The
     * sheet is combat art: played straight, its second frame is 39 px of
     * near-white (linear luminance 0.94) cut in whole for a fifth of a second
     * between two specks, which read as a flash. So every view draws it
     * through ONE envelope instead (`wateredSparkleAt`): the opacity eases in
     * and fades out over `sparkleTwinkleMs`, the sheet's frames follow that
     * opacity (the star only ever appears faint and leaves faint), and
     * `sparklePauseMs` of nothing follows before the next.
     */
    sparkleParticle: 'Screen_Sparkle_RSE',
    /** One twinkle, ease in to fade out, ms. */
    sparkleTwinkleMs: 1000,
    /** The calm between two twinkles, ms: nothing is drawn. */
    sparklePauseMs: 1600,
    /** The share of a twinkle spent easing in; the rest fades out, longer than it came. */
    sparkleRiseShare: 0.4,
    /**
     * The twinkle's opacity at its peak: half, so the star is always more
     * backdrop than light.
     */
    sparklePeakAlpha: 0.5,
    /**
     * Multiplies the sheet's colors in the 3D views, whose post chain blooms
     * whatever clears its threshold (`CAMP_3D.post`, `HOME_3D.post`: 0.92).
     * The white star is 0.94 linear, over it; times this it is 0.83, under
     * it. A blend of two colors under the threshold is under it, so over
     * anything that does not bloom itself the sparkle cannot either: never an
     * HDR highlight as a lantern or a fire is (`watering.spec.ts` pins it).
     */
    sparkleBrightness3d: 0.88,
    /**
     * Which frame the envelope's level (0 to 1 of the peak) shows. Easing in:
     * the first speck below `sparkleStarLevel`, the white star from it.
     * Fading: the white star down to `sparkleFadeStarLevel`, the cyan star
     * down to `sparkleFadeSpeckLevel`, then the last speck.
     */
    sparkleStarLevel: 0.35,
    sparkleFadeStarLevel: 0.6,
    sparkleFadeSpeckLevel: 0.25,
    /** The sparkle's size, as a share of the bed's width capped at one cell (16 px, the sheet's own frame). */
    sparkleScale: 0.625,
    /** How far above the bed's feet the sparkle's centre is, px (2D) or px at the 3D view's scale. */
    sparkleRisePx: 7,
    /** The 2D wet-soil patch under a watered bed: its colour, opacity, and width as a share of the bed's width capped at one cell. */
    wetSoilColour: 0x2e1d12,
    wetSoilAlpha: 0.55,
    wetSoilWidth: 0.95,
    /** The patch's depth as a share of its width: an ellipse lying on the ground. */
    wetSoilDepth: 0.45,
    drops: 3,
    /** Gap between drops, ms. */
    dropGapMs: 130,
    /** How long the splash is given before the line, ms. */
    splashMs: 260,
    /** Drops spread across the bed, px apart, so it reads as pouring over a bed rather than dripping on one point. */
    dropSpreadPx: 5,
    /** Each drop starts this far above the splash, px, and `dropClimbPx` more for each one after. */
    dropRisePx: 10,
    dropClimbPx: 2,
} as const;

/** The whole drops-and-splash span, ms, as the 3D frames list a watering. */
export const WATERING_SPAN_MS = WATERING.drops * WATERING.dropGapMs + WATERING.splashMs;

/** One sheet played once in a watering: which, where relative to the splash point (px, up is −y), and when (ms in). */
export interface WateringPlay {
    readonly sheet: 'drop' | 'splash';
    readonly dx: number;
    readonly dy: number;
    readonly atMs: number;
}

/**
 * The plays of one watering, in order. With no drop sheet (the manifest
 * lacks it) the 2D scene skips the drops' waits too, so the splash plays at
 * once; the timeline says the same.
 */
export function wateringPlays(hasDrops = true): WateringPlay[] {
    const plays: WateringPlay[] = [];
    if (hasDrops) {
        for (let index = 0; index < WATERING.drops; index++) {
            plays.push({
                sheet: 'drop',
                dx: (index - 1) * WATERING.dropSpreadPx,
                dy: -(WATERING.dropRisePx + index * WATERING.dropClimbPx),
                atMs: index * WATERING.dropGapMs,
            });
        }
    }
    plays.push({ sheet: 'splash', dx: 0, dy: 0, atMs: hasDrops ? WATERING.drops * WATERING.dropGapMs : 0 });
    return plays;
}

/** One twinkle and its pause, ms: the sparkle's whole period, and the span beds are started out of step within. */
export const WATERED_SPARKLE_PERIOD_MS = WATERING.sparkleTwinkleMs + WATERING.sparklePauseMs;

/** A sparkle at one moment: the sheet frame it shows and its opacity (0 through the pause). */
export interface WateredSparkleLook {
    readonly frame: number;
    readonly alpha: number;
}

/** Hermite ease, 0 to 1 over 0 to 1. */
function ease(x: number): number {
    const t = Math.min(1, Math.max(0, x));
    return t * t * (3 - 2 * t);
}

/**
 * The envelope's level `elapsedMs` into a bed's sparkle, 0 to 1 of the
 * peak: eased up over the first `sparkleRiseShare` of a twinkle, eased down
 * over the rest, 0 through the pause. Continuous everywhere, so no view can
 * cut the sparkle in or out.
 */
export function wateredSparkleLevel(elapsedMs: number): number {
    if (!Number.isFinite(elapsedMs)) return 0;
    const at = ((elapsedMs % WATERED_SPARKLE_PERIOD_MS) + WATERED_SPARKLE_PERIOD_MS) % WATERED_SPARKLE_PERIOD_MS;
    if (at >= WATERING.sparkleTwinkleMs) return 0;
    const u = at / WATERING.sparkleTwinkleMs;
    const rise = WATERING.sparkleRiseShare;
    return u < rise ? ease(u / rise) : 1 - ease((u - rise) / (1 - rise));
}

/**
 * A bed's sparkle `elapsedMs` into its own clock, on a sheet of `frames`
 * frames: THE look every view draws (the 2D sprite in `placed-props.ts`, the
 * 3D flipbook in `Camp3dGardenMarks`, camp and room), so they cannot drift
 * apart. The opacity is the level times `sparklePeakAlpha`; the frame
 * follows the level (`sparkleStarLevel` and the two fade levels), held to
 * the sheet's last frame on a shorter sheet.
 */
export function wateredSparkleAt(elapsedMs: number, frames = 4): WateredSparkleLook {
    const level = wateredSparkleLevel(elapsedMs);
    const last = Math.max(0, Math.floor(frames) - 1);
    if (!(level > 0)) return { frame: 0, alpha: 0 };
    const at = ((elapsedMs % WATERED_SPARKLE_PERIOD_MS) + WATERED_SPARKLE_PERIOD_MS) % WATERED_SPARKLE_PERIOD_MS;
    const rising = at < WATERING.sparkleTwinkleMs * WATERING.sparkleRiseShare;
    let frame: number;
    if (rising) frame = level < WATERING.sparkleStarLevel ? 0 : 1;
    else if (level > WATERING.sparkleFadeStarLevel) frame = 1;
    else frame = level > WATERING.sparkleFadeSpeckLevel ? 2 : 3;
    return { frame: Math.min(frame, last), alpha: level * WATERING.sparklePeakAlpha };
}

/**
 * Where in its period a bed's sparkle starts, ms in `[0, periodMs)`: a hash
 * of the bed's instance id, so a row of watered beds twinkles out of step
 * and a redraw (or another player's view of the same bed) picks the same
 * phase.
 */
export function wateredSparklePhaseMs(instanceId: string, periodMs: number = WATERED_SPARKLE_PERIOD_MS): number {
    if (!(periodMs > 0)) return 0;
    return hashString(instanceId) % Math.round(periodMs);
}
