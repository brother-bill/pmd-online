/**
 * The wire shape of a player's exclusive set (doc 88 §3, doc 91 §6): what
 * crosses the party channel, through `parseExclusiveBagSet`. Kept apart from
 * `egg-item-binding.ts`, which reads the 910-row source table, so the party
 * channel's validator does not carry that table into its chunk.
 */

/**
 * One name in a player's exclusive set. `rosterId` is present exactly when
 * `item` is an egg item, and names the Pokémon it is bound to; one egg item
 * bound to two of the player's Pokémon is two entries.
 */
export interface ExclusiveBagEntry {
    readonly item: string;
    readonly rosterId?: string;
}

/**
 * The most entries one player's set can carry on the wire. Far above any
 * real set (the largest bag is 40 slots, plus one entry per bound member of
 * a team); a bound, not a tuning number.
 */
export const MAX_EXCLUSIVE_BAG_ENTRIES = 128;
