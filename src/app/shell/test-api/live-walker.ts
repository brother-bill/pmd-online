/** The parts of a scene's walker the walker hooks read. */
export interface SceneWalker {
    inputLocked?: boolean;
    sprite?: { x: number; y: number; isDestroyed?: boolean };
    /** The way the walker faces (`HubWorldPlayer.direction`). */
    readonly direction?: string;
}

/**
 * The scene's walker, or undefined when the one it holds is the LAST visit's.
 *
 * A district scene is one instance for the whole game: its shutdown destroys
 * the walker but keeps the reference, and Phaser flips `getCurrentScene()` at
 * the next visit's `init`, before `onCreate` builds the new one. In between,
 * the destroyed sprite still answers with where the walker stood when the
 * player left. The café's door-to-door e2e read that once (2026-11-07
 * nightly): out of the café onto the Guild Grounds, `playerPos()` said
 * (160,672), the road the grounds were entered by, and a frame later the new
 * walker stood at `restaurant-door`. The window is the grounds' preload, which
 * fetches the café facade again on every visit while the CDN 404s it.
 */
export function liveWalker(walker: SceneWalker | undefined): SceneWalker | undefined {
    return walker?.sprite?.isDestroyed ? undefined : walker;
}
