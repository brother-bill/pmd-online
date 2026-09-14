import { BALANCE } from '../../config/balance.config';

/**
 * Screen shake (doc 30 §1.7) — the impact feedback the dungeon never had
 * (`cameras.main.shake` was called exactly nowhere before this).
 *
 * ## Why the decision is a pure function
 *
 * WCAG 2.2 SC 2.3.3 (Animation from Interactions) makes "does this shake at
 * all" an accessibility answer, not a rendering detail — so it is decided
 * here, in something a spec can call without a Phaser camera, and the
 * camera call is the thin part. `shakeSpecFor()` returning `null` IS the
 * reduced-motion behaviour; there is no softened-shake middle setting,
 * because a smaller shake of the whole viewport is still viewport motion.
 *
 * The flash goes with it. A white full-screen flash is a photosensitivity
 * concern in its own right (SC 2.3.1's territory), and someone who has
 * asked for less motion has not asked to keep the strobe.
 */
export type ScreenShakePreset = keyof typeof BALANCE.screenShake;

export interface ScreenShakeSpec {
    /** Milliseconds of shake. */
    durationMs: number;
    /** Phaser's intensity: a fraction of the camera's own width/height. */
    intensity: number;
    /** Milliseconds of white flash layered over it; 0 = no flash. */
    flashMs: number;
}

/**
 * What a preset should actually do for this player, or `null` for "do
 * nothing" — reduced motion, or a preset name that no longer exists
 * (a rename must degrade to a still screen, never to a crash mid-combat).
 */
export function shakeSpecFor(
    preset: ScreenShakePreset,
    reducedMotion: boolean,
): ScreenShakeSpec | null {
    if (reducedMotion) return null;
    return BALANCE.screenShake[preset] ?? null;
}

/** The narrow slice of Phaser's camera this needs — so specs can fake it. */
export interface ShakeableCamera {
    shake(duration?: number, intensity?: number): unknown;
    flash(duration?: number, red?: number, green?: number, blue?: number): unknown;
}

/**
 * Apply a preset to a camera. Returns whether anything was played, which is
 * what the probes and specs assert on.
 */
export function applyScreenShake(
    camera: ShakeableCamera | undefined | null,
    preset: ScreenShakePreset,
    reducedMotion: boolean,
): boolean {
    const spec = shakeSpecFor(preset, reducedMotion);
    if (!spec || !camera) return false;
    camera.shake(spec.durationMs, spec.intensity);
    if (spec.flashMs > 0) camera.flash(spec.flashMs, 255, 255, 255);
    return true;
}

/**
 * The system's own answer, for the default of the in-game setting. Guarded
 * because jsdom and the Node-side specs have no `matchMedia`.
 */
export function systemPrefersReducedMotion(): boolean {
    return (
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
}
