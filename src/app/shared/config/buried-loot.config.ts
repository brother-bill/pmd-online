import { POKE_MONEY_ITEM_ID } from './item-registry';

/**
 * What an item buried in a floor's walls turns out to be: its own weighted
 * table, apart from `FLOOR_LOOT_POOL`. A loose floor item is ordinary
 * supplies, and a buried one is worth digging for: half of them are Poké,
 * and the rest lean toward the things a team cannot buy cheaply (vitamins,
 * gummis, the better seeds), with a rare TM or Gold Nugget.
 *
 * How MANY a floor buries is `BALANCE.buriedItemDensity`, or a dungeon's
 * own `DungeonDef.buriedItemDensity`.
 *
 * Nothing here is a treasure-rates item (a Key, a deposit box, an evolution
 * item, a Mega Stone, the Luminous Ribbon). Those odds are published by
 * `shared/lib/items/treasure-rates.ts` and the wiki, and a new source of
 * them belongs in that table first; `buried-loot.config.spec.ts` holds the
 * line.
 *
 * Weights are relative (they sum to 203, so a weight of 2 is about 1%). A row's
 * place in the table matters to `pickBuriedLoot`, so a reorder changes what
 * a given roll digs up: append rows, or accept that buried items under old
 * seeds change.
 */
export interface BuriedLootRow {
    /** An `ITEM_REGISTRY` id, or `POKE_MONEY_ITEM_ID` for a pile of Poké. */
    readonly itemId: string;
    /** Relative weight, a positive number. */
    readonly weight: number;
}

export const BURIED_LOOT_TABLE: readonly BuriedLootRow[] = [
    // Poké: half of every dig.
    { itemId: POKE_MONEY_ITEM_ID, weight: 100 },
    // Vitamins: 10%.
    { itemId: 'protein', weight: 5 },
    { itemId: 'iron', weight: 5 },
    { itemId: 'calcium', weight: 5 },
    { itemId: 'zinc', weight: 5 },
    // Gummis: 11%, one of each type and the Wonder Gummi.
    { itemId: 'normal_gummi', weight: 1 },
    { itemId: 'fire_gummi', weight: 1 },
    { itemId: 'water_gummi', weight: 1 },
    { itemId: 'electric_gummi', weight: 1 },
    { itemId: 'grass_gummi', weight: 1 },
    { itemId: 'ice_gummi', weight: 1 },
    { itemId: 'fighting_gummi', weight: 1 },
    { itemId: 'poison_gummi', weight: 1 },
    { itemId: 'ground_gummi', weight: 1 },
    { itemId: 'flying_gummi', weight: 1 },
    { itemId: 'psychic_gummi', weight: 1 },
    { itemId: 'bug_gummi', weight: 1 },
    { itemId: 'rock_gummi', weight: 1 },
    { itemId: 'ghost_gummi', weight: 1 },
    { itemId: 'dragon_gummi', weight: 1 },
    { itemId: 'dark_gummi', weight: 1 },
    { itemId: 'steel_gummi', weight: 1 },
    { itemId: 'fairy_gummi', weight: 1 },
    { itemId: 'wonder_gummi', weight: 4 },
    // Seeds: 15%.
    { itemId: 'reviver_seed', weight: 6 },
    { itemId: 'heal_seed', weight: 6 },
    { itemId: 'blast_seed', weight: 6 },
    { itemId: 'sleep_seed', weight: 4 },
    { itemId: 'warp_seed', weight: 4 },
    { itemId: 'quick_seed', weight: 4 },
    // Sitrus: 12%.
    { itemId: 'sitrus_berry', weight: 24 },
    // Rare: a TM (Dig, for the one who dug it up) and a valuable, about 1% each.
    { itemId: 'tm_dig', weight: 2 },
    { itemId: 'gold_nugget', weight: 2 },
    // The Tunnel Wand, about 1%, and only here: it has no shop weight and
    // no floor loot row, so a wall is the one place it comes from. Appended
    // (GENERATOR_VERSION 12), which re-rolled buried items under old seeds.
    { itemId: 'tunnel_wand', weight: 2 },
    // The Golden Apple, about 0.5%, and only here (owner 2026-12-06: rare):
    // eaten with a full belly it raises max belly by 50 for the run.
    // Appended (GENERATOR_VERSION 13), which re-rolled buried items under
    // old seeds.
    { itemId: 'golden_apple', weight: 1 },
];

/** The table's total weight. */
export const BURIED_LOOT_TOTAL_WEIGHT: number = BURIED_LOOT_TABLE.reduce((sum, row) => sum + row.weight, 0);

/**
 * The buried item a roll in [0, 1) digs up: the row whose share of the
 * table's total weight the roll lands in, in table order.
 *
 * `roll` is a parameter and not a draw so the caller decides which seeded
 * stream it comes from (the floor's, not the gameplay RNG), and a spec can
 * name the row it wants. A roll outside [0, 1) is clamped into it, and a
 * non-finite one digs up the first row, the way `openDepositBox` treats a
 * bad roll: never `undefined` into somebody's bag.
 */
export function pickBuriedLoot(roll: number): string {
    const safe = Number.isFinite(roll) ? Math.min(Math.max(roll, 0), 1) : 0;
    let target = safe * BURIED_LOOT_TOTAL_WEIGHT;
    for (const row of BURIED_LOOT_TABLE) {
        if (target < row.weight) return row.itemId;
        target -= row.weight;
    }
    // Only a roll of 1 (or float drift at its edge) gets here.
    return BURIED_LOOT_TABLE[BURIED_LOOT_TABLE.length - 1].itemId;
}
