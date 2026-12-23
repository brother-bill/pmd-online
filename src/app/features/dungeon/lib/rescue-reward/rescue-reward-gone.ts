import type { Mission, RescueJob } from '@singularity/pmd-contracts';
import type { RunMission } from '../../../../shared/lib/mission-ledger/run-missions';
import { rescueJobIdFrom } from '../../services/rescue.service';

/**
 * A shared SOS pays its reward item to every rescuer who set out before the
 * first rescue landed (#6019, doc 100 §4.4). For anyone later, api-time marks
 * the job `rewardClaimed` once a paid completion took the item, and they
 * earn the rescue points alone. The rescuer learns it twice, by one rule:
 * at the dungeon's entrance (#6297, `HubWorldScene.claimedRescueSeed`) and
 * at each stairs of the run (`DungeonScene.recheckRescueReward`). The save
 * upload cannot carry the news mid-run, because it never runs during floor
 * play (`SyncService.armCheckpoint`), so the stairs read the claimed rows
 * of `GET /pmd/rescues/mine` instead.
 */

/**
 * True when the carried mission still promises a reward item and the job
 * as just read says another rescuer already took it. A job with no
 * `rewardClaimed` (an older server) still has its reward.
 */
export function rescueRewardGone(
    mission: Pick<Mission, 'reward'> | undefined,
    job: Pick<RescueJob, 'rewardClaimed'>,
): boolean {
    return !!mission?.reward?.item && job.rewardClaimed === true;
}

/** A carried board rescue worth asking the server about, with its job id. */
export interface RescueToRecheck<D> {
    entry: RunMission<D>;
    jobId: number;
}

/**
 * The run's rescues worth re-reading at a stairs: this device's own
 * accepted BOARD rescue in this dungeon that still promises a reward item,
 * and was not already found gone this run (`checked`, by mission id). A
 * code rescue has no server and so no job to read; a teammate's rescue
 * (`doc` null) is its owner's to check.
 */
export function rescuesToRecheck<D extends { status: string }>(
    missions: readonly RunMission<D>[],
    dungeonId: string | undefined,
    checked: ReadonlySet<string>,
): RescueToRecheck<D>[] {
    if (!dungeonId) return [];
    const picked: RescueToRecheck<D>[] = [];
    for (const entry of missions) {
        const { mission, doc } = entry;
        if (doc?.status !== 'accepted') continue;
        if (mission.type !== 'rescue' || mission.dungeonId !== dungeonId) continue;
        if (!mission.reward?.item || checked.has(mission.id)) continue;
        const jobId = rescueJobIdFrom(mission.id);
        if (jobId !== null) picked.push({ entry, jobId });
    }
    return picked;
}
