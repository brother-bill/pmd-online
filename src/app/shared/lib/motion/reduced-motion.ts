import { reducedMotion } from '@singularity/ngx-ui';

/**
 * The game's reduced-motion preference: thin wrappers over ngx-ui's
 * framework-free `reducedMotion` store (audit LIB-10), kept so the ~35
 * callers (Phaser scenes, three.js loops, Angular UI) keep their imports.
 *
 * Because the state IS that store, the in-game setting also reaches
 * ngx-ui: `LibMotionService.enabled()` follows it, and an override of
 * `true` puts `ui-motion-reduced` on `<html>`, so the CSS motion tokens
 * collapse for the in-game toggle as they do for the OS setting.
 *
 * Meaning, unchanged from the local store this replaced: an explicit
 * in-game choice wins in EITHER direction, `undefined` follows the OS, and
 * a missing `matchMedia` means "motion allowed".
 */

/** Set a session preference, or clear it to return to the OS default. */
export function setReducedMotionOverride(value: boolean | undefined): void {
    reducedMotion.setOverride(value);
}

/** The OS answer, used to default an untouched in-game setting. */
export function systemPrefersReducedMotion(): boolean {
    return reducedMotion.system();
}

/**
 * The app's reduced-motion preference, shared by Angular UI and Phaser.
 * An explicit in-game choice wins in either direction. Without one, follow
 * the OS; a missing browser API defaults to allowing animation.
 */
export function prefersReducedMotion(): boolean {
    return reducedMotion.get();
}

/** Watch both preference sources; the caller owns the returned cleanup. */
export function onReducedMotionChange(listener: () => void): () => void {
    return reducedMotion.subscribe(() => listener());
}
