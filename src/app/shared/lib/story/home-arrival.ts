import type { GateSnapshot } from '../progression/gate';
import type { StoryCampaign } from './campaign';
import type { StoryCampaignsRecord } from './story-record';
import { runStoryMoment } from './story-director';

export const HOME_ARRIVAL_BEAT = 'home.arrival';

/** Preview only: selecting a cold-start destination never spends a story moment. */
export function coldStartAtHome(
    snapshot: GateSnapshot,
    state: StoryCampaignsRecord,
    campaigns: readonly StoryCampaign[],
): boolean {
    if (!snapshot.beats.has(HOME_ARRIVAL_BEAT)) return false;
    const { due } = runStoryMoment({ kind: 'hub-enter' }, snapshot, state, campaigns);
    return due?.beat.spawn !== 'plaza';
}
