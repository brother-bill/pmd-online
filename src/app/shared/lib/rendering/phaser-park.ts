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
    /** The game's canvas, which `simulate`'s `hideCanvas` hides while the hold is out. */
    readonly canvas?: { readonly style: { visibility: string } } | null;
    /** The game's emitter: `POST_RENDER` says a real frame reached the canvas. */
    readonly events?: GameRenderEvents;
}

/** The slice of Phaser's game emitter the canvas reveal listens on. */
export interface GameRenderEvents {
    on(event: string, fn: (renderer: unknown) => void): unknown;
    off(event: string, fn: (renderer: unknown) => void): unknown;
}

/** What a `simulate` hold takes besides the loop. */
export interface SimulateOptions {
    /**
     * Hide Phaser's canvas while the hold is out (a 3D view drawing in its
     * place), and show it again only once Phaser has DRAWN a frame after
     * the hold is released (`revealOnFreshFrame`).
     */
    readonly hideCanvas?: boolean;
}

/**
 * `Phaser.Core.Events.POST_RENDER`, written out because this file may not
 * import the bundle (a spec's Phaser stub carries no events). The real step
 * emits it with the renderer; `Game.headlessStep` emits it with null.
 */
export const PHASER_POST_RENDER = 'postrender';

/**
 * Every hide on one canvas, across every park: the visibility it had before
 * the first, how many are still out, and the reveal waiting on a fresh frame
 * once the last went. Keyed on the canvas, as `simulateHolds` is on the loop.
 */
const canvasHolds = new WeakMap<object, { visibility: string; holds: number; cancelReveal?: () => void }>();

/**
 * Hide a game's canvas until the returned release is called, then keep it
 * hidden until Phaser has drawn a fresh frame onto it.
 *
 * A canvas Phaser stopped drawing on (a headless hold) keeps its last frame,
 * which is the picture from BEFORE the 3D view went up: the walker where it
 * stood then, and none of the camera fade drawn since. Shown at once, that
 * frame is on screen until the loop's next draw. Leaving the plot by the
 * west road did exactly that (owner playtest 2026-11-20): the camp faded to
 * black in 3D, the view went, the stale 2D road showed for a frame, Phaser
 * drew the faded camera black again, and then the square came up. So the
 * canvas comes back in the first `POST_RENDER` that carries a renderer,
 * which is inside the same animation frame as that draw: the first picture
 * shown is the current one. A game with no emitter to say so (a spec's
 * double) is shown at once.
 */
function hideCanvasUntilFreshFrame(game: SimulableGame): (() => void) | null {
    const canvas = game.canvas;
    if (!canvas?.style) return null;
    let held = canvasHolds.get(canvas);
    if (!held) {
        held = { visibility: canvas.style.visibility, holds: 0 };
        canvasHolds.set(canvas, held);
    }
    // A reveal still waiting on its frame is called off: a new view covers it.
    held.cancelReveal?.();
    held.cancelReveal = undefined;
    held.holds++;
    canvas.style.visibility = 'hidden';
    const hold = held;
    return () => {
        if (--hold.holds > 0) return;
        const show = (): void => {
            hold.cancelReveal?.();
            hold.cancelReveal = undefined;
            canvasHolds.delete(canvas);
            canvas.style.visibility = hold.visibility;
        };
        const events = game.events;
        if (!events) {
            show();
            return;
        }
        const onRender = (renderer: unknown): void => {
            if (renderer) show();
        };
        events.on(PHASER_POST_RENDER, onRender);
        hold.cancelReveal = () => { events.off(PHASER_POST_RENDER, onRender); };
    };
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
     * With `hideCanvas` the canvas is hidden too, and on `wake` it comes
     * back on Phaser's first drawn frame, never on the stale one it kept.
     */
    simulate(game: SimulableGame | null | undefined, options: SimulateOptions = {}): void {
        const loop = game?.loop;
        if (!game || !loop || this.release) return;
        const showCanvas = options.hideCanvas ? hideCanvasUntilFreshFrame(game) : null;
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
            // The step first: the canvas waits for a frame that step draws.
            if (--hold.holds <= 0) {
                simulateHolds.delete(loop);
                loop.callback = hold.own;
            }
            showCanvas?.();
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
