import type { Mission } from '@singularity/pmd-contracts';
import type { SaveService } from '../../../../core/services/save/save.service';
import { rescueJobIdFrom, type RescueJob, type RescueService } from '../../../dungeon/services/rescue.service';

/** The board rescues carried into a dungeon, by job id. A code rescue has no job, so it is never one. */
export function carriedRescues(
    missions: Awaited<ReturnType<SaveService['getMissions']>>,
    dungeonId: string,
): Map<number, Mission> {
    const carried = new Map<number, Mission>();
    for (const row of missions) {
        const mission = row.missionJson as unknown as Mission;
        if (row.status !== 'accepted' || mission.dungeonId !== dungeonId) continue;
        const id = rescueJobIdFrom(row.id);
        if (id !== null) carried.set(id, mission);
    }
    return carried;
}

/**
 * The rescues this account claimed and carries, in `mine`'s order: a live
 * claim, in the mission's dungeon. `mine` lists the calls the account POSTED
 * too, and one of those reads `claimed` while somebody else is on the way to
 * it, so `claimed` alone is not "a rescue of mine". An older server may leave
 * `postedByMe` out; the carried mission is the proof then. The server settles
 * lapsed claims before it answers `mine`, so `claimed` there IS live; the
 * device's clock is not asked.
 */
export function carriedClaims(mine: readonly RescueJob[], carried: ReadonlyMap<number, Mission>): RescueJob[] {
    return mine.filter(job => (
        job.status === 'claimed' && job.postedByMe !== true && carried.get(job.id)?.dungeonId === job.dungeonId
    ));
}

/** The carried claims to signal set-out for: those not started yet. */
export function unstartedClaims(mine: readonly RescueJob[], carried: ReadonlyMap<number, Mission>): number[] {
    return carriedClaims(mine, carried).filter(job => !job.startedAt).map(job => job.id);
}

/**
 * Setting out into a dungeon with board rescues for it in the bag: the server
 * moves each claim's deadline from the start-by time to the claim's cap, and
 * the poster's board reads "on the way".
 *
 * Every entry from the square calls it and none waits on it: it reads the
 * board itself (`mine`), and asks nothing at all when no board rescue is
 * carried here. `RescueService` answers a refusal or a dead link quietly.
 */
export async function startCarriedRescues(
    { save, rescue }: { save: Pick<SaveService, 'getMissions'>; rescue: Pick<RescueService, 'listMine' | 'start'> },
    dungeonId: string,
): Promise<void> {
    const carried = carriedRescues(await save.getMissions(), dungeonId);
    if (carried.size === 0) return;
    await Promise.all(unstartedClaims(await rescue.listMine(), carried).map(id => rescue.start(id)));
}
