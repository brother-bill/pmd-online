import type { BellyWarningLevel } from '../turn-system/belly-warning';

/**
 * The hunger stop on a held walk or sprint (#5509, owner 2026-12-04, option
 * A; a player starved to death while sprinting). A held direction walks
 * tile after tile and never stopped for anything, so a belly could run from
 * a warning to empty, and then the HP out, under one held key.
 *
 * The rule, the same for the keyboard and the pad:
 * - When the belly crosses a warning line (`bellyWarningLevel` rises: below
 *   `BALANCE.bellyWarningBelow.first`, below `.second`, empty) while a
 *   direction is held, the walk stops. The leader stands until that
 *   direction is let go (every key and the stick back to neutral) and
 *   pressed again.
 * - Starving, every step needs its own press: a step taken at an empty
 *   belly stops the walk after it, however long the key is held.
 *
 * The click walk keeps its own rule (`dungeon-click-walk.ts` stops on the
 * same rise, and on the damage each starving step does). Kept apart from the
 * walker so the rule can be pinned without one, as `rest-hold.ts` is.
 */
export class HungerStop {
    /** The level the last idle frame saw, or null before the first. */
    private seen: BellyWarningLevel | null = null;
    /** A held direction is being refused until it is let go. */
    private stopped = false;

    /** The walk is stopped: a held direction takes no step. */
    get holding(): boolean {
        return this.stopped;
    }

    /** Every frame: a direction let go ends the stop, so the next press steps. */
    release(directionHeld: boolean): void {
        if (!directionHeld) this.stopped = false;
    }

    /**
     * Each idle frame, with the belly's level now. The first call only
     * records it (a walker built on a floor entered hungry has already been
     * warned). A rise while a direction is held stops the walk and returns
     * the level for the scene to say why; a rise while standing is just
     * recorded. A fall (the leader ate) is recorded too, so the next drain
     * past the same line stops the walk again.
     */
    observe(level: BellyWarningLevel, directionHeld: boolean): BellyWarningLevel | null {
        const seen = this.seen;
        this.seen = level;
        if (seen === null || level <= seen || !directionHeld) return null;
        this.stopped = true;
        return level;
    }

    /** A step the player's direction started, at `level`: starving, the next one needs a fresh press. */
    stepped(level: BellyWarningLevel): void {
        if (level >= 3) this.stopped = true;
    }

    /** Forget everything (a new floor's walker state). */
    reset(): void {
        this.seen = null;
        this.stopped = false;
    }
}
