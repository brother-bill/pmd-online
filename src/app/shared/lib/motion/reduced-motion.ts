/** The player's explicit choice; undefined keeps following the OS. */
let reducedMotionOverride: boolean | undefined;
const listeners = new Set<() => void>();
const MEDIA_QUERY = '(prefers-reduced-motion: reduce)';

/** Set a session preference, or clear it to return to the OS default. */
export function setReducedMotionOverride(value: boolean | undefined): void {
    if (reducedMotionOverride === value) return;
    reducedMotionOverride = value;
    for (const listener of listeners) listener();
}

/** The OS answer, used to default an untouched in-game setting. */
export function systemPrefersReducedMotion(): boolean {
    return (
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia(MEDIA_QUERY).matches
    );
}

/**
 * The app's reduced-motion preference, shared by Angular UI and Phaser.
 * An explicit in-game choice wins in either direction. Without one, follow
 * the OS; a missing browser API defaults to allowing animation.
 */
export function prefersReducedMotion(): boolean {
    return reducedMotionOverride ?? systemPrefersReducedMotion();
}

/** Watch both preference sources; the caller owns the returned cleanup. */
export function onReducedMotionChange(listener: () => void): () => void {
    const media = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia(MEDIA_QUERY)
        : undefined;
    listeners.add(listener);
    media?.addEventListener('change', listener);
    return () => {
        listeners.delete(listener);
        media?.removeEventListener('change', listener);
    };
}
