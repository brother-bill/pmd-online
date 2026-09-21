import { BALANCE } from '../../config/balance.config';
import { DungeonConfig } from '../../config/dungeon.config';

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
 * The fix is to give the tween the round's own length rather than a constant:
 * `TurnEngine.stepDurationMs()` reports what the leader has left of his step,
 * so a follower's tween lands with him and the party moves as one body. When
 * the leader is not stepping at all (he swung, ate a Gummi, or a world tick
 * is running the round) there is nothing to match, so the walk falls back to
 * one orthogonal tile at the shared pace.
 */

const TILE_PX = DungeonConfig.TILE.TILE_SIZE;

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
 * The ceiling is the diagonal (see above). The floor is half a tile's worth
 * of time: a follower is handed what the leader has LEFT of his step, and if
 * the round somehow resolves a few milliseconds before he lands, matching him
 * exactly would teleport the follower across its tile. Landing a frame or two
 * behind him is the better failure — that is merely the old behaviour, and it
 * is not a snap.
 */
export function clampStepDurationMs(ms: number, running: boolean): number {
    const floor = defaultStepDurationMs(running) / 2;
    return Math.max(floor, Math.min(ms, maxStepDurationMs(running)));
}
