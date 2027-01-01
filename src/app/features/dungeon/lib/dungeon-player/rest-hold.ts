import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * Wait, and the held rest (owner 2026-12-02): hold Sprint and press the
 * attack button (Shift+Space on a keyboard, Ⓑ+Ⓐ on a pad, as in the
 * original Mystery Dungeon games) and the leader passes one turn without
 * acting. Keep both held and the leader waits turn after turn, until one of
 * the reasons below ends the rest. The player can put it on a key or
 * a button of their own (`rest-routes.ts`); "the chord" below is whichever.
 *
 * The leader's side of it is `DungeonPlayer` (the chord, the commit); this
 * file is the bookkeeping, kept apart so its stop rules can be pinned without
 * a walker.
 */

/** Why a held rest ended. Only `released` is said nowhere: the player did it. */
export type RestStopReason = 'released' | 'full' | 'foe' | 'hurt' | 'status';

/** The log line for each stop the player did not ask for (`dungeon.log.rest.*`). */
export const REST_STOP_LINES: Readonly<Record<Exclude<RestStopReason, 'released'>, string>> = {
    full: 'dungeon.log.rest.full',
    foe: 'dungeon.log.rest.foe',
    hurt: 'dungeon.log.rest.hurt',
    status: 'dungeon.log.rest.status',
};

/** What a held rest watches, read at each wait it commits and before the next. */
export interface RestWatch {
    readonly hp: number;
    readonly maxHp: number;
    /**
     * Hits the leader has taken so far (each damage flash). An HP drop alone
     * would miss a hit that the same turn's regen healed back.
     */
    readonly hits: number;
    /** The leader's status types. */
    readonly statuses: readonly string[];
    /** Ids of the foes the leader can see (the Z-targeting rule). */
    readonly visibleFoes: readonly string[];
}

/**
 * Should the rest stop, given what held at the last wait and what holds now?
 * Hurt first, then a new status, then a new foe in view, and only then full
 * HP, so a hit that was healed straight back is still reported as a hit.
 * PP plays no part: a rest is for HP.
 */
export function restStopReason(before: RestWatch, now: RestWatch): Exclude<RestStopReason, 'released'> | null {
    if (now.hp < before.hp || now.hits > before.hits) return 'hurt';
    if (now.statuses.some(status => !before.statuses.includes(status))) return 'status';
    if (now.visibleFoes.some(id => !before.visibleFoes.includes(id))) return 'foe';
    if (now.hp >= now.maxHp) return 'full';
    return null;
}

/** What one frame of a rest asks the walker to do. */
export type RestFrame = 'wait' | RestStopReason | null;

/**
 * One press of the chord, and the hold that may follow it.
 *
 * The first wait is committed on the first frame the leader may act, however
 * long the prompt took to open (a co-op round still resolving), as long as
 * the chord is still held. Later waits come only once the chord has been held
 * for `BALANCE.restHoldRepeatDelayMs` since the press, so a tap is exactly one
 * wait even on a floor whose next prompt opens a frame later. After that each
 * wait is committed on the first frame its prompt is open: the cadence is the
 * engine's (and in co-op the round's), never a timer of this class.
 */
export class RestHold {
    /** When the chord was pressed (scene time), or null when no rest is on. */
    private pressedAt: number | null = null;
    private waits = 0;
    private last: RestWatch | null = null;

    /** A press is being honored, or a hold is running. */
    get active(): boolean {
        return this.pressedAt !== null;
    }

    /** The chord's press edge: a new rest, whatever the last one was doing. */
    press(now: number): void {
        this.pressedAt = now;
        this.waits = 0;
        this.last = null;
    }

    /** Drop the rest without a reason (the walker is torn down, a warp). */
    cancel(): void {
        this.pressedAt = null;
        this.last = null;
    }

    /**
     * Once a frame. `chordHeld` is the rest's controls held right now, `canAct` that
     * a wait committed now would be the leader's action for an open prompt.
     * `watch` is unset when nothing wired one: every press is then one wait
     * and a hold adds none, since nothing could ever say when to stop.
     *
     * Returns `'wait'` when the walker must commit a wait this frame, a stop
     * reason when the rest has just ended, or null when nothing happens.
     */
    frame(now: number, chordHeld: boolean, canAct: boolean, watch?: () => RestWatch): RestFrame {
        if (this.pressedAt === null) return null;
        if (!chordHeld) {
            this.cancel();
            return 'released';
        }
        if (!canAct) return null;
        if (this.waits > 0) {
            if (!watch) {
                this.cancel();
                return null;
            }
            if (now - this.pressedAt < BALANCE.restHoldRepeatDelayMs) return null;
            const current = watch();
            const reason = this.last ? restStopReason(this.last, current) : null;
            if (reason) {
                this.cancel();
                return reason;
            }
            this.last = current;
        } else {
            this.last = watch?.() ?? null;
        }
        this.waits++;
        return 'wait';
    }
}
