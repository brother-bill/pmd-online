import type { RescueJob } from '@singularity/pmd-contracts';
import type { PmdRunState } from '../database/database.service';

/**
 * Does a parked run stand in the way of a job in `dungeonId`?
 *
 * Only a run parked in that very dungeon does, one waiting for a rescue
 * included: its floors were laid, and some of them walked, before the job was
 * taken, and entering the dungeon resumes that run rather than starting one
 * the job is staged in from its first floor. A run parked anywhere else reads
 * none of it: a run stages the jobs of its own dungeon alone
 * (`DungeonScene.loadActiveMissions`), and the Pit, a raid and a story run
 * park under ids no job names, and stage none.
 *
 * Until 2026-12-27 ANY parked run refused every job, so one saved Pit run
 * shut the whole board.
 */
export function parkedRunBlocksJob(parked: readonly Pick<PmdRunState, 'dungeonId'>[], dungeonId: string): boolean {
    return parked.some(run => run.dungeonId === dungeonId);
}

/**
 * The player's own team still down and waiting for a rescue, or undefined.
 * While one is, nobody else's rescue is taken on (owner 2026-12-27): the
 * dungeon gate refuses every expedition until it is home, so a claim would
 * only lock that SOS away from rescuers who can set out. Asked before the
 * claim, by the board and by code. Daily jobs and story quests are not
 * refused for it.
 */
export function teamAwaitingRescue<T extends Pick<PmdRunState, 'status'>>(parked: readonly T[]): T | undefined {
    return parked.find(run => run.status === 'awaiting-rescue');
}

/** What the player's SOS calls have come to (`sosStanding`). */
export interface SosStanding<Run, Job> {
    /** The team still down, or undefined. */
    readonly waiting: Run | undefined;
    /** The runs whose SOS another player has answered, until they are resumed. */
    readonly rescued: readonly { readonly run: Run; readonly job: Job }[];
}

/**
 * Is a team of the player's still waiting for a rescue? The one answer the
 * dungeon gate, Marowak's dojo, a follow into a teammate's run and a shared
 * expedition code go by.
 *
 * A run's row alone cannot say: it reads `awaiting-rescue` until the player
 * resumes it, rescued or not (player report 2026-12-29). The board's word on
 * its SOS decides, and it is asked only when an SOS is on the board. No
 * answer from it (offline, signed out) leaves the team waiting, and so does
 * an SOS that went out as a code alone: its all-clear makes the row `active`.
 */
export async function sosStanding<
    Run extends Pick<PmdRunState, 'status' | 'rescueJobId'>,
    Job extends Pick<RescueJob, 'id' | 'status'>,
>(parked: readonly Run[], listMine: () => Promise<readonly Job[]>): Promise<SosStanding<Run, Job>> {
    const down = parked.filter(run => run.status === 'awaiting-rescue');
    const answered = down.some(run => run.rescueJobId != null)
        ? (await listMine()).filter(job => job.status === 'rescued')
        : [];
    const rescued = down.flatMap(run => {
        const job = answered.find(candidate => candidate.id === run.rescueJobId);
        return job ? [{ run, job }] : [];
    });
    return { waiting: down.find(run => !rescued.some(answer => answer.run === run)), rescued };
}

/** Said when a rescue is refused for `teamAwaitingRescue`, on the board and by code alike. */
export const TEAM_AWAITING_RESCUE_KEY = 'story.rescue_code.mission.refusal.sos';
