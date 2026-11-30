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
 *
 * ── THE PAUSE ON EVERY TILE (2026-11-30) ──
 *
 * "Holding a direction stutters on each tile whenever another Pokémon is on
 * the floor" (owner). Measured per frame at 60fps, the camera stood still
 * between two held steps for 2 frames alone, 3 with a follower in step, and
 * 10 whenever anything on camera stepped diagonally — 2.5 tiles a second
 * against the configured 4. Three separate holds, all in the hand-off between
 * rounds rather than in the walk itself:
 *
 * - The round ended on an unconditional frame yield, the prompt reopened a
 *   frame later, and the step that prompt started did not move until the frame
 *   after that. Now the yield is skipped when the round already spanned a
 *   frame (`TurnEngine.roundSpannedFrame`), the step moves in the frame it
 *   starts, and the distance the last step overshot its tile by is carried
 *   into the next (`DungeonPlayer.stepCarryMs`) — so a held direction is one
 *   constant velocity across tiles.
 * - Followers tweened on Phaser's TweenManager, which keeps its OWN clock
 *   (`Date.now()`, gated to a fixed 60Hz gap) and starts a tween the frame
 *   after it is added. They landed a frame or two after the leader and the
 *   round waited. A follower's walk is now integrated from the same scene
 *   `update` delta the leader uses (`EnemyEntity.runWalk`), and is given the
 *   leader's head start (`followerWalkPlan`), so both land in one frame.
 * - A diagonal is 354ms at the shared pace and the leader's orthogonal step is
 *   250ms, so one wandering enemy on camera held every round for 104ms. While
 *   the leader is stepping, a follower's walk now lasts exactly as long as HIS
 *   step (`followerWalkPlan`): its speed is constant within the step and is
 *   the leader's pace times 1, sqrt(2) or 1/sqrt(2) — every body takes the
 *   same time per tile, which is what the original games do. This is the
 *   leader's WHOLE step, fixed when he commits to it; it is not the remaining
 *   time rejected above, which changed with every round's decision latency.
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

/** What a follower needs to know about the step the leader is in. */
export interface LeaderStep {
    /** How long he has already been walking it. */
    elapsedMs: number;
    /** How long the whole step takes, start to landing. */
    totalMs: number;
    /** The tile he is stepping off, for the partner that trails him onto it (`EnemyEntity.coastBehindLeader`). */
    from?: { x: number; y: number };
}

/**
 * The most of the leader's elapsed step a follower is handed as a head start,
 * as a fraction of its own walk. A follower decides in the same tick the
 * leader commits, so the honest head start is a frame or two; one that decides
 * late (an ally turn that awaited something) would otherwise jump most of a
 * tile to "catch up" with a step it was never part of.
 */
export const FOLLOWER_HEAD_START_MAX_FRACTION = 1 / 3;

/**
 * How long a follower's walk lasts and how far into it it starts.
 *
 * With the leader stepping, the walk is HIS step: the same duration, entered
 * at the point he has reached, so the two land in the same frame and the round
 * ends when he lands. Without him (he swung, waited, or a world tick is
 * running the round) there is nothing to match and the walk covers its own
 * distance at the shared pace, as it always has.
 *
 * A drifted sprite — further from its tile than any real step — keeps the old
 * arithmetic either way: `clampStepDurationMs` and `maxCatchUpStepPx` are the
 * catch-up story and the leader's step has no opinion on it.
 */
export function followerWalkPlan(
    stepPx: number,
    running: boolean,
    leader: LeaderStep | null,
): { durationMs: number; headStartMs: number } {
    const own = clampStepDurationMs(
        stepPx > 0 ? walkDurationMs(stepPx, running) : defaultStepDurationMs(running),
        running,
    );
    const realStep = stepPx <= TILE_PX * Math.SQRT2 + 0.5;
    if (!leader || leader.totalMs <= 0 || !realStep) return { durationMs: own, headStartMs: 0 };
    const durationMs = clampStepDurationMs(leader.totalMs, running);
    const headStartMs = Math.max(
        0,
        Math.min(leader.elapsedMs, durationMs * FOLLOWER_HEAD_START_MAX_FRACTION),
    );
    return { durationMs, headStartMs };
}

/**
 * Slack when deciding a per-frame walk has landed. Sixty 16.667ms frames sum
 * to a hair under or over a second depending on rounding, and a walk that
 * misses its landing by that hair lands a whole frame late — the round then
 * waits on it. Far below anything visible: 0.01ms is a thousandth of a pixel.
 */
export const WALK_LANDING_SLACK_MS = 0.01;
/** The same slack for a walk that measures its landing in pixels. */
export const WALK_LANDING_SLACK_PX = 0.001;
