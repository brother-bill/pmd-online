/**
 * A tap shorter than a frame is still a press.
 *
 * ## Why polling `Key.isDown` loses presses
 *
 * Phaser's `KeyboardManager` does NOT buffer key edges for the next frame.
 * Its `onKeyDown`/`onKeyUp` DOM handlers push the event and then emit
 * `MANAGER_PROCESS` **synchronously, inside the DOM handler**
 * (`KeyboardManager.js` `startListeners`), which runs `KeyboardPlugin.update`
 * on the spot: `Key.onDown` sets `isDown = true, _justDown = true`, and
 * `Key.onUp` sets them both back to `false` again.
 *
 * Gameplay reads that state one layer away, from the scene's `update` — and
 * `Game.step` runs `scene.update()` before anything else touches input. So a
 * keydown and its keyup that both land in the gap between two `scene.update`
 * calls cancel each other out *before any poller can see them*: `isDown` is
 * false, `_justDown` is false, `Phaser.Input.Keyboard.JustDown()` is false.
 * The press left no trace at all.
 *
 * On a quiet 60Hz frame that only eats taps under ~16ms. The problem is that
 * the window is a FRAME, not a constant: a 120ms hitch (an atlas decode, a
 * GC pause, a scene's first tween batch) turns an ordinary 80ms human tap
 * into a press the game never received. The player sees the game ignore
 * them, and nothing anywhere reports a dropped input.
 *
 * Found 2026-09-21 chasing `ally-tactics.spec.ts`'s intermittent "the leader
 * never got clear of the rooted tile": the walk presses `ArrowX` and reads
 * the leader's tile, and the presses that failed to convert to turns were
 * exactly the ones whose keyup beat the next `scene.update`. It reproduced
 * across three `RUN_SEED` values and varied run to run on one seed, because
 * the floor was never involved — only the length of a frame was. (The
 * follower-pacing work of the day before was the first suspect and is
 * exonerated: the partner in the failing half is rooted by "Wait there" and
 * contributes no tween to the round at all.)
 *
 * ## What this does
 *
 * Banks the keydown EDGE and hands it to exactly one frame.
 *
 * A key's down event is recorded as it arrives (between frames, always —
 * a DOM event cannot interleave with a frame's body). `beginFrame()` then
 * promotes the taps banked since the last frame to "live" and retires the
 * previous frame's, so `isDown()` reports a key that was pressed and
 * released in the gap as down for that ONE frame, and never again.
 *
 * Deliberately one frame and no queue. A tap that arrives while the turn is
 * locked mid-round is still dropped, which is the documented input rule
 * (`turn-pacing-probe.spec.ts`'s header) — the latch makes a press visible
 * for as long as holding the key would have, and not one frame longer.
 * Buffering it into the next round instead would be a different feature:
 * inputs replaying after the player stopped asking for them.
 */

/**
 * The slice of a Phaser `Key` this needs. Structural on purpose: the latch
 * is what stands between a press and the poll, so it must be testable
 * without a Phaser scene under it.
 */
export interface PolledKey {
    readonly isDown: boolean;
}

export class KeyTapLatch {
    /** Taps banked since `beginFrame()` — the next frame's edges. */
    private pending = new Set<PolledKey>();
    /** Taps this frame may act on; retired by the next `beginFrame()`. */
    private live = new Set<PolledKey>();

    /**
     * Record a keydown edge. Wire this to the Key's own `down` event, and
     * let the scene's existing binding bookkeeping detach it — the latch
     * holds no listeners of its own, so a rebuilt walker cannot leave one
     * firing into the new one's frame.
     */
    tapped(key: PolledKey): void {
        this.pending.add(key);
    }

    /**
     * Advance a frame: this frame sees the edges banked since the last one.
     *
     * Call it FIRST in the frame and unconditionally — before any early
     * return, so a frame that bails (a torn-down sprite) still retires the
     * taps it declined to read rather than leaking them into the next one.
     *
     * The two sets are swapped rather than reallocated: this runs 60x a
     * second and is usually empty on both sides.
     */
    beginFrame(): void {
        const retired = this.live;
        this.live = this.pending;
        retired.clear();
        this.pending = retired;
    }

    /** Held now, or pressed-and-released since the last frame. */
    isDown(key: PolledKey | undefined): boolean {
        return !!key && (key.isDown || this.live.has(key));
    }

    /**
     * True only for the sub-frame case — the caller still owes its own
     * `JustDown()` for a key that is genuinely held.
     */
    wasTapped(key: PolledKey | undefined): boolean {
        return !!key && this.live.has(key);
    }
}
