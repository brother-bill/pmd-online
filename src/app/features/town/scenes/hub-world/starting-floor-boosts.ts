import type { PmdRunState } from '../../../../core/services/database/database.service';
import type { SaveService } from '../../../../core/services/save/save.service';
import {
    floorBoostsOf,
    type FloorBoostOffer,
    type FloorBoosts,
} from '../../../../shared/lib/items/exclusive-floor-boosts';

export interface StartingFloorBoostDeps {
    save: Pick<SaveService, 'getParty' | 'getBag'>;
    /** Does the run field the leaders alone (`mayFieldLocalAllies` says no)? */
    leadersOnly: boolean;
    /** The other members' words (`collectMissionOffers`); none when nobody was asked. */
    offers?: readonly FloorBoostOffer[];
    /** The run being resumed: its own bag, and the team still standing in it. */
    parked?: Pick<PmdRunState, 'inventory' | 'party' | 'pitParty'>;
}

/**
 * What the bags that set out raise on a run's floors (doc 88 §8, EX-6d), from
 * its starter's side: the starter's own bag and team, with each member's
 * leader and floor items when a party was asked for them.
 *
 * A resume reads the PARKED bag, since the town's is not the run's, and
 * leaves out an ally that had fainted before the park. So a run whose bag and
 * team are as they were comes back on the floor it was parked on. A sticky
 * pile does not count, as for every exclusive item. A Pit run's team is the
 * one it was parked with, not the town's (`pausedPitTeam`).
 */
export async function startingFloorBoosts(deps: StartingFloorBoostDeps): Promise<FloorBoosts> {
    const { save, parked, offers = [] } = deps;
    const [party, own] = await Promise.all([save.getParty(), parked ? parkedItems(parked) : bagItems(save)]);
    const standing = parked?.party?.map(member => member.rosterId);
    const team: readonly { species: string }[] = parked?.pitParty?.length
        ? parked.pitParty.slice(0, deps.leadersOnly ? 1 : undefined)
        : deps.leadersOnly
          ? party.slice(0, 1)
          : party.filter(member => member.partySlot === 0 || !standing || standing.includes(member.id));
    return floorBoostsOf(
        [...own, ...offers.flatMap(offer => offer.items)],
        [...team.map(member => member.species), ...offers.map(offer => offer.leader)],
    );
}

async function bagItems(save: StartingFloorBoostDeps['save']): Promise<string[]> {
    return (await save.getBag()).filter(row => row.qty > row.stickyQty).map(row => row.itemId);
}

function parkedItems(parked: Pick<PmdRunState, 'inventory'>): string[] {
    return parked.inventory.filter(slot => slot.count > 0 && !slot.sticky).map(slot => slot.itemKey);
}
