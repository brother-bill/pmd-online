/**
 * Which items a rescue may carry as its thank-you: an SOS's offer, the item
 * a rescuer is paid, a rescue thank-you's gift.
 *
 * The rule is the trade table's (`isTradeable`, doc 100 §4.8): what may not
 * be handed to a partied player may not be sent to a rescuer either. That
 * leaves out the Egg (doc 91 §8), the exclusive items and the Treasure Box
 * they come in (doc 88 §9 Q5), tools, the Key and the deposit boxes.
 *
 * pmd-contracts' generated `RESCUE_GIFT_ITEM_IDS` still has to hold the item
 * as well: api-time refuses a gift that is not on it. It is generated from
 * the same trade table, but a pin can lag, so neither decides alone. Every
 * rescue gift check in the app goes through here, and `rescue-gift.spec.ts` fails a caller
 * that reads the contract's list directly.
 */
import { isRescueGiftItemId } from '@singularity/pmd-contracts';
import { isTradeable } from './item-trade';

/** Whether a rescue may carry `itemId`: tradeable, and an item api-time takes. */
export function isRescueGiftItem(itemId: string): boolean {
    return isTradeable(itemId) && isRescueGiftItemId(itemId);
}
