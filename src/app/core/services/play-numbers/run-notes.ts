import { InjectionToken } from '@angular/core';
import type { PlayRunMode } from '@singularity/pmd-contracts';

/** A run as it stands on the first floor it was built on. */
export interface RunStart {
    /** `DungeonRunService.runInstanceId()`: the same floor built twice is one run. */
    readonly runId: string;
    readonly mode: PlayRunMode;
    /** The dungeon's id, or the Pit's, the raid's, the seeded run's or the bout's. A parked run is kept under it too. */
    readonly dungeon: string;
    readonly seed: number;
    readonly floor: number;
    readonly boss: boolean;
    /** Players in the party, this one included. */
    readonly players: number;
    /** This player's own Pokémon. */
    readonly team: number;
    /** Their average level, as they fight. */
    readonly level: number;
    /** This save has not cleared the dungeon yet. Only where there is a clear to have. */
    readonly first: boolean;
    /** The run was parked, frozen or cut off, and comes back. */
    readonly resumed: boolean;
}

/** `DungeonEndReason`, and null for a run that stopped with no end (a Rest, a page that goes away). */
export type RunCloseReason = 'clear' | 'defeat' | 'escape' | null;

/**
 * What the dungeon and the town tell the player numbers about a run
 * (`PlayNumbersService`). Every call returns at once, answers nothing and
 * never throws, so no save, scene or screen can wait on one.
 *
 * Without a provider nobody listens, which is every spec that builds a scene
 * or the turn store alone.
 */
export interface RunNotes {
    /** The run's first floor here is up. */
    begin(start: RunStart): void;
    /** The team arrived on another floor. */
    floorReached(floor: number, boss: boolean, players: number): void;
    /** A request or a rescue was finished: leaving from here on is a success. Memory only, so a turn may call it. */
    requestFinished(): void;
    /** The player is walking out, whatever reason the run closes with. Said just before the close. */
    walkedOut(): void;
    /** The run closed on `floor` (`DungeonTurnStore.endDungeon`). */
    closed(reason: RunCloseReason, floor: number): void;
    /** The run that just closed goes on (`DungeonTurnStore.resumeDungeon`). */
    reopened(): void;
    /** A parked run was ended from town. */
    endedFromTown(dungeon: string, seed: number): void;
}

export const RUN_NOTES = new InjectionToken<RunNotes>('RUN_NOTES', {
    providedIn: 'root',
    factory: () => ({
        begin: () => undefined,
        floorReached: () => undefined,
        requestFinished: () => undefined,
        walkedOut: () => undefined,
        closed: () => undefined,
        reopened: () => undefined,
        endedFromTown: () => undefined,
    }),
});
