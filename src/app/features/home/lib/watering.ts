/**
 * The watering sequence (doc 31 §2.1: "`Water_Spout_Drop` ×3 then
 * `Water_Spout_Splash` through the particle event; a watered bloom shows an
 * `Aqua_Ring` frame-0 glint until the day rolls"), as ONE timeline that the
 * 2D plot plays (`PlotScene.playWateringVfx`) and the camp's 3D view plays
 * again from the frame's `water` effect (`Camp3dWater`). A PURE module: no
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
    glintParticle: 'Aqua_Ring',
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
