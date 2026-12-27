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
