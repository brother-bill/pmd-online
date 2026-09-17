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
