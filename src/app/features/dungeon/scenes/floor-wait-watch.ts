import { BALANCE } from '../../../shared/config/balance.config';
import type { LogLine } from '../../../shared/lib/log-line/log-line';
import type { FloorWait, FloorWaitWay } from '../services/floor-wait/floor-wait.service';

/** A teammate standing or lying on the floor this player left. */
export interface FloorWaitMate {
    readonly name: string | LogLine;
    /** The party still waits for them: not on the stairs, down a hole or fainted. */
    readonly awaited: boolean;
}

/** What the watch reads of the scene. It writes nothing but the screen. */
export interface FloorWaitHost {
    /** Everybody else on this floor; none without a party. */
    mates(): readonly FloorWaitMate[];
    /** Who holds the party with an open choice, once the vote is over (the Pit). */
    choosing(): readonly LogLine[];
    /** The stairs vote's own clock, undefined while none runs. */
    secondsLeft(): number | undefined;
    show(wait: FloorWait | null): void;
}

/**
 * When the waiting screen is up for a player who fell through a Pitfall, or
 * took the stairs, before their team (owner 2026-12-31). It only looks: the
 * vote, the rounds and the next floor are the scene's and the floor sync's.
 *
 * - It comes up only if somebody is still awaited, so never solo and never
 *   for the last one down.
 * - It goes with the last teammate on the floor (left, disconnected) and
 *   comes back with one who returns.
 * - Once the party is leaving, it stays as it is until the floor is torn
 *   down, so the old floor does not show again for the length of the fade.
 */
export class FloorWaitWatch {
    private way: FloorWaitWay | null = null;
    private up = false;
    private poll: ReturnType<typeof setInterval> | undefined;

    constructor(private readonly host: FloorWaitHost) {}

    /** This player left the board. A wait already on keeps how it began. */
    start(way: FloorWaitWay): void {
        if (this.way !== null) return;
        this.way = way;
        this.poll = setInterval(() => this.review(), BALANCE.partyLeave.decisionSettleMs);
        this.review();
    }

    /** The party is on its way: nothing more to count. */
    leaving(): void {
        clearInterval(this.poll);
        this.poll = undefined;
    }

    /** The floor is gone, or this player is back on it. */
    stop(): void {
        if (this.way === null) return;
        this.leaving();
        this.way = null;
        this.put(null);
    }

    private review(): void {
        if (this.way === null) return;
        const mates = this.host.mates();
        if (mates.length === 0) return this.put(null);
        const names = mates.filter(mate => mate.awaited).map(mate => mate.name);
        const choosing = this.host.choosing();
        // Everybody is down: the party leaves in a moment, and says so itself.
        if (names.length === 0 && choosing.length === 0) return;
        const left = this.host.secondsLeft();
        this.put({ way: this.way, names, choosing, seconds: left !== undefined && left > 0 ? Math.ceil(left) : null });
    }

    private put(wait: FloorWait | null): void {
        if (wait === null && !this.up) return;
        this.up = wait !== null;
        this.host.show(wait);
    }
}
