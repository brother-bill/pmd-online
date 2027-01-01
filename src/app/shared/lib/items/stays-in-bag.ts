import { getItemDef, isEggItem } from '../../config/item-registry';

/**
 * What never leaves the run bag by the player's own hand: the Egg (doc 91
 * §8), a treasure hunt client's box while its job is open (doc 05 §1), and a
 * fusion tool, which works in town only and is never held (doc 113 §14).
 * The one rule every way out asks: Place, Throw, Give, the full-bag swap,
 * Kecleon's counter, Swalot's trade and an SOS's thank-you.
 *
 * A client's box is a Deluxe Box like the player's own, and the bag cannot
 * tell them apart, so the rule counts: a box may go while enough of its kind
 * stay behind for every client. With one of the player's own beside the
 * client's, one may go, and the one left is the client's.
 *
 * The orbs, the Origin items, the masks and the Zygardite are not here: a
 * player may throw one, put it down or leave it, like any other held item
 * (owner 2027-01-01).
 */

interface BagSlot {
    readonly itemKey: string;
    readonly count: number;
}

/**
 * Whether every `itemKey` in the bag is a client's. `clientBoxes` holds one
 * item id per open job whose box is in this bag
 * (`DungeonTurnStore.clientBoxes`).
 */
export function isHeldForClient(
    itemKey: string,
    inventory: readonly BagSlot[],
    clientBoxes: readonly string[] = [],
): boolean {
    const clients = clientBoxes.filter(box => box === itemKey).length;
    if (clients === 0) return false;
    return inventory.reduce((held, slot) => (slot.itemKey === itemKey ? held + slot.count : held), 0) <= clients;
}

/** Whether `itemKey` stays in the bag: the Egg, a fusion tool, or a client's box. */
export function staysInBag(
    itemKey: string,
    inventory: readonly BagSlot[],
    clientBoxes?: readonly string[],
): boolean {
    return isEggItem(itemKey) || getItemDef(itemKey)?.formeFusion !== undefined || isHeldForClient(itemKey, inventory, clientBoxes);
}
