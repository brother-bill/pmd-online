import { BALANCE } from '../../shared/config/balance.config';
import { describeError } from './webgl-support';

/** The members of Phaser's `TimeStep` the watch reads. */
export interface WatchedLoop {
    /** Bumped by every step, before the game's callback runs. */
    readonly frame: number;
    /** False while the loop is parked (`PhaserLoopPark.park` sleeps it) or destroyed. */
    readonly running: boolean;
}

export interface WatchedGame {
    readonly loop?: WatchedLoop;
}

/** What the watch reads from the page; a spec hands in its own. */
export interface LoopWatchHost {
    now(): number;
    /** The tab is hidden: the browser runs no animation frames, so a still loop means nothing. */
    hidden(): boolean;
    setInterval(callback: () => void, ms: number): ReturnType<typeof setInterval>;
    clearInterval(handle: ReturnType<typeof setInterval>): void;
}

export interface LoopWatchHandlers {
    /** The loop has not stepped for `stalledMs`. Once per stop: a loop has to step again to be reported again. */
    stopped(stalledMs: number): void;
    /** The loop stepped again after `stopped`. */
    resumed?(): void;
}

export interface LoopWatchOptions {
    stoppedAfterMs: number;
    checkEveryMs: number;
}

export const BROWSER_HOST: LoopWatchHost = {
    now: () => performance.now(),
    hidden: () => document.visibilityState === 'hidden',
    setInterval: (callback, ms) => setInterval(callback, ms),
    clearInterval: handle => clearInterval(handle),
};

/**
 * Watch Phaser's game loop for a stop nobody asked for. A throw inside
 * Phaser's frame step leaves `RequestAnimationFrame.step` before it asks for
 * the next frame, so the loop ends for good with `running` still true and
 * nothing on screen saying so: a loading curtain down over it would wait out
 * its time limit and lift onto a frozen picture (#6007).
 *
 * Every `checkEveryMs` it reads `game.loop.frame`. A loop that has not
 * stepped for `stoppedAfterMs`, over at least two of those reads, is
 * reported to `handlers.stopped`. It is never reported:
 *
 * - while the tab is hidden (the browser runs no animation frames then);
 * - while the loop is parked on purpose (`loop.running === false`: a 3D
 *   view's `PhaserLoopPark.park`, the test API's reset, a destroyed game);
 * - after a main thread blocked for the whole span, because the read after
 *   it is only the first stale one, and the loop gets its frame before the
 *   next.
 *
 * Each of those starts the count again. Returns the way to stop watching.
 *
 * It only reports: it does not start the loop again. The throw that stopped
 * the loop is its own report, `loopStoppedAfterMs` or more before this one,
 * and is named in this one too (`loopStoppedReport`).
 * Stepping on is not safe after every throw: one out of a scene handoff
 * leaves the new scene half built and `SceneManager._queue` whole, and the
 * next step runs that queue again from its first entry. So guard the throw
 * at its source.
 */
export function watchGameLoop(
    game: WatchedGame,
    handlers: LoopWatchHandlers,
    options: LoopWatchOptions = {
        stoppedAfterMs: BALANCE.sceneLoading.loopStoppedAfterMs,
        checkEveryMs: BALANCE.sceneLoading.loopCheckEveryMs,
    },
    host: LoopWatchHost = BROWSER_HOST,
): () => void {
    const readsNeeded = Math.max(2, Math.ceil(options.stoppedAfterMs / options.checkEveryMs));
    let lastFrame: number | null = game.loop?.frame ?? null;
    let stillSince = host.now();
    let staleReads = 0;
    let reported = false;

    const check = () => {
        const loop = game.loop;
        const now = host.now();
        const stepped = !!loop && loop.frame !== lastFrame;
        if (stepped) {
            if (reported && lastFrame !== null) {
                reported = false;
                handlers.resumed?.();
            }
            lastFrame = loop.frame;
        }
        if (!loop || stepped || !loop.running || host.hidden()) {
            stillSince = now;
            staleReads = 0;
            return;
        }
        staleReads++;
        const stalledMs = now - stillSince;
        if (reported || staleReads < readsNeeded || stalledMs < options.stoppedAfterMs) return;
        reported = true;
        handlers.stopped(stalledMs);
    };

    const handle = host.setInterval(check, options.checkEveryMs);
    return () => host.clearInterval(handle);
}

/** Sentry keeps a tag value to 200 characters. */
const TAG_MAX = 200;
/** As much of a stack as says where it was thrown. */
const STACK_MAX = 4_000;

/**
 * The one handled report a page sends for a stopped loop. `thrown` is the
 * last error nobody caught before the stop, and how long before the loop was
 * last seen stepping (`stalledMs` ago): the throw that ended the loop is at
 * most one read of the watch old, so a small `error_before_ms` is that throw
 * and a large one is something else. `none` says nothing was thrown at all.
 */
export function loopStoppedReport(facts: {
    stalledMs: number;
    scene?: string | null;
    curtain?: string | null;
    thrown?: { error: unknown; beforeMs: number } | null;
}): {
    where: string;
    message: string;
    tags: Record<string, string>;
    extra: Record<string, unknown>;
} {
    const { thrown } = facts;
    const stack = thrown?.error instanceof Error ? thrown.error.stack : undefined;
    return {
        where: 'game-loop-stopped',
        message: 'The Phaser game loop stopped stepping',
        tags: {
            stalledMs: String(Math.round(facts.stalledMs)),
            scene: facts.scene ?? 'none',
            curtain: facts.curtain ?? 'none',
            error: thrown ? describeError(thrown.error).slice(0, TAG_MAX) : 'none',
            ...(thrown ? { error_before_ms: String(Math.round(thrown.beforeMs)) } : {}),
        },
        extra: stack ? { stack: stack.slice(0, STACK_MAX) } : {},
    };
}
