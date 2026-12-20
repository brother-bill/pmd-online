/**
 * Party-slot assignment rules (docs 03 §4 / 09 §1), pure for unit tests.
 * Slots: 0 = leader, 1–2 = party members, -1 = Kangaskhan storage.
 *
 * A dungeon team is the leader and up to two more (owner, 2026-12-19, the
 * players' "why not a three poke team offline?"). It was leader + 1 from
 * 2026-07-11, when multiplayer stacked every player's party into one run;
 * party runs have brought only each player's leader since (doc 10 §1), so
 * the cap is a solo team's alone. A boss's HP wall counts every fielded
 * ally (`bossCrowd` in `run-entrants.ts`), so the third member meets the
 * same bigger boss a party of three players does.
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
