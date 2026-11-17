import { BALANCE } from '../../../shared/config/balance.config';
import { DungeonConfig } from '../../../shared/lib/floor-generator/tile-config';

/**
 * How long a step across the dungeon grid takes — the ONE answer, for the
 * leader and for everything that walks beside him.
 *
 * Two motion models meet here and they have to agree, because a round is a
 * lockstep: everybody's step starts in the same tick and the round ends when
 * the slowest of them lands.
 *
 * - The leader is integrated per frame at a constant px/sec
 *   (`DungeonPlayer.updateMovement`), so his step takes as long as the
 *   distance demands — 250ms across a tile, 354ms across a diagonal.
 * - Allies and enemies tween (`EnemyEntity.executeMove`). A tween needs a
 *   duration up front, and until 2026-09-20 that duration was a flat 200ms
 *   whatever the distance. A follower therefore finished its tile 50ms early
 *   (154ms early on a diagonal) and stood frozen until the leader landed and
 *   the next round opened. That stop-start is what read as "allies are
 *   choppier than the player" — not the easing, which is Linear on both
 *   sides, and not the clock, which both read from the same Phaser loop.
 *
 * Between those two, on 2026-09-20, the tween was handed
 * `TurnEngine.stepDurationMs()` — what the LEADER HAS LEFT of his step. That
 * did make the party land together, and it is not what this file does now,
 * because landing together at a speed that changes every round is its own
 * artifact: a follower deciding 30% into the leader's step crossed a whole
 * 24px tile in 70% of a step, about 1.43x his pace, with a different multiple
 * each time. Constant-velocity motion reads as smooth; varying-velocity
 * motion reads as shaky, and under `pixelArt: true` a sprite crossing a
 * pixel-rounding boundary at a rate near the frame rate snaps between two
 * columns, which the eye reads as blur (owner report, same day).
 *
 * So the answer is DISTANCE OVER A CONSTANT SPEED — the leader's own
 * arithmetic, applied to the follower's own distance. Decisions resolve in
 * the same tick as the leader's commit, so starting together and moving at
 * one pace is what makes them land together; synchronising the END while
 * letting the SPEED float was solving the wrong half. Nobody reads
 * `stepDurationMs()` for a walk any more. When the leader is not stepping at
 * all (he swung, ate a Gummi, or a world tick is running the round) there is
 * no distance to have an opinion about, and the walk is one orthogonal tile
 * at the shared pace.
 *
 * Do not go back to a flat duration, and do not go back to the leader's
 * remaining time. Both are recorded above with what each one broke.
 *
 * ── AND THE THIRD REPORT WAS NOT THIS FILE'S AT ALL (2026-09-22) ──
 *
 * "Allies look shaky/blurry while walking, idle is smooth" came back a third
 * time with the durations above already shipped, so the next attempt measured
 * instead of tuning. Per-frame SCREEN-space deltas, 60 frames of a walk
 * (`pnpm run measure:camera-jitter`, and `__pmdTestApi.renderJitter(60)` for
 * the live twin): the ally's series was `8 8 8 … 3 3 3 … 3 −2 3 −2`, with 31
 * direction reversals — and the LEADER's series was identical, the same 31.
 *
 * That rules this file out. Both motion models were already producing the
 * same constant world velocity; what was quantised was the CAMERA. Phaser's
 * `roundPixels` floors the camera scroll to a whole WORLD pixel and lerps
 * from the floored value next frame, so at zoom 5 the camera may only move in
 * 5-screen-pixel steps while a walker covers 8 — every sprite in the frame
 * absorbs the 3px difference, and it changes sign. The fix is in
 * `rendering/camera-pixel-grid.ts` (scroll snaps to a SCREEN pixel, sprites
 * stay snapped); that file carries the table and the two rejected candidates.
 *
 * So: a fourth report about the party looking shaky is a RENDER question
 * until a measurement says otherwise. The tween durations here are already
 * the leader's own arithmetic, and there is nothing left to tune in them —
 * take the series first, and compare the ally's against the leader's before
 * touching anything. If the two series match, the cause is not per-entity.
 */

const TILE_PX = DungeonConfig.TILE.TILE_SIZE;

/**
 * Slack over a walk tween's own duration before its safety net fires. A
 * tween that is killed mid-flight (a warp, a drift resync) never fires
 * onComplete; every walk that awaits one caps the wait here so the worst
 * case is a dropped animation frame, not an input freeze.
 */
export const MOVE_TWEEN_GRACE_MS = 120;

/** Walk pace in px/sec, or the run pace while the run button is held. */
export function gridWalkSpeedPxPerSec(running: boolean): number {
    return running
        ? BALANCE.dungeonWalkSpeedPxPerSec * BALANCE.dungeonRunSpeedMultiplier
        : BALANCE.dungeonWalkSpeedPxPerSec;
}

/** Milliseconds to cover `px` at the current pace. */
export function walkDurationMs(px: number, running: boolean): number {
    return (px / gridWalkSpeedPxPerSec(running)) * 1000;
}

/**
 * One orthogonal tile — the length of a round nobody is stepping through,
 * and the fallback for any walk that cannot ask the leader.
 */
export function defaultStepDurationMs(running: boolean): number {
    return walkDurationMs(TILE_PX, running);
}

/**
 * The longest a single grid step may legitimately take: the diagonal.
 *
 * A bound, not a target. A sprite that has drifted (an MP resync, a killed
 * tween, an off-camera teleport that came back) would otherwise be handed a
 * duration proportional to a distance no step ever covers, and would crawl
 * across the room while the round waited on it.
 */
export function maxStepDurationMs(running: boolean): number {
    return walkDurationMs(TILE_PX * Math.SQRT2, running);
}

/**
 * Keep a measured step length inside what a single step can be.
 *
 * The CEILING is the diagonal (see above), and it is the whole catch-up
 * story. Duration comes from distance, so a drifted sprite asks for a
 * duration proportional to a distance no real step covers; capping it here
 * means the sprite covers that extra ground within one step — i.e. it catches
 * up by moving FASTER than the leader, by exactly the ratio of its drift to a
 * diagonal. That is deliberate, and `maxCatchUpStepPx` is what keeps it
 * bounded: see there for what happens past the bound.
 *
 * The FLOOR is half a tile's worth of time, and it now only guards the
 * degenerate case — a move re-issued onto the tile the sprite already stands
 * on, where distance is ~0 and so is the duration distance would buy. There
 * is nothing to see at that distance either way; the floor just keeps a
 * zero-length tween off the clock that the round's await and the
 * `MOVE_TWEEN_GRACE_MS` safety net both read.
 */
export function clampStepDurationMs(ms: number, running: boolean): number {
    const floor = defaultStepDurationMs(running) / 2;
    return Math.max(floor, Math.min(ms, maxStepDurationMs(running)));
}

/**
 * The furthest a follower may SLIDE back into place; past this it resyncs.
 *
 * A follower that is more than a step behind — a killed tween, an MP drift
 * resync, an off-camera teleport that came back — has to move faster than the
 * leader to close the gap, because the round will not wait for it
 * (`maxStepDurationMs` is a bound, not a target). The question is how much
 * faster, and the honest answer is that duration and speed cannot both be
 * bounded for an arbitrary distance: capping the duration lets speed grow
 * with the drift, and capping the speed lets a big drift crawl while the
 * round waits.
 *
 * Round pacing wins, so speed is bounded HERE instead, at the only place it
 * can be — the distance. Clamped to a diagonal's duration, covering this many
 * pixels is exactly `followerCatchUpSpeedMultiplier` times the leader's pace;
 * anything shorter is slower than that. So a follower closes a gap at up to
 * that multiple and no more, which reads as a deliberate hustle.
 *
 * Beyond it there is no speed that both looks like walking and arrives in
 * time, so the sprite does not walk: `EnemyEntity.executeMove` snaps it to its
 * tile, the same resync `warpTo` performs. A jump is the honest rendering of a
 * position that was already discontinuous, and it is bounded and legible in a
 * way that a silent 3.5x sprint across the room is not.
 *
 * The run multiplier cancels — it scales pace and the diagonal's duration
 * alike — so this is one distance for walking and running both. A real step
 * is at most one diagonal, well inside the bound, so nothing on the normal
 * path ever reaches this.
 */
export function maxCatchUpStepPx(): number {
    return TILE_PX * Math.SQRT2 * BALANCE.followerCatchUpSpeedMultiplier;
}
