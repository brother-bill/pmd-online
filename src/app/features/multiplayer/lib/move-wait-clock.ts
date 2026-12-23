import { BALANCE } from '../../../shared/config/balance.config';
import { NOTE_AWAY, NOTE_WAITING, type MoveWaitNote } from './protocol';

/**
 * How long the party has waited for THIS player's move decision with nothing
 * pressed (doc 97 §5.1, owner 2026-12-22). It runs on the choosing player's
 * client alone, which is the only one that sees their input, and only while
 * the party waits.
 *
 * `tick` says what the party should read next, at most once every
 * `noteEveryMs`: how long is left while nothing is pressed, or only that the
 * party waits when the player is there. The one extra note is the plain one
 * the moment a player comes back, so that a time left which has stopped
 * running is never the last thing anybody read.
 */
export class MoveWaitClock {
    private since: number | null = null;
    private lastNoteAt = 0;
    /** A time left is the last thing said, and it is still running. */
    private counting = false;

    /** `idleMs`: how long ago this player last pressed, moved or touched anything. */
    constructor(private readonly idleMs: () => number) {}

    /** The party waits for us from now on. Does nothing while it already does. */
    start(now: number): void {
        if (this.since !== null) return;
        this.since = now;
        this.lastNoteAt = now;
        this.counting = false;
    }

    stop(): void {
        this.since = null;
    }

    /** What to say now, or null for nothing. `NOTE_AWAY` is the last word: close the choice. */
    tick(now: number): MoveWaitNote | null {
        if (this.since === null) return null;
        const { idleCloseMs, noteEveryMs } = BALANCE.partyLeave;
        const idle = Math.min(now - this.since, this.idleMs());
        if (idle >= idleCloseMs) {
            this.stop();
            return NOTE_AWAY;
        }
        const back = this.counting && idle < now - this.lastNoteAt;
        if (!back && now - this.lastNoteAt < noteEveryMs) return null;
        // On the beat, so a late timer does not turn 90, 60, 30 into 90, 59, 28.
        const late = now - this.lastNoteAt - noteEveryMs;
        this.lastNoteAt = back || late > 1_000 ? now : this.lastNoteAt + noteEveryMs;
        this.counting = !back && idle >= noteEveryMs - 1_000;
        return this.counting ? Math.max(1, Math.round((idleCloseMs - idle) / 1_000)) : NOTE_WAITING;
    }
}
