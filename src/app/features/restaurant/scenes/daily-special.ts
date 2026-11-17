import { hashString } from '@singularity/pmd-contracts';
import { RECIPES } from '../../../shared/config/cafe/recipes.config';
import type { DishDef } from '../../../shared/config/cafe/recipes.config';

/**
 * Today's special (doc 45 §1.5): one dish a day, picked from the game day key
 * (`ServerClock.gameDay()`) with `hashString` from `pmd-contracts` — so it is
 * the same dish for everybody, offline, with no request of its own. It pays ×1.5 when it is on a
 * service's menu (`KitchenSetup.special`) and it is what the facade's A-frame
 * chalks up.
 *
 * Drawn from the whole catalogue, tier 3 included, on purpose: the board is
 * the town telling you what the café is proud of, and a dish you have not
 * unlocked yet is a reason to come back rather than a broken promise — the
 * lobby only ever pays the bonus on a menu that has it.
 *
 * The salt keeps it independent of every other `hashString(dayKey)` the town
 * rolls (the coin flip, the visitor), so the special does not move in
 * lockstep with them.
 */
export function dailySpecial(dayKey: string, dishes: readonly DishDef[] = RECIPES): DishDef {
    return dishes[hashString(`restaurant-special:${dayKey}`) % dishes.length];
}
