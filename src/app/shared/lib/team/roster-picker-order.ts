import type { PmdRosterEntry } from '../../../core/services/database/database.service';

/**
 * The roster in the order a "who gets it?" picker lists it: the party
 * first, by slot (leader, then partner), then everyone else by species name
 * and, within a species, highest level first. Alphabetical so the menu's
 * typeahead finds a name in a register of hundreds.
 *
 * The town's item use (`townUseOrder`) and Spinda's Café juice bar both list
 * the roster this way, so a player meets one order wherever they feed.
 */
export function rosterPickerOrder(roster: readonly PmdRosterEntry[]): PmdRosterEntry[] {
    const party = roster.filter(entry => entry.partySlot >= 0).sort((a, b) => a.partySlot - b.partySlot);
    const rest = roster
        .filter(entry => entry.partySlot < 0)
        .sort((a, b) => a.species.localeCompare(b.species) || b.level - a.level);
    return [...party, ...rest];
}
