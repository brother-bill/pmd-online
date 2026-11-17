import { BALANCE } from '../../../shared/config/balance.config';
import { DungeonConfig } from '../../../shared/lib/floor-generator/tile-config';
import type { Direction8 } from '../../../shared/types/grid';
import { chebyshev, deltaToDir } from '../../../shared/lib/grid/grid-util';
import { clampStepDurationMs, walkDurationMs } from './grid-walk';
import type { GridPosition } from '../../../shared/types/grid';

/**
 * A teammate's ghost, walked from the ORDERED step stream (doc 55 §4.9).
 *
 * The ghost used to glide toward the latest 100ms presence sample in a flat
 * 160ms, so two steps inside one sample became one double-speed glide that
 * cut the corner, and a late sample was a pause. `peerMoved` already carries
 * every committed step, in order and without gaps; this plays them back one
 * tile at a time at the local walker's pace, which is interpolation of a
 * stream that has already happened rather than a guess about where the peer
 * is going.
 *
 * Pure and clock-injected: the scene reads `pose()` every frame and writes
 * the sprite, and the spec drives the same object with a number.
 *
 * - **Pace.** A step takes what the local walker's would
 *   (`walkDurationMs` / `clampStepDurationMs`): 250ms across a tile, 354ms
 *   on a diagonal. The next queued step starts the instant the last one
 *   lands, never on the next frame, so a queued walk is one continuous
 *   motion and the walk cycle is held across it.
 * - **Catch-up.** More than `BALANCE.ghostStepCatchUp` steps unfinished and
 *   the current step speeds up, doubling per extra step, capped at the run
 *   multiplier — no faster than a real walker can go, so a teammate holding
 *   Sprint is followed at their own pace. Still one tile at a time: a burst
 *   never becomes a diagonal across the corner it walked round.
 * - **Snap.** More than `BALANCE.ghostStepSnapTiles` behind, or a step that
 *   is not adjacent to the last one queued (a gap, a warp), jumps to the
 *   newest tile. Nothing that walks could close that honestly.
 * - **Back-stop.** Presence is still sampled (`reconcile`). If its tile and
 *   the queue's tail disagree for longer than `BALANCE.ghostStepDriftMs`
 *   while the stream says nothing new, the stream has missed something — a
 *   warp or a knock-back that is not a step — and the ghost snaps to
 *   presence. Any step that arrives restarts that window: the stream is
 *   alive, and it is the authority. Until the stream has said ANYTHING to
 *   this queue, presence is all there is, and it is followed at once: a
 *   ghost is rebuilt from presence on every floor, and the steps that
 *   arrived while its sprite loaded never reached it.
 */

export interface GhostStepClock {
    now(): number;
}

/** Where the ghost is drawn right now, in TILE units (fractional mid-step). */
export interface GhostPose {
    x: number;
    y: number;
    /** A step is in flight. */
    walking: boolean;
    /** The way the current (or last) step went; undefined before any step. */
    facing?: Direction8;
}

export type GhostStepOutcome = 'queued' | 'snapped' | 'ignored';

export interface GhostStepTuning {
    catchUp: number;
    snapTiles: number;
    driftMs: number;
    maxSpeed: number;
    /** Duration of one step at the base pace. */
    stepMs: (from: GridPosition, to: GridPosition) => number;
}

const TILE_PX = DungeonConfig.TILE.TILE_SIZE;

/** The local walker's pace across one step (never the run pace — see catch-up). */
export function ghostStepMs(from: GridPosition, to: GridPosition): number {
    const px = Math.hypot(to.x - from.x, to.y - from.y) * TILE_PX;
    return clampStepDurationMs(walkDurationMs(px, false), false);
}

export function defaultGhostStepTuning(): GhostStepTuning {
    return {
        catchUp: BALANCE.ghostStepCatchUp,
        snapTiles: BALANCE.ghostStepSnapTiles,
        driftMs: BALANCE.ghostStepDriftMs,
        maxSpeed: BALANCE.dungeonRunSpeedMultiplier,
        stepMs: ghostStepMs,
    };
}

interface Segment {
    to: GridPosition;
    startAt: number;
    durationMs: number;
}

export class GhostStepQueue {
    /** Where the current segment starts, or where the ghost stands. */
    private from: GridPosition;
    private segment?: Segment;
    private readonly waiting: GridPosition[] = [];
    private facing?: Direction8;
    /** When presence started disagreeing with the tail (scene clock). */
    private driftSince?: number;
    /** The stream has delivered a step (even one onto the tail) since this queue began. */
    private heard = false;

    constructor(
        private readonly clock: GhostStepClock,
        start: GridPosition,
        private readonly tuning: GhostStepTuning = defaultGhostStepTuning(),
    ) {
        this.from = { x: start.x, y: start.y };
    }

    /** The newest tile the stream has given us — where the ghost is heading. */
    get tail(): GridPosition {
        const last = this.waiting[this.waiting.length - 1] ?? this.segment?.to ?? this.from;
        return { x: last.x, y: last.y };
    }

    /** Steps not yet finished: the one in flight plus the ones waiting. */
    get behind(): number {
        this.advance();
        return this.behindNow();
    }

    /** One committed step from the ordered stream. */
    push(to: GridPosition): GhostStepOutcome {
        this.advance();
        const distance = chebyshev(this.tail, to);
        this.heard = true;
        if (distance === 0) return 'ignored';
        this.driftSince = undefined;
        if (distance !== 1 || this.behindNow() + 1 > this.tuning.snapTiles) {
            this.snapTo(to);
            return 'snapped';
        }
        if (!this.segment) {
            this.startSegment(to, this.clock.now());
        } else {
            this.waiting.push({ x: to.x, y: to.y });
            this.retimeSegment();
        }
        return 'queued';
    }

    /**
     * The presence back-stop, on every presence sample. Returns true when it
     * snapped the ghost to `presence`.
     */
    reconcile(presence: GridPosition): boolean {
        this.advance();
        const now = this.clock.now();
        if (chebyshev(presence, this.tail) === 0) {
            this.driftSince = undefined;
            return false;
        }
        if (!this.heard) {
            this.snapTo(presence);
            return true;
        }
        if (this.driftSince === undefined) {
            this.driftSince = now;
            return false;
        }
        if (now - this.driftSince <= this.tuning.driftMs) return false;
        this.snapTo(presence);
        return true;
    }

    /** Jump to `to` and drop everything queued. */
    snapTo(to: GridPosition): void {
        this.from = { x: to.x, y: to.y };
        this.segment = undefined;
        this.waiting.length = 0;
        this.driftSince = undefined;
    }

    /** Milliseconds until the queue drains (0 when nothing is walking). */
    drainsInMs(): number {
        this.advance();
        const segment = this.segment;
        if (!segment) return 0;
        let left = segment.startAt + segment.durationMs - this.clock.now();
        let from = segment.to;
        let behind = this.waiting.length;
        for (const to of this.waiting) {
            left += this.tuning.stepMs(from, to) / this.speedFor(behind);
            behind--;
            from = to;
        }
        return Math.max(0, left);
    }

    /** Where to draw the ghost now. */
    pose(): GhostPose {
        this.advance();
        const segment = this.segment;
        if (!segment) return { x: this.from.x, y: this.from.y, walking: false, facing: this.facing };
        const t = Math.min(1, Math.max(0, (this.clock.now() - segment.startAt) / segment.durationMs));
        return {
            x: this.from.x + (segment.to.x - this.from.x) * t,
            y: this.from.y + (segment.to.y - this.from.y) * t,
            walking: true,
            facing: this.facing,
        };
    }

    private behindNow(): number {
        return (this.segment ? 1 : 0) + this.waiting.length;
    }

    /** Speed multiple for a step started with `behind` steps unfinished. */
    private speedFor(behind: number): number {
        const over = behind - this.tuning.catchUp;
        return over > 0 ? Math.min(this.tuning.maxSpeed, 2 ** over) : 1;
    }

    private startSegment(to: GridPosition, startAt: number): void {
        const behind = 1 + this.waiting.length;
        this.facing = deltaToDir(to.x - this.from.x, to.y - this.from.y);
        this.segment = {
            to: { x: to.x, y: to.y },
            startAt,
            durationMs: this.tuning.stepMs(this.from, to) / this.speedFor(behind),
        };
    }

    /** A step joined the queue: re-pace the one in flight, keeping its progress. */
    private retimeSegment(): void {
        const segment = this.segment;
        if (!segment) return;
        const now = this.clock.now();
        const progress = Math.min(1, (now - segment.startAt) / segment.durationMs);
        const durationMs = this.tuning.stepMs(this.from, segment.to) / this.speedFor(this.behindNow());
        if (durationMs >= segment.durationMs) return;
        segment.durationMs = durationMs;
        segment.startAt = now - progress * durationMs;
    }

    /** Land every step whose time is up; the next starts where the last ended. */
    private advance(): void {
        const now = this.clock.now();
        while (this.segment && now >= this.segment.startAt + this.segment.durationMs) {
            const landedAt = this.segment.startAt + this.segment.durationMs;
            this.from = this.segment.to;
            this.segment = undefined;
            const next = this.waiting.shift();
            if (next) this.startSegment(next, landedAt);
        }
    }
}
