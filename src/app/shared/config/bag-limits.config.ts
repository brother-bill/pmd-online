import { getItemDef } from './item-registry';

/**
 * How many copies of each item the BAG holds (doc 103 §3): the one table.
 *
 * - A limit is for the whole bag, loose and stuck copies together, not for a
 *   slot. Held copies are outside the bag and do not count.
 * - The numbers may change one at a time once the owner has read them against
 *   real saves (doc 103 §9), so no other file holds a limit: read one through
 *   `bagLimitFor`. `bag-limits.config.spec.ts` fails when an item that stacks
 *   has no limit, and when one that does not stack has a row.
 * - A lookalike has no row. It reads its original's, because a Reviser Seed
 *   that stopped at another number than a Reviver Seed would give itself away.
 * - The table says nothing about whether limits are on. That is
 *   `BALANCE.bagLimits.enabled`, and `item-stacking.ts` is where the two meet.
 *
 * Kangaskhan storage, party messages, trades, crafting, gifts and parcels
 * keep `BALANCE.itemStackCap`.
 */
const BAG_LIMITS: Readonly<Record<string, number>> = {
    // Healing and PP
    reviver_seed: 10,
    max_reviver_seed: 3,
    oran_berry: 20,
    sitrus_berry: 20,
    leppa_berry: 10,
    elixir: 10,
    max_elixir: 10,
    // One ends the run, opens a chamber or links a move
    escape_orb: 3,
    key: 5,
    link_box: 5,
    // Food
    apple_red: 20,
    big_apple: 10,
    huge_apple: 5,
    golden_apple: 5,
    meal_box: 5,
    grimy_food: 10,
    berry_snack: 10,
    // Gummis
    normal_gummi: 10,
    fire_gummi: 10,
    water_gummi: 10,
    electric_gummi: 10,
    grass_gummi: 10,
    ice_gummi: 10,
    fighting_gummi: 10,
    poison_gummi: 10,
    ground_gummi: 10,
    flying_gummi: 10,
    psychic_gummi: 10,
    bug_gummi: 10,
    rock_gummi: 10,
    ghost_gummi: 10,
    dragon_gummi: 10,
    dark_gummi: 10,
    steel_gummi: 10,
    fairy_gummi: 10,
    wonder_gummi: 5,
    nectar: 5,
    rainbow_gummi: 5,
    // Status berries
    lum_berry: 10,
    pecha_berry: 10,
    cheri_berry: 10,
    chesto_berry: 10,
    rawst_berry: 10,
    aspear_berry: 10,
    // Seeds
    blast_seed: 10,
    sleep_seed: 10,
    stun_seed: 10,
    totter_seed: 10,
    blinker_seed: 10,
    eyedrop_seed: 10,
    warp_seed: 10,
    heal_seed: 10,
    doom_seed: 10,
    plain_seed: 10,
    quick_seed: 5,
    violent_seed: 5,
    vile_seed: 5,
    joy_seed: 5,
    life_seed: 5,
    golden_seed: 5,
    // Drinks
    power_drink: 5,
    guard_drink: 5,
    swift_drink: 5,
    dream_juice: 5,
    // Throwing items
    gravelerock: 99,
    geo_pebble: 99,
    iron_thorn: 99,
    silver_spike: 99,
    golden_thorn: 99,
    stick: 99,
    corsola_twig: 99,
    cacnea_spike: 99,
    // Crafting materials
    wood: 99,
    twigs: 99,
    plant_fiber: 99,
    clay: 99,
    sand: 99,
    shell: 99,
    feather: 99,
    wool_tuft: 99,
    leather: 99,
    iron_ore: 99,
    copper_ore: 99,
    plank: 99,
    nails: 99,
    string: 99,
    glass: 99,
    cloth: 99,
    iron_ingot: 99,
    gold_nugget: 99,
    crystal_shard: 99,
    stone: 99,
    paper: 99,
    dye: 99,
    bloom_white: 99,
    bloom_yellow: 99,
    bloom_red: 99,
    bloom_orange: 99,
    bloom_gold: 99,
    bloom_purple: 99,
    bloom_blue: 99,
    bloom_black: 99,
    bloom_pink: 99,
    bloom_green: 99,
    compost: 99,
    lucky_clover: 99,
    honey: 99,
};

/** Every id with a row of its own, for the spec that holds the table to the registry. */
export const BAG_LIMIT_IDS: readonly string[] = Object.keys(BAG_LIMITS);

/**
 * How many of this item the whole bag may hold, or undefined for an item that
 * does not stack: each copy of one costs its own slot, and the slots are its
 * only limit.
 */
export function bagLimitFor(itemId: string): number | undefined {
    const lookalike = getItemDef(itemId)?.lookalike;
    // The one lookalike that copies nothing in the registry (No-Slip Cap) is held
    const original = lookalike && 'of' in lookalike ? lookalike.of : itemId;
    return Object.hasOwn(BAG_LIMITS, original) ? BAG_LIMITS[original] : undefined;
}
