import { InjectionToken } from '@angular/core';
import type { PlayRunMode } from '@singularity/pmd-contracts';
import type { LogLine } from '../../../shared/lib/log-line/log-line-model';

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
    /** The bag as the run begins: what was carried in. */
    readonly bag: readonly { readonly itemKey: string; readonly count: number }[];
}

/** `DungeonEndReason`, and null for a run that stopped with no end (a Rest, a page that goes away). */
export type RunCloseReason = 'clear' | 'defeat' | 'escape' | null;

/**
 * What took the leader's last HP, as the turn engine records it
 * (`FatalDamage`) or as the run ended (`DungeonEndCause`): a registry name,
 * or the log line of a status, a weather or a word like it.
 */
export interface RunBlow {
    readonly source: string | LogLine;
    readonly move?: string | LogLine;
}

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
    /** The bag gave one of an item up to be used: eaten, thrown, or a seed that revived. Memory only, so a turn may call it. */
    itemUsed(itemKey: string): void;
    /** One that was counted as used came back: the floor host refused it. Memory only. */
    itemReturned(itemKey: string): void;
    /**
     * The blow that put the leader down some turns before the run closes, for
     * a close that does not name one: a party that fell together. Said just
     * before the close.
     */
    felledBy(blow: RunBlow | null): void;
    /** The run closed on `floor` (`DungeonTurnStore.endDungeon`), by `blow` when something dealt one. */
    closed(reason: RunCloseReason, floor: number, blow?: RunBlow | null): void;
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
        itemUsed: () => undefined,
        itemReturned: () => undefined,
        felledBy: () => undefined,
        closed: () => undefined,
        reopened: () => undefined,
        endedFromTown: () => undefined,
    }),
});
