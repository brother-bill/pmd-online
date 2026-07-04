/**
 * Party-slot assignment rules (docs 03 §4 / 09 §1), pure for unit tests.
 * Slots: 0 = leader, 1-2 = active party, -1 = Kangaskhan storage.
 */

export const MAX_PARTY_SLOT = 2;

/** Where a newly recruited Pokémon lands given the occupied slots. */
export function nextPartySlot(occupiedSlots: number[]): number {
    if (!occupiedSlots.includes(0)) return 0; // first recruit becomes leader
    for (let slot = 1; slot <= MAX_PARTY_SLOT; slot++) {
        if (!occupiedSlots.includes(slot)) return slot;
    }
    return -1; // party full → storage
}
