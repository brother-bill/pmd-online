import type { GridPosition } from '../../../../shared/types/grid';

/**
 * The run stop beside a buried item, after Explorers of Sky's dash. The
 * game's first interrupt on a run: a held Sprint walked tile after tile past
 * anything.
 *
 * The rule, the same for the keyboard and the pad:
 * - Only a step taken with Sprint AND a direction held. A plain walk and the
 *   click walk are never stopped.
 * - A step that brings a stop tile (a wall holding a buried item) into the
 *   leader's 8 neighbors, when it was not among the neighbors of the tile the
 *   step left, stops the run once it lands. The leader stands until the
 *   direction or Sprint is let go and pressed again.
 * - Running along a wall beside the same item keeps it a neighbor, so it
 *   stops the run once. Leaving it and coming back is a new arrival and
 *   stops it again.
 *
 * "Already adjacent" is read from the step's own two tiles, not remembered
 * between steps, so a warp, a displacement or a confused stumble cannot
 * leave a stale set behind. Kept apart from the walker so the rule can be
 * pinned without one, as `hunger-stop.ts` is.
 */
export class RunStop {
    /** A held direction is being refused until it, or Sprint, is let go. */
    private stopped = false;

    /** The run is stopped: a held direction takes no step. */
    get holding(): boolean {
        return this.stopped;
    }

    /** Every frame: the direction or Sprint let go ends the stop, so the next press steps. */
    release(directionHeld: boolean, runHeld: boolean): void {
        if (!directionHeld || !runHeld) this.stopped = false;
    }

    /**
     * A step the player committed, from `from` to `to`, with Sprint and a
     * direction held (`ran`). Returns true when it arrives beside a stop tile
     * it was not beside before, and holds the run from then on.
     */
    stepped(from: GridPosition, to: GridPosition, ran: boolean, isStopTile: (tile: GridPosition) => boolean): boolean {
        if (!ran) return false;
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                const tile = { x: to.x + dx, y: to.y + dy };
                if (Math.max(Math.abs(tile.x - from.x), Math.abs(tile.y - from.y)) <= 1) continue;
                if (isStopTile(tile)) {
                    this.stopped = true;
                    return true;
                }
            }
        }
        return false;
    }

    /** Forget the stop. */
    reset(): void {
        this.stopped = false;
    }
}
