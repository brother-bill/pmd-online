import type Phaser from 'phaser';

/**
 * The game clock tracks WALL time, at any frame rate (fleet/job-608).
 *
 * Phaser's `TimeStep` does not hand the game the time that actually elapsed.
 * `smoothDelta()` clamps every frame's delta to ONE 60fps frame — 16.67ms —
 * whenever either of these holds:
 *
 * - `!inFocus`: the window is not focused. Merely unfocused, not hidden: a
 *   visible game on a second monitor while the player types elsewhere, and
 *   every headless browser, whose window never has OS focus at all.
 * - `_coolDown > 0`: the first `panicMax` frames (120 by default) after the
 *   loop starts and after every focus/resume event.
 *
 * At 60fps clamping 16.7ms to 16.7ms changes nothing, which is why this is
 * invisible on a desktop. Below 60fps it is a slow-motion switch on the whole
 * simulation — physics, tweens, timers, animations — because the sim then
 * advances 16.67ms per RENDERED frame instead of per elapsed millisecond.
 * Measured on this game with a software renderer (job-608):
 *
 * | frame rate | focused    | unfocused (before this fix) |
 * |------------|------------|-----------------------------|
 * | 20 fps     | 160 px/s   | 36 px/s                     |
 * | 13 fps     | ~150 px/s  | 29 px/s                     |
 * |  7 fps     | ~120 px/s  | 13 px/s                     |
 *
 * — the hub walker's own 160px/s WALK_SPEED, against what a player holding a
 * direction key for one second actually covers. The 7fps row is the GitHub
 * runner: 3px per 220ms of held key, which is how the two Landing walk specs
 * failed on shard 3 of run 34937103082 while passing everywhere else.
 *
 * What we keep is the part that earns its keep: the spike guard one branch
 * further down, `delta > _min`, which substitutes the last sane delta. THAT
 * is what stops a tab restored after a minute from fast-forwarding the world
 * in one frame — not the clamp above it, which only makes a slow device play
 * the game slowly.
 *
 * We keep it, but not at the vendor's threshold, because at 200ms that guard
 * is not a guard — it is a latch (fleet/job-660 follow-up). Read it again:
 *
 * ```js
 * if (delta > this._min) {
 *     delta = history[idx];            // the last 'sane' delta
 *     delta = Math.min(delta, this._min);
 * }
 * history[idx] = delta;                // …which is then written BACK
 * ```
 *
 * It does not clamp the frame, it *replaces* it with the smoothing history —
 * and then stores the replacement. So the moment a machine's frame time stays
 * above `_min`, every frame is substituted, every substitution is fed back,
 * and the history can never learn a real delta again. It sticks at whatever
 * seeded it, which `resetDelta` sets to one 60fps frame. There is no recovery
 * path: the clock is latched at 16.67ms per frame for the life of the game,
 * however long the frames actually take.
 *
 * `fps.min` defaults to 5, so the cliff is at 200ms — and a software renderer
 * lands right on it. A GitHub runner sustaining 4fps reported
 * `{fps: 4, rawDelta: 317, delta: 17, simSecondsPerSecond: 0.07}`: the world
 * being told 7% of the time that passed, forever, with the window focused and
 * the cool-down already spent. Both of the earlier fixes were in place and
 * neither could help, because this is the third branch, not the first two.
 *
 * So the threshold moves to `SPIKE_FLOOR_MS`. A frame over a second is a real
 * discontinuity — a restored tab, a suspended process, a long GC — and still
 * gets substituted. A frame of 317ms is a slow computer, and the time on it
 * genuinely elapsed, so the simulation is told so.
 *
 * A hidden tab is untouched: `HIDDEN` → `Game.onHidden` → `loop.pause()` +
 * the PAUSE event still pause the game, and the browser stops firing rAF
 * anyway. This is only about the window being unfocused, or young.
 *
 * `blur` is replaced rather than answered with a listener: `Game.boot()`
 * registers its own BLUR listener whenever the DOM is ready, which can be
 * before or after this call, and a listener that runs first would just be
 * overwritten by `Game.onBlur` → `loop.blur()`. The method is the one thing
 * that call goes through in either order.
 */

/**
 * `TimeStep#panicMax` after the fix: no cool-down frames at all.
 *
 * The cool-down discards deltas right after a start/resume, when the first
 * frame's raw delta can be the whole time the tab was away. Every one of
 * those is already over `_min` and already handled by the spike guard, which
 * is per-frame and does not need a 120-frame window to notice — so the only
 * thing the window still does is clamp the sane frames after it.
 */
const PANIC_FRAMES = 0;

/**
 * How long a frame has to be before it is treated as a gap rather than a slow
 * frame — `TimeStep#_min` after the fix, up from the vendor's 200ms.
 *
 * One second is chosen to sit above anything a renderer can do honestly and
 * below anything that is really a discontinuity. The slowest frame measured on
 * a software-rendered runner is ~320ms; a tab restored from the background
 * comes back with seconds or minutes. Nothing legitimate lives in between.
 */
const SPIKE_FLOOR_MS = 1000;

/** The slice of `Phaser.Core.TimeStep` this patch touches. */
interface GameClock {
    blur(): void;
    panicMax: number;
    /** `fps.min`; the vendor derives `_min` from it, once, in the constructor. */
    minFps: number;
    /** The spike guard's threshold in ms. Derived, so it is set directly. */
    _min: number;
    resetDelta(): void;
}

/**
 * Make `game`'s simulation advance in real time at any frame rate.
 *
 * Returns the undo, so a game destroyed mid-session (or a spec) can put the
 * vendor behaviour back.
 */
export function keepGameClockRealTime(game: Phaser.Game): () => void {
    const loop = game.loop as unknown as GameClock;
    if (!loop) return () => undefined;

    const vendorBlur = loop.blur;
    const vendorPanicMax = loop.panicMax;
    const vendorMinFps = loop.minFps;
    const vendorMin = loop._min;

    loop.blur = () => undefined;
    loop.panicMax = PANIC_FRAMES;
    // `_min` is computed from `minFps` in the constructor and never again, so
    // setting the threshold means setting the derived field; `minFps` follows
    // so anything reading the config back sees one answer, not two.
    loop._min = SPIKE_FLOOR_MS;
    loop.minFps = 1000 / SPIKE_FLOOR_MS;
    // `start()` already ran its own resetDelta with the vendor panicMax, so
    // the loop is mid-cool-down right now — on a slow box that is the first
    // several seconds of play, which is exactly when the player is walking
    // out of the opening scene. Re-reset to spend it.
    loop.resetDelta();

    return () => {
        loop.blur = vendorBlur;
        loop.panicMax = vendorPanicMax;
        loop.minFps = vendorMinFps;
        loop._min = vendorMin;
    };
}
