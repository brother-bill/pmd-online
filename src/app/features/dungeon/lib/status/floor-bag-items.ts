import { boostOf, type FloorBoosts } from '../../../../shared/lib/items/exclusive-floor-boosts';
import { exclusiveItemsHelping } from '../exclusive/exclusive-bag-hook';
import type { ExclusiveTeamView } from '../turn-system/dungeon-turn.store';
import type { StatusBagItem } from './describe-status';

/**
 * The bag's exclusive items that help one body on this floor, for its Status
 * panel. It reads what the bag hook last worked from
 * (`DungeonTurnStore.exclusiveTeam`), so the list and the body's numbers
 * change together, and a dojo bout, where the hook is off, lists nothing.
 *
 * An item that makes Hidden Stairs or Kecleon Shops likelier is counted once,
 * as the run starts (`DungeonRunService.floorBoosts`), so one picked up since
 * then is left out: it does nothing until the next run.
 */
export function floorBagItems(view: ExclusiveTeamView, boosts: FloorBoosts, bodyId: string): StatusBagItem[] {
    const member = view.members.find(({ id }) => id === bodyId);
    if (!member) return [];
    return exclusiveItemsHelping(view.set, member)
        .filter(item => {
            const boost = boostOf(item);
            return !boost || boosts[boost] === true;
        })
        .map(itemId => (view.lent?.includes(itemId) ? { itemId, lent: true } : { itemId }));
}
