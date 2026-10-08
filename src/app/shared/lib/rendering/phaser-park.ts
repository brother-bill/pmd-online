/** The slice of Phaser's `TimeStep` a view or reset parks. */
export interface ParkableLoop {
    sleep(): void;
    wake(): void;
}

/** Phaser's `TimeStepCallback`: what the loop calls once per frame. */
export type LoopStep = (time: number, delta: number) => void;

/** The slice of Phaser's `TimeStep` whose per-frame callback `simulate` swaps. */
export interface SteppableLoop {
    callback: LoopStep;
}

/** The slice of Phaser's `Game` that can step every scene with no renderer. */
export interface SimulableGame {
    readonly loop?: SteppableLoop;
    headlessStep(time: number, delta: number): void;
}

/**
 * Own a temporary hold on Phaser's drawing or its entire frame loop.
 * A 3D view either sleeps the game loop while its own renderer runs
 * (`park`), or keeps the scenes updating with Phaser's renderer skipped
 * (`simulate`, doc 58 §1.2 — walk mode, where the scene still owns
 * movement, collisions and presence). `wake` undoes EXACTLY what was done,
 * on exactly the game it was done to, when the view closes or loses its
 * context — never whatever game is current by then.
 *
 * One hold at a time: while a loop is parked or simulating, a second
 * `park` or `simulate` does nothing, so the callback `wake` restores is
 * always the game's own and never `headlessStep`. Waking twice, or without
 * a hold, does nothing. Resets use the same ownership while settling scenes;
 * this helper has no dependency on a renderer or the lazy 3D chunk.
 */
export class PhaserLoopPark {
    private release: (() => void) | null = null;

    /** Sleep this game's loop. A game with no loop (none booted yet) is left alone. */
    park(game: { readonly loop?: ParkableLoop } | null | undefined): void {
        const loop = game?.loop;
        if (!loop || this.release) return;
        loop.sleep();
        this.release = () => loop.wake();
    }

    /**
     * Keep this game's loop running, but step it with `Game.headlessStep`:
     * every scene updates, nothing renders. A game with no loop is left alone.
     */
    simulate(game: SimulableGame | null | undefined): void {
        const loop = game?.loop;
        if (!game || !loop || this.release) return;
        const replaced = loop.callback;
        loop.callback = game.headlessStep.bind(game);
        this.release = () => {
            loop.callback = replaced;
        };
    }

    /** Undo the `park` or `simulate` this holds, once. */
    wake(): void {
        const release = this.release;
        this.release = null;
        release?.();
    }
}
