import { hashString } from '@singularity/pmd-contracts';

/**
 * The watering sequence (doc 31 §2.1: "`Water_Spout_Drop` ×3 then
 * `Water_Spout_Splash` through the particle event"), as ONE timeline that the
 * 2D plot plays (`PlotScene.playWateringVfx`) and the camp's 3D view plays
 * again from the frame's `water` effect (`Camp3dWater`), and the look a bed
 * wears for the rest of the day it drank (owner #4607: "cant tell if a plant
 * is watered or not"): darker soil and a gentle sparkle, at every stage, in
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
     * The watered bed's sparkle, looping over the bed until the day rolls:
     * `Screen_Sparkle_RSE.None` in the CDN's `particle/manifest.json`, one
     * row of four 16 px frames (a blue speck, a white star, a cyan star, a
     * blue speck). Water-coloured and small, so it never reads as the
     * radiant flower's still gold star. None under Reduce Motion, where the
     * dark soil alone says it.
     */
    sparkleParticle: 'Screen_Sparkle_RSE',
    /** The sparkle's frames a second: well under the sheet's combat 30, so it twinkles rather than flickers. */
    sparkleFps: 5,
    /** The span a bed's sparkle is started out of step within, ms (`wateredSparklePhaseMs`): a little over one loop of the sheet. */
    sparklePhaseMs: 1000,
    /** The sparkle's opacity. */
    sparkleAlpha: 0.85,
    /** The sparkle's size, as a share of the bed's width capped at one cell (16 px, the sheet's own frame). */
    sparkleScale: 0.75,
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

/**
 * Where in its loop a bed's sparkle starts, ms in `[0, loopMs)`: a hash of
 * the bed's instance id, so a row of watered beds twinkles out of step and
 * a redraw (or another player's view of the same bed) picks the same phase.
 */
export function wateredSparklePhaseMs(instanceId: string, loopMs: number): number {
    if (!(loopMs > 0)) return 0;
    return hashString(instanceId) % Math.round(loopMs);
}

/** A bed's sparkle's first frame, of a loop of `frames`: the same phase `wateredSparklePhaseMs` gives in ms. */
export function wateredSparkleFrame(instanceId: string, frames: number): number {
    if (!(frames >= 1)) return 0;
    return hashString(instanceId) % Math.floor(frames);
}
