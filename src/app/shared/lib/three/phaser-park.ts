/** The slice of Phaser's `TimeStep` a 3D view parks. */
export interface ParkableLoop {
    sleep(): void;
    wake(): void;
}

/**
 * Phaser and three.js never draw at once (doc 44 §8.3, doc 48 "Lifecycle"):
 * a 3D view sleeps the game loop while its own renderer runs, and wakes
 * EXACTLY the loop it parked when it closes or loses its context — never
 * whatever game is current by then. Waking twice, or without having parked,
 * does nothing.
 */
export class PhaserLoopPark {
    private parked: ParkableLoop | null = null;

    /** Sleep this game's loop. A game with no loop (none booted yet) is left alone. */
    park(game: { readonly loop?: ParkableLoop } | null | undefined): void {
        const loop = game?.loop;
        if (!loop) return;
        loop.sleep();
        this.parked = loop;
    }

    /** Wake the loop `park` slept, once. */
    wake(): void {
        this.parked?.wake();
        this.parked = null;
    }
}
