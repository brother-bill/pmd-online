import { isEggItem, isFormeItem } from '../../config/item-registry';

/**
 * What never leaves the run bag by the player's own hand: the Egg (doc 91
 * §8), and a treasure hunt client's box while its job is open (doc 05 §1).
 * The one rule every way out asks: Place, Throw, Give, the full-bag swap,
 * Kecleon's counter, Swalot's trade and an SOS's thank-you.
 *
 * A client's box is a Deluxe Box like the player's own, and the bag cannot
 * tell them apart, so the rule counts: a box may go while enough of its kind
 * stay behind for every client. With one of the player's own beside the
 * client's, one may go, and the one left is the client's.
 *
 * An item that gives a Pokémon another form never touches a floor either
 * (`staysOffFloor`): it cannot be lost by accident (doc 109 §3, doc 113 §3).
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

/** Whether `itemKey` stays in the bag: the Egg, or a client's box. */
export function staysInBag(
    itemKey: string,
    inventory: readonly BagSlot[],
    clientBoxes?: readonly string[],
): boolean {
    return isEggItem(itemKey) || isHeldForClient(itemKey, inventory, clientBoxes);
}

/**
 * Whether the player's hand never lets go of `itemKey` on a floor: what
 * `staysInBag` keeps, and an item that gives a form (`isFormeItem`), which no
 * foe takes and a fallen team keeps. Place, Throw and the full-bag swap ask
 * this one. Give does not: an orb works from a Pokémon's hands.
 */
export function staysOffFloor(
    itemKey: string,
    inventory: readonly BagSlot[],
    clientBoxes?: readonly string[],
): boolean {
    return isFormeItem(itemKey) || staysInBag(itemKey, inventory, clientBoxes);
}
