/**
 * The app's reduced-motion opt-out, in one place.
 *
 * Four scenes had grown their own copy of the same three-line `matchMedia`
 * expression (hub ×2, dungeon, plot) and every new animated surface was
 * about to grow a fifth. The media query is the FALLBACK, not the setting:
 * G7 adds an in-game toggle, and when it does this is the one function that
 * has to learn about it — which is the whole point of it being a function.
 *
 * Guarded on both `window` and `matchMedia` because callers run under jsdom
 * and inside Phaser scenes built in specs, where neither is guaranteed.
 * Unknown means "animate": a missing API must not silently freeze the game.
 */
export function prefersReducedMotion(): boolean {
    return (
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
}
