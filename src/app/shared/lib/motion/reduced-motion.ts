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
 *
 * The game's own CSS token, `--ui-motion-shift` (styles.scss: the dialog
 * scale-in, the RPS hand and Colosseum log slide-ins),
 * follows the same choice through {@link MOTION_OVERRIDE_ATTRIBUTE} on
 * `<html>`, in both directions: ngx-ui's class only ever says "reduced",
 * and only while its service is alive, so it cannot turn motion back on
 * for a player whose OS asks for less.
 */

/**
 * The `<html>` attribute styles.scss keys `--ui-motion-shift` on:
 * `reduced` (forced off), `full` (forced on), absent (follow the OS media
 * query).
 */
export const MOTION_OVERRIDE_ATTRIBUTE = 'data-pmd-motion';

/** Set a session preference, or clear it to return to the OS default. */
export function setReducedMotionOverride(value: boolean | undefined): void {
    reducedMotion.setOverride(value);
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (value === undefined) root.removeAttribute(MOTION_OVERRIDE_ATTRIBUTE);
    else root.setAttribute(MOTION_OVERRIDE_ATTRIBUTE, value ? 'reduced' : 'full');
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
