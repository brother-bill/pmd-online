/**
 * Which items a rescue may carry as its thank-you: an SOS's offer, the item
 * a rescuer is paid, a rescue thank-you's gift.
 *
 * pmd-contracts' generated `RESCUE_GIFT_ITEM_IDS` lists every registry item
 * but Poké and the Egg (pmd-shared #109): an Egg handed over by a rescue
 * would be an `egg` item with no record behind it, one of a kind and
 * nobody's (doc 91 §8). Every rescue gift check in the app goes through
 * here, which leaves the Egg out as well, and the exclusive items, which the
 * list still holds: they never pass between players (doc 88 §9 Q5), and a
 * rescue's gift would be exactly that. The Treasure Box is refused for the
 * same reason, since an exclusive item is all it holds; the list may pick it
 * up the next time it is generated.
 * `rescue-gift.spec.ts` fails a caller that reads the contract's list
 * directly.
 */
import { isRescueGiftItemId } from '@singularity/pmd-contracts';
import { isEggItem, isExclusiveItem } from '../../config/item-registry';
import { isTreasureBox } from '../../config/treasure-box.config';

/** Whether `itemId` stays with the player who found it: the Egg, an exclusive item, or the box one comes in. */
export function staysWithItsFinder(itemId: string): boolean {
    return isEggItem(itemId) || isExclusiveItem(itemId) || isTreasureBox(itemId);
}

/** Whether a rescue may carry `itemId`: the contract's list, without what `staysWithItsFinder`. */
export function isRescueGiftItem(itemId: string): boolean {
    return isRescueGiftItemId(itemId) && !staysWithItsFinder(itemId);
}
