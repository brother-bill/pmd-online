import type { WeeklyShift } from '../../config/weekly-shift.config';
import type { KitchenAssists, KitchenChefSeat, KitchenSetup } from './kitchen-machine';

/**
 * The Weekly Shift's setup (doc 45 §20.2): an ordinary one-day service with
 * no `run` and one chef, so the machine plays it as it plays any other. All
 * that is the player's own is the chef's body and the assists.
 */
export function weeklyShiftSetup(shift: WeeklyShift, chef: KitchenChefSeat, assists: KitchenAssists): KitchenSetup {
    return {
        seed: shift.seed,
        blueprintId: shift.blueprintId,
        menu: [...shift.menu],
        chefs: [chef],
        assists: { ...assists },
        appliances: [...shift.upgrades],
        special: shift.special,
        species: [...shift.species],
    };
}
