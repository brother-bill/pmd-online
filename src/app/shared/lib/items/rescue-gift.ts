/**
 * Which items a rescue may carry as its thank-you: an SOS's offer, the item
 * a rescuer is paid, a rescue thank-you's gift.
 *
 * pmd-contracts' generated `RESCUE_GIFT_ITEM_IDS` lists every registry item
 * but Poké, so it lists the Egg (doc 91 §8, "As built"), and an Egg handed
 * over by a rescue would be an `egg` item with no record behind it: one of a
 * kind, and nobody's. The Egg comes only from a board notice's "???" (§3),
 * so every rescue gift check in the app goes through here and leaves it out.
 * It leaves the exclusive items out too (doc 88 §9 Q5): they never pass
 * between players, and a rescue's gift would be exactly that.
 * `rescue-gift.spec.ts` fails a caller that reads the contract's list
 * directly.
 */
import { isRescueGiftItemId } from '@singularity/pmd-contracts';
import { isEggItem, isExclusiveItem } from '../../config/item-registry';

/** Whether a rescue may carry `itemId`: the contract's list, without the Egg or an exclusive item. */
export function isRescueGiftItem(itemId: string): boolean {
    return isRescueGiftItemId(itemId) && !isEggItem(itemId) && !isExclusiveItem(itemId);
}
