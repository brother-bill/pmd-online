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
 * further down, `delta > _min` (200ms, i.e. below `fps.min` = 5fps), which
 * substitutes the last sane delta. THAT is what stops a tab restored after a
 * minute from fast-forwarding the world in one frame — not the clamp above
 * it, which only makes a slow device play the game slowly.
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

/** The slice of `Phaser.Core.TimeStep` this patch touches. */
interface GameClock {
    blur(): void;
    panicMax: number;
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

    loop.blur = () => undefined;
    loop.panicMax = PANIC_FRAMES;
    // `start()` already ran its own resetDelta with the vendor panicMax, so
    // the loop is mid-cool-down right now — on a slow box that is the first
    // several seconds of play, which is exactly when the player is walking
    // out of the opening scene. Re-reset to spend it.
    loop.resetDelta();

    return () => {
        loop.blur = vendorBlur;
        loop.panicMax = vendorPanicMax;
    };
}
