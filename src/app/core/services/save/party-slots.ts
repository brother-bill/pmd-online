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

/** The fields of a roster entry the slot rules read. */
interface PartySlotEntry {
    readonly id: string;
    readonly partySlot: number;
}

/**
 * The slot changes that put a roster back in order: one Pokémon a slot, and a
 * leader whenever there is anybody to lead. Two in one slot: one of `keep`
 * stays, else the hero, else the first, and the other goes to storage. Nobody
 * leading: the hero, else the party's first member, else the roster's first,
 * the order `SaveService.dropAwayElsewhere` fills a vacated leader slot in.
 */
export function partySlotRepairs(
    roster: readonly PartySlotEntry[],
    heroId: string | null,
    keep: readonly string[],
): { id: string; partySlot: number }[] {
    const rank = (entry: PartySlotEntry) => (keep.includes(entry.id) ? 0 : entry.id === heroId ? 1 : 2);
    const slots = new Map(roster.map(entry => [entry.id, entry.partySlot]));
    for (let slot = 0; slot <= MAX_PARTY_SLOT; slot++) {
        const [, ...extra] = roster.filter(entry => entry.partySlot === slot).sort((a, b) => rank(a) - rank(b));
        for (const entry of extra) slots.set(entry.id, -1);
    }
    if (roster.length > 0 && ![...slots.values()].includes(0)) {
        const party = roster.filter(entry => slots.get(entry.id)! > 0).sort((a, b) => a.partySlot - b.partySlot);
        const leader = roster.find(entry => entry.id === heroId) ?? party[0] ?? roster[0]!;
        slots.set(leader.id, 0);
    }
    return roster
        .filter(entry => slots.get(entry.id) !== entry.partySlot)
        .map(entry => ({ id: entry.id, partySlot: slots.get(entry.id)! }));
}
