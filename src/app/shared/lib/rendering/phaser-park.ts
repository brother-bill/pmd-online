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
 * Every `simulate` hold on one loop, across every park: the game's own frame
 * step, saved by the first hold, and how many holds are still out. Keyed on
 * the loop, so it describes that loop and no other game's.
 */
const simulateHolds = new WeakMap<SteppableLoop, { own: LoopStep; holds: number }>();

/** Told each time a 3D view hands Phaser's drawing over (`simulate`): see `onPhaserSimulated`. */
const simulatedListeners = new Set<() => void>();

/**
 * Listen for a 3D view taking the picture over from Phaser: `simulate` is
 * what every in-place 3D view calls once its own renderer is built, the
 * moment before its loop starts. The camp's walk service reads it as "a
 * frame is coming" for the door's curtain (`Camp3dWalkService`). Returns
 * the way to stop listening.
 */
export function onPhaserSimulated(listener: () => void): () => void {
    simulatedListeners.add(listener);
    return () => simulatedListeners.delete(listener);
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
 * One hold at a time per park: while it is parked or simulating, a second
 * `park` or `simulate` on it does nothing. Waking twice, or without a hold,
 * does nothing. Resets use the same ownership while settling scenes; this
 * helper has no dependency on a renderer or the lazy 3D chunk.
 *
 * `simulate` holds from DIFFERENT parks may overlap on one loop, and they
 * are counted (`simulateHolds`): the first saves the game's own step, the
 * last to wake puts it back, in whatever order they wake. Each used to save
 * whatever callback it found, so a reset taken while the Colosseum's 3D
 * view was up saved `headlessStep`; the view woke first as its scene shut
 * down, the reset woke last and put `headlessStep` back, and Phaser never
 * drew again on that page (2026-10-31: the Guild Grounds' prompt kept its
 * zoom-3 raster at zoom 1, because a label follows the live zoom on
 * `prerender` and nothing rendered).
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
        let held = simulateHolds.get(loop);
        if (!held) {
            held = { own: loop.callback, holds: 0 };
            simulateHolds.set(loop, held);
            loop.callback = game.headlessStep.bind(game);
        }
        held.holds++;
        const hold = held;
        for (const listener of [...simulatedListeners]) listener();
        this.release = () => {
            if (--hold.holds > 0) return;
            simulateHolds.delete(loop);
            loop.callback = hold.own;
        };
    }

    /**
     * Keep every scene updating every frame, but DRAW only one frame in
     * `every` (`Game.headlessStep` for the rest): the Stadium's club behind a
     * running song on the low-effects path (owner report 2026-11-06), where
     * the room is backdrop to a highway and its six additive cones were the
     * GPU's biggest bill. A loop under a `simulate` hold draws nothing
     * already and is left alone; `every` under 2 is no throttle.
     *
     * A `simulate` taken while this holds saves the throttled step as the
     * game's own, so waking this first hands that hold the real step back.
     */
    throttle(game: SimulableGame | null | undefined, every: number): void {
        const loop = game?.loop;
        if (!game || !loop || this.release || every < 2 || simulateHolds.has(loop)) return;
        const own = loop.callback;
        const headless = game.headlessStep.bind(game);
        let frame = 0;
        const throttled: LoopStep = (time, delta) => {
            if (frame++ % every === 0) own(time, delta);
            else headless(time, delta);
        };
        loop.callback = throttled;
        this.release = () => {
            if (loop.callback === throttled) loop.callback = own;
            const held = simulateHolds.get(loop);
            if (held?.own === throttled) held.own = own;
        };
    }

    /** Undo the `park`, `simulate` or `throttle` this holds, once. */
    wake(): void {
        const release = this.release;
        this.release = null;
        release?.();
    }
}
