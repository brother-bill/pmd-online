import { Injectable, signal } from '@angular/core';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';

/** How this player left the floor their team is still on. */
export type FloorWaitWay = 'pitfall' | 'stairs';

/** What the waiting screen says (`FloorWaitScreenComponent`). */
export interface FloorWait {
    readonly way: FloorWaitWay;
    /** The teammates the party still waits for on the floor above. */
    readonly names: readonly (string | LogLine)[];
    /** The Pit's wait for an open move decision or restock, once it holds the party. */
    readonly choosing: readonly LogLine[];
    /** Whole seconds until the party leaves whoever is ready; null while no countdown runs. */
    readonly seconds: number | null;
}

/**
 * What gives way while the screen is up: nothing; the party cards, the map
 * and the requests; or those with HP, the floor pill and the resting log.
 */
export type FloorWaitFold = 0 | 1 | 2;

const same = (a: FloorWait | null, b: FloorWait | null): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * The waiting screen's state: set by the dungeon scene (`FloorWaitWatch`)
 * while this player is off the board and teammates are not, drawn by the
 * HUD. Null puts the screen away.
 */
@Injectable({ providedIn: 'root' })
export class FloorWaitService {
    private readonly _wait = signal<FloorWait | null>(null, { equal: same });
    readonly wait = this._wait.asReadonly();

    /** How much of the HUD gives way to the screen while it is up. */
    readonly fold = signal<FloorWaitFold>(0);

    show(wait: FloorWait | null): void {
        this._wait.set(wait);
    }
}
