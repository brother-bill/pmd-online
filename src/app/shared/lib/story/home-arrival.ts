import type { GateSnapshot } from '../progression/gate';
import type { StoryCampaign } from './campaign';
import type { StoryCampaignsRecord } from './story-record';
import { runStoryMoment } from './story-director';

export const HOME_ARRIVAL_BEAT = 'home.arrival';

/** Preview only: starting the game must not spend a hub entry's patience. */
export function plazaSpawnOwed(
    snapshot: GateSnapshot,
    state: StoryCampaignsRecord,
    campaigns: readonly StoryCampaign[],
): boolean {
    return runStoryMoment({ kind: 'hub-enter' }, snapshot, state, campaigns)
        .due?.beat.spawn === 'plaza';
}
