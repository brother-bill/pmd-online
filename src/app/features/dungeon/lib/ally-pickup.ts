import type { Mission } from '@singularity/pmd-contracts';
import { chebyshev } from '../../../shared/lib/grid/grid-util';
import type { GridPosition } from '../../../shared/types/grid';
import { GENERATOR_VERSION } from './dungeon-generator/generator-version';

/**
 * What a run keeps for its leader when an ally with the Item Gatherer IQ
 * skill steps on a floor item (owner 2026-12-26). The tile's own half of the
 * rule (a ware, a job's tagged item, what the leader put down) is
 * `TileInteractionHandler.allyWantsFloorItem`; this is the half only the
 * scene knows. Pure, and it draws nothing.
 */

/**
 * The first floor generator whose seeded runs have ally pickup.
 *
 * It moves no tile and no draw, so it is no reason to bump
 * `GENERATOR_VERSION` and every other run has it at once. A Daily Descent or
 * a Weekly Trial is one contest, though: a build that turned it on in the
 * middle of a week would hand its players more items than the attempts
 * already played had. So it waits there for the next generator, on which the
 * running day and week start again for every player (doc 87 §12), as the
 * sleepers waited for theirs (`WILD_SLEEP_GENERATOR`).
 */
export const ALLY_PICKUP_GENERATOR = 23;

/** Do allies pick up floor items on a run of this kind, on this build's generator? */
export function allyPickupPlays(seeded: boolean, generator: number = GENERATOR_VERSION): boolean {
    return !seeded || generator >= ALLY_PICKUP_GENERATOR;
}

export interface AllyPickupRun {
    /** A Daily Descent or a Weekly Trial. */
    readonly seeded: boolean;
    /** Every job of the run, anybody's in the party. */
    readonly jobs: readonly { readonly mission: Pick<Mission, 'type' | 'target'>; readonly done: boolean }[];
    /** The party this floor is shared with, or null solo. */
    readonly party: {
        readonly leaderAt: GridPosition;
        /** The floor host drops a downed player's intents, so a claim made now would never be settled. */
        readonly leaderDown: boolean;
        /** How far from the leader the floor host grants a claim (`FloorHost.reachesItem`); no limit for the host. */
        readonly reach: number;
    } | null;
}

/**
 * Is `itemKey`, lying on `at`, left for the leader?
 *
 * - on a seeded run before `ALLY_PICKUP_GENERATOR`, everything is;
 * - what an open job asks for is, any copy of it: a solo find-item takes the
 *   first copy picked up, and asks "Leave the dungeon?" on the spot;
 * - in a party, what the floor host would refuse us is. Banking it first
 *   and giving it back would be a line of apology for a step the player did
 *   not choose.
 */
export function isKeptForLeader(at: GridPosition, itemKey: string, run: AllyPickupRun, generator?: number): boolean {
    if (!allyPickupPlays(run.seeded, generator)) return true;
    if (run.party && (run.party.leaderDown || chebyshev(run.party.leaderAt, at) > run.party.reach)) return true;
    return run.jobs.some(({ mission, done }) =>
        !done && (mission.type === 'find-item' || mission.type === 'deliver-item') && mission.target === itemKey);
}
