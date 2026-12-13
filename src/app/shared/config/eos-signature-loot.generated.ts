// EoS signature floor items (docs/audit/loot-pool-sources.md §8, "Signature items").
// Source: ticket #6021, the operator's summary of Explorers of Sky's floor item lists,
// extracted from the owner's own ROM on the operator's machine. The ticket body is kept
// beside this file's inputs as scripts/data/eos-floor-item-odds-ticket-6021.txt, so every
// number here traces to a line of it. Facts only (dungeon ids, item ids, floor ranges,
// ratios); no EoS list is copied whole, and there is no ROM in this repository, so there is
// NO generator: this table is filled in BY HAND from that summary (step 2 of the §8 plan),
// and refilled by hand from a newer one.
//
// The rule for a row (§8): per namesake and EoS floor range, an item's share of that range's
// floor-item tiles over its mean share across all 1,696 EoS floors (`ratio`); the top five
// with a ratio of at least 2, among non-treasure `floorLoot` rows of ITEM_REGISTRY (an EoS
// item we do not stock, such as the X-Eye Seed, Stick or Key, is dropped before the top
// five are taken); never a Golden Seed (on no EoS floor list), and no Joy Seed below DL 15
// (no namesake list carries one, so none was dropped). Poke piles and GUARANTEED items are
// not shares. Floors are ALREADY on our floor count (EoS's range laid onto the dungeon's
// `floors` with `rescaleFloorBand`), inclusive; two ranges laid onto fewer floors can share
// their boundary floor.
//
// How the two shares were read from #6021:
// - The range's share is from the operator's full floor list for that dungeon (every item
//   of 0.3% or more). Sky Peak Pass and Sky Peak 7th Pass have no full list; their summary
//   lines (EoS 4th and 7th Station Pass, the passes their tilesets come from) equal Sky
//   Peak Summit Pass's full list.
// - The mean is every floor at the finest resolution #6021 gives: the full lists for the
//   516 floors they cover, the per-dungeon summary for the other 1,180. The summary shows
//   only the seven key items (Apple, Big Apple, Max Elixir, Oran Berry, Reviver Seed, Joy
//   and Life Seed) at every size, and other items at 2% or more, so for any other item the
//   mean is a floor and its ratio a ceiling. An item that is not a key item therefore
//   counts only on a range where it reaches that 2%, the resolution its mean was measured
//   at.
//
// Namesakes: §3's 39 exact names, plus the near-namesakes the operator covered (the three
// Aegis Caves, Far Amp Plains, the three Sky Peak rows, Deep Boulder Quarry and Deep
// Limestone Cavern). Temporal Tower and Dusk Forest read EoS's story lists (13F and the
// first 7F), not the special episode's.
//
// It lives in shared/ rather than features/dungeon/config (as §8 first wrote it) because
// `shared/lib/items/floor-loot-pool.ts` reads it, and shared/ may not import a feature.

/** One signature item on one namesake dungeon's floor range. */
export interface EosSignatureLootRow {
    /** A `DUNGEON_REGISTRY` id. */
    readonly dungeonId: string;
    /** An `ITEM_REGISTRY` id: a non-treasure `floorLoot` row. */
    readonly itemId: string;
    /** First floor of the range, on our floor count (1-based, inclusive). */
    readonly fromFloor: number;
    /** Last floor of the range, on our floor count (inclusive). */
    readonly toFloor: number;
    /** The item's EoS share on that range over its mean EoS share (at least 2). */
    readonly ratio: number;
}

/** #6021's signature rows, by dungeon in registry order, each range's items by ratio. */
export const EOS_SIGNATURE_LOOT: readonly EosSignatureLootRow[] = [
    // D10 (DL 12, 10F) <- EoS Surrounded Sea (19F)
    //   EoS B1-19F -> 1-10F
    { dungeonId: 'surrounded-sea', itemId: 'silver_spike', fromFloor: 1, toFloor: 10, ratio: 4.93 },
    { dungeonId: 'surrounded-sea', itemId: 'gravelerock', fromFloor: 1, toFloor: 10, ratio: 2.27 },
    { dungeonId: 'surrounded-sea', itemId: 'escape_orb', fromFloor: 1, toFloor: 10, ratio: 2.02 },
    // D13 (DL 14, 8F) <- EoS Rock Aegis Cave (3F)
    //   EoS B1-3F -> 1-8F
    { dungeonId: 'aegis-cave-rock', itemId: 'doom_seed', fromFloor: 1, toFloor: 8, ratio: 23.04 },
    { dungeonId: 'aegis-cave-rock', itemId: 'warp_seed', fromFloor: 1, toFloor: 8, ratio: 13.22 },
    { dungeonId: 'aegis-cave-rock', itemId: 'blinker_seed', fromFloor: 1, toFloor: 8, ratio: 11.48 },
    { dungeonId: 'aegis-cave-rock', itemId: 'sleep_seed', fromFloor: 1, toFloor: 8, ratio: 8.71 },
    { dungeonId: 'aegis-cave-rock', itemId: 'cheri_berry', fromFloor: 1, toFloor: 8, ratio: 7.55 },
    // D14 (DL 15, 9F) <- EoS Ice Aegis Cave (3F)
    //   EoS B1-3F -> 1-9F
    { dungeonId: 'aegis-cave-ice', itemId: 'doom_seed', fromFloor: 1, toFloor: 9, ratio: 23.04 },
    { dungeonId: 'aegis-cave-ice', itemId: 'warp_seed', fromFloor: 1, toFloor: 9, ratio: 13.22 },
    { dungeonId: 'aegis-cave-ice', itemId: 'blinker_seed', fromFloor: 1, toFloor: 9, ratio: 11.48 },
    { dungeonId: 'aegis-cave-ice', itemId: 'sleep_seed', fromFloor: 1, toFloor: 9, ratio: 8.71 },
    { dungeonId: 'aegis-cave-ice', itemId: 'cheri_berry', fromFloor: 1, toFloor: 9, ratio: 7.55 },
    // D15 (DL 16, 10F) <- EoS Steel Aegis Cave (4F)
    //   EoS B1-4F -> 1-10F
    { dungeonId: 'aegis-cave-steel', itemId: 'doom_seed', fromFloor: 1, toFloor: 10, ratio: 23.04 },
    { dungeonId: 'aegis-cave-steel', itemId: 'warp_seed', fromFloor: 1, toFloor: 10, ratio: 13.22 },
    { dungeonId: 'aegis-cave-steel', itemId: 'blinker_seed', fromFloor: 1, toFloor: 10, ratio: 11.48 },
    { dungeonId: 'aegis-cave-steel', itemId: 'sleep_seed', fromFloor: 1, toFloor: 10, ratio: 8.71 },
    { dungeonId: 'aegis-cave-steel', itemId: 'cheri_berry', fromFloor: 1, toFloor: 10, ratio: 7.55 },
    // D23 (DL 24, 13F) <- EoS Foggy Forest (10F)
    //   EoS B1-10F -> 1-13F
    { dungeonId: 'foggy-forest', itemId: 'stun_seed', fromFloor: 1, toFloor: 13, ratio: 10.2 },
    { dungeonId: 'foggy-forest', itemId: 'heal_seed', fromFloor: 1, toFloor: 13, ratio: 8.29 },
    { dungeonId: 'foggy-forest', itemId: 'blast_seed', fromFloor: 1, toFloor: 13, ratio: 4.06 },
    { dungeonId: 'foggy-forest', itemId: 'sleep_seed', fromFloor: 1, toFloor: 13, ratio: 3.18 },
    // D24 (DL 25, 11F) <- EoS Quicksand Cave (10F)
    //   EoS B1-10F -> 1-11F
    { dungeonId: 'quicksand-cave', itemId: 'grimy_food', fromFloor: 1, toFloor: 11, ratio: 22.69 },
    { dungeonId: 'quicksand-cave', itemId: 'silver_spike', fromFloor: 1, toFloor: 11, ratio: 2.99 },
    { dungeonId: 'quicksand-cave', itemId: 'iron_thorn', fromFloor: 1, toFloor: 11, ratio: 2.23 },
    // D25 (DL 26, 13F) <- EoS Crystal Crossing (13F)
    //   EoS B1-13F -> 1-13F
    { dungeonId: 'crystal-crossing', itemId: 'silver_spike', fromFloor: 1, toFloor: 13, ratio: 2.31 },
    { dungeonId: 'crystal-crossing', itemId: 'pecha_berry', fromFloor: 1, toFloor: 13, ratio: 2.03 },
    // D26 (DL 27, 23F) <- EoS Temporal Tower (13F)
    //   EoS B1-8F -> 1-15F
    { dungeonId: 'temporal-tower', itemId: 'big_apple', fromFloor: 1, toFloor: 15, ratio: 2.78 },
    { dungeonId: 'temporal-tower', itemId: 'iron_thorn', fromFloor: 1, toFloor: 15, ratio: 2.6 },
    //   EoS B9-13F -> 15-23F
    { dungeonId: 'temporal-tower', itemId: 'big_apple', fromFloor: 15, toFloor: 23, ratio: 2.98 },
    { dungeonId: 'temporal-tower', itemId: 'iron_thorn', fromFloor: 15, toFloor: 23, ratio: 2.77 },
    // D27 (DL 28, 23F) <- EoS Spacial Rift (15F)
    //   EoS B1-15F -> 1-23F
    { dungeonId: 'spacial-rift', itemId: 'quick_seed', fromFloor: 1, toFloor: 23, ratio: 5.97 },
    { dungeonId: 'spacial-rift', itemId: 'warp_seed', fromFloor: 1, toFloor: 23, ratio: 4.63 },
    // D29 (DL 30, 22F) <- EoS Concealed Ruins (29F)
    //   EoS B1-27F -> 1-21F
    { dungeonId: 'concealed-ruins', itemId: 'silver_spike', fromFloor: 1, toFloor: 21, ratio: 2.41 },
    { dungeonId: 'concealed-ruins', itemId: 'gravelerock', fromFloor: 1, toFloor: 21, ratio: 2.22 },
    //   EoS B28-29F -> 21-22F: no item clears the rule
    // D30 (DL 31, 24F) <- EoS World Abyss (29F)
    //   EoS B1-29F -> 1-24F
    { dungeonId: 'world-abyss', itemId: 'doom_seed', fromFloor: 1, toFloor: 24, ratio: 12.33 },
    { dungeonId: 'world-abyss', itemId: 'silver_spike', fromFloor: 1, toFloor: 24, ratio: 9.71 },
    { dungeonId: 'world-abyss', itemId: 'sleep_seed', fromFloor: 1, toFloor: 24, ratio: 4.66 },
    { dungeonId: 'world-abyss', itemId: 'geo_pebble', fromFloor: 1, toFloor: 24, ratio: 2.13 },
    // D31 (DL 32, 17F) <- EoS The Nightmare (16F)
    //   EoS B1-16F -> 1-17F
    { dungeonId: 'the-nightmare', itemId: 'quick_seed', fromFloor: 1, toFloor: 17, ratio: 9.47 },
    { dungeonId: 'the-nightmare', itemId: 'warp_seed', fromFloor: 1, toFloor: 17, ratio: 7.35 },
    { dungeonId: 'the-nightmare', itemId: 'blinker_seed', fromFloor: 1, toFloor: 17, ratio: 6.82 },
    { dungeonId: 'the-nightmare', itemId: 'sleep_seed', fromFloor: 1, toFloor: 17, ratio: 3.23 },
    { dungeonId: 'the-nightmare', itemId: 'escape_orb', fromFloor: 1, toFloor: 17, ratio: 2.69 },
    // D32 (DL 32, 12F) <- EoS Miracle Sea (18F)
    //   EoS B1-18F -> 1-12F
    { dungeonId: 'miracle-sea', itemId: 'silver_spike', fromFloor: 1, toFloor: 12, ratio: 2.41 },
    { dungeonId: 'miracle-sea', itemId: 'gravelerock', fromFloor: 1, toFloor: 12, ratio: 2.22 },
    // D34 (DL 34, 26F) <- EoS Dark Crater (15F)
    //   EoS B1-15F -> 1-26F
    { dungeonId: 'dark-crater', itemId: 'quick_seed', fromFloor: 1, toFloor: 26, ratio: 6.14 },
    { dungeonId: 'dark-crater', itemId: 'warp_seed', fromFloor: 1, toFloor: 26, ratio: 4.77 },
    { dungeonId: 'dark-crater', itemId: 'silver_spike', fromFloor: 1, toFloor: 26, ratio: 2.29 },
    // D35 (DL 35, 25F) <- EoS Sky Peak Summit Pass (5F)
    //   EoS B1-5F -> 1-25F
    { dungeonId: 'sky-peak-summit', itemId: 'petrify_orb', fromFloor: 1, toFloor: 25, ratio: 4.77 },
    { dungeonId: 'sky-peak-summit', itemId: 'totter_seed', fromFloor: 1, toFloor: 25, ratio: 3.22 },
    { dungeonId: 'sky-peak-summit', itemId: 'iron_thorn', fromFloor: 1, toFloor: 25, ratio: 2.79 },
    { dungeonId: 'sky-peak-summit', itemId: 'apple_red', fromFloor: 1, toFloor: 25, ratio: 2.56 },
    { dungeonId: 'sky-peak-summit', itemId: 'reviver_seed', fromFloor: 1, toFloor: 25, ratio: 2.16 },
    // D36 (DL 36, 23F) <- EoS Hidden Land (15F)
    //   EoS B1-8F -> 1-13F
    { dungeonId: 'hidden-land', itemId: 'big_apple', fromFloor: 1, toFloor: 13, ratio: 2.78 },
    { dungeonId: 'hidden-land', itemId: 'iron_thorn', fromFloor: 1, toFloor: 13, ratio: 2.6 },
    //   EoS B9-15F -> 13-23F
    { dungeonId: 'hidden-land', itemId: 'big_apple', fromFloor: 13, toFloor: 23, ratio: 2.98 },
    { dungeonId: 'hidden-land', itemId: 'iron_thorn', fromFloor: 13, toFloor: 23, ratio: 2.77 },
    // D40 (DL 40, 20F) <- EoS Lush Prairie (5F)
    //   EoS B1-5F -> 1-20F
    { dungeonId: 'lush-prairie', itemId: 'cheri_berry', fromFloor: 1, toFloor: 20, ratio: 6.15 },
    { dungeonId: 'lush-prairie', itemId: 'blast_seed', fromFloor: 1, toFloor: 20, ratio: 5.63 },
    { dungeonId: 'lush-prairie', itemId: 'pecha_berry', fromFloor: 1, toFloor: 20, ratio: 5.3 },
    { dungeonId: 'lush-prairie', itemId: 'oran_berry', fromFloor: 1, toFloor: 20, ratio: 3.65 },
    { dungeonId: 'lush-prairie', itemId: 'iron_thorn', fromFloor: 1, toFloor: 20, ratio: 2.98 },
    // D41 (DL 41, 25F) <- EoS 4th Station Pass (3F)
    //   EoS B1-3F -> 1-25F
    { dungeonId: 'sky-peak-pass', itemId: 'petrify_orb', fromFloor: 1, toFloor: 25, ratio: 4.77 },
    { dungeonId: 'sky-peak-pass', itemId: 'totter_seed', fromFloor: 1, toFloor: 25, ratio: 3.22 },
    { dungeonId: 'sky-peak-pass', itemId: 'iron_thorn', fromFloor: 1, toFloor: 25, ratio: 2.79 },
    { dungeonId: 'sky-peak-pass', itemId: 'apple_red', fromFloor: 1, toFloor: 25, ratio: 2.56 },
    { dungeonId: 'sky-peak-pass', itemId: 'reviver_seed', fromFloor: 1, toFloor: 25, ratio: 2.16 },
    // D42 (DL 42, 22F) <- EoS Amp Plains (10F)
    //   EoS B1-10F -> 1-22F
    { dungeonId: 'amp-plains', itemId: 'iron_thorn', fromFloor: 1, toFloor: 22, ratio: 2.29 },
    { dungeonId: 'amp-plains', itemId: 'pecha_berry', fromFloor: 1, toFloor: 22, ratio: 2.17 },
    // D44 (DL 44, 24F) <- EoS Far Amp Plains (9F)
    //   EoS B1-9F -> 1-24F
    { dungeonId: 'far-amp-plains', itemId: 'iron_thorn', fromFloor: 1, toFloor: 24, ratio: 2.29 },
    { dungeonId: 'far-amp-plains', itemId: 'pecha_berry', fromFloor: 1, toFloor: 24, ratio: 2.17 },
    // D45 (DL 45, 25F) <- EoS Northern Desert (14F)
    //   EoS B1-14F -> 1-25F
    { dungeonId: 'northern-desert', itemId: 'grimy_food', fromFloor: 1, toFloor: 25, ratio: 22.69 },
    { dungeonId: 'northern-desert', itemId: 'silver_spike', fromFloor: 1, toFloor: 25, ratio: 2.99 },
    { dungeonId: 'northern-desert', itemId: 'iron_thorn', fromFloor: 1, toFloor: 25, ratio: 2.23 },
    // D46 (DL 46, 26F) <- EoS Vast Ice Mountain (9F)
    //   EoS B1-9F -> 1-26F
    { dungeonId: 'vast-ice-mountain', itemId: 'petrify_orb', fromFloor: 1, toFloor: 26, ratio: 4.91 },
    { dungeonId: 'vast-ice-mountain', itemId: 'totter_seed', fromFloor: 1, toFloor: 26, ratio: 3.59 },
    { dungeonId: 'vast-ice-mountain', itemId: 'iron_thorn', fromFloor: 1, toFloor: 26, ratio: 2.87 },
    { dungeonId: 'vast-ice-mountain', itemId: 'apple_red', fromFloor: 1, toFloor: 26, ratio: 2.69 },
    { dungeonId: 'vast-ice-mountain', itemId: 'reviver_seed', fromFloor: 1, toFloor: 26, ratio: 2.41 },
    // D47 (DL 47, 20F) <- EoS Craggy Coast (8F)
    //   EoS B1-8F -> 1-20F
    { dungeonId: 'craggy-coast', itemId: 'water_gummi', fromFloor: 1, toFloor: 20, ratio: 38.67 },
    { dungeonId: 'craggy-coast', itemId: 'geo_pebble', fromFloor: 1, toFloor: 20, ratio: 22.43 },
    // D48 (DL 48, 22F) <- EoS Mystifying Forest (13F)
    //   EoS B1-13F -> 1-22F: no item clears the rule
    // D50 (DL 50, 24F) <- EoS Treeshroud Forest (19F)
    //   EoS B1-19F -> 1-24F
    { dungeonId: 'treeshroud-forest', itemId: 'iron_thorn', fromFloor: 1, toFloor: 24, ratio: 2.11 },
    { dungeonId: 'treeshroud-forest', itemId: 'pecha_berry', fromFloor: 1, toFloor: 24, ratio: 2.05 },
    // D51 (DL 51, 26F) <- EoS Dark Wasteland (4F)
    //   EoS B1-4F -> 1-26F
    { dungeonId: 'dark-wasteland', itemId: 'petrify_orb', fromFloor: 1, toFloor: 26, ratio: 4.91 },
    { dungeonId: 'dark-wasteland', itemId: 'totter_seed', fromFloor: 1, toFloor: 26, ratio: 3.59 },
    { dungeonId: 'dark-wasteland', itemId: 'iron_thorn', fromFloor: 1, toFloor: 26, ratio: 2.87 },
    { dungeonId: 'dark-wasteland', itemId: 'apple_red', fromFloor: 1, toFloor: 26, ratio: 2.69 },
    { dungeonId: 'dark-wasteland', itemId: 'reviver_seed', fromFloor: 1, toFloor: 26, ratio: 2.41 },
    // D53 (DL 52, 25F) <- EoS Crystal Cave (10F)
    //   EoS B1-10F -> 1-25F
    { dungeonId: 'crystal-cave', itemId: 'geo_pebble', fromFloor: 1, toFloor: 25, ratio: 8.07 },
    { dungeonId: 'crystal-cave', itemId: 'pecha_berry', fromFloor: 1, toFloor: 25, ratio: 2.08 },
    // D55 (DL 54, 28F) <- EoS Steam Cave (8F)
    //   EoS B1-8F -> 1-28F
    { dungeonId: 'steam-cave', itemId: 'pecha_berry', fromFloor: 1, toFloor: 28, ratio: 2.34 },
    { dungeonId: 'steam-cave', itemId: 'iron_thorn', fromFloor: 1, toFloor: 28, ratio: 2.29 },
    // D60 (DL 59, 34F) <- EoS 7th Station Pass (4F)
    //   EoS B1-4F -> 1-34F
    { dungeonId: 'sky-peak-7th-pass', itemId: 'petrify_orb', fromFloor: 1, toFloor: 34, ratio: 4.77 },
    { dungeonId: 'sky-peak-7th-pass', itemId: 'totter_seed', fromFloor: 1, toFloor: 34, ratio: 3.22 },
    { dungeonId: 'sky-peak-7th-pass', itemId: 'iron_thorn', fromFloor: 1, toFloor: 34, ratio: 2.79 },
    { dungeonId: 'sky-peak-7th-pass', itemId: 'apple_red', fromFloor: 1, toFloor: 34, ratio: 2.56 },
    { dungeonId: 'sky-peak-7th-pass', itemId: 'reviver_seed', fromFloor: 1, toFloor: 34, ratio: 2.16 },
    // D61 (DL 60, 32F) <- EoS Spacial Cliffs (9F)
    //   EoS B1-9F -> 1-32F
    { dungeonId: 'spacial-cliffs', itemId: 'petrify_orb', fromFloor: 1, toFloor: 32, ratio: 4.91 },
    { dungeonId: 'spacial-cliffs', itemId: 'totter_seed', fromFloor: 1, toFloor: 32, ratio: 3.59 },
    { dungeonId: 'spacial-cliffs', itemId: 'iron_thorn', fromFloor: 1, toFloor: 32, ratio: 2.87 },
    { dungeonId: 'spacial-cliffs', itemId: 'apple_red', fromFloor: 1, toFloor: 32, ratio: 2.69 },
    { dungeonId: 'spacial-cliffs', itemId: 'reviver_seed', fromFloor: 1, toFloor: 32, ratio: 2.41 },
    // D65 (DL 64, 31F) <- EoS Southern Jungle (9F)
    //   EoS B1-9F -> 1-31F
    { dungeonId: 'southern-jungle', itemId: 'petrify_orb', fromFloor: 1, toFloor: 31, ratio: 4.91 },
    { dungeonId: 'southern-jungle', itemId: 'totter_seed', fromFloor: 1, toFloor: 31, ratio: 3.59 },
    { dungeonId: 'southern-jungle', itemId: 'iron_thorn', fromFloor: 1, toFloor: 31, ratio: 2.87 },
    { dungeonId: 'southern-jungle', itemId: 'apple_red', fromFloor: 1, toFloor: 31, ratio: 2.69 },
    { dungeonId: 'southern-jungle', itemId: 'reviver_seed', fromFloor: 1, toFloor: 31, ratio: 2.41 },
    // D66 (DL 65, 32F) <- EoS Mystery Jungle (29F)
    //   EoS B1-29F -> 1-32F
    { dungeonId: 'mystery-jungle', itemId: 'eyedrop_seed', fromFloor: 1, toFloor: 32, ratio: 13.75 },
    { dungeonId: 'mystery-jungle', itemId: 'chesto_berry', fromFloor: 1, toFloor: 32, ratio: 10.36 },
    { dungeonId: 'mystery-jungle', itemId: 'quick_seed', fromFloor: 1, toFloor: 32, ratio: 5.25 },
    { dungeonId: 'mystery-jungle', itemId: 'rawst_berry', fromFloor: 1, toFloor: 32, ratio: 4.72 },
    { dungeonId: 'mystery-jungle', itemId: 'warp_seed', fromFloor: 1, toFloor: 32, ratio: 4.1 },
    // D71 (DL 70, 41F) <- EoS Dark Hill (14F)
    //   EoS B1-14F -> 1-41F
    { dungeonId: 'dark-hill', itemId: 'apple_red', fromFloor: 1, toFloor: 41, ratio: 2.48 },
    // D73 (DL 71, 42F) <- EoS Murky Forest (6F)
    //   EoS B1-2F -> 1-14F
    { dungeonId: 'murky-forest', itemId: 'petrify_orb', fromFloor: 1, toFloor: 14, ratio: 4.84 },
    { dungeonId: 'murky-forest', itemId: 'reviver_seed', fromFloor: 1, toFloor: 14, ratio: 2.78 },
    { dungeonId: 'murky-forest', itemId: 'apple_red', fromFloor: 1, toFloor: 14, ratio: 2.65 },
    //   EoS B3-6F -> 15-42F
    { dungeonId: 'murky-forest', itemId: 'petrify_orb', fromFloor: 15, toFloor: 42, ratio: 4.84 },
    { dungeonId: 'murky-forest', itemId: 'totter_seed', fromFloor: 15, toFloor: 42, ratio: 3.9 },
    { dungeonId: 'murky-forest', itemId: 'apple_red', fromFloor: 15, toFloor: 42, ratio: 2.65 },
    { dungeonId: 'murky-forest', itemId: 'reviver_seed', fromFloor: 15, toFloor: 42, ratio: 2.62 },
    // D74 (DL 72, 43F) <- EoS Chasm Cave (7F)
    //   EoS B1-7F -> 1-43F
    { dungeonId: 'chasm-cave', itemId: 'apple_red', fromFloor: 1, toFloor: 43, ratio: 2.48 },
    // D80 (DL 78, 48F) <- EoS Deep Boulder Quarry (5F)
    //   EoS B1-5F -> 1-48F
    { dungeonId: 'deep-boulder-quarry', itemId: 'petrify_orb', fromFloor: 1, toFloor: 48, ratio: 4.91 },
    { dungeonId: 'deep-boulder-quarry', itemId: 'totter_seed', fromFloor: 1, toFloor: 48, ratio: 3.59 },
    { dungeonId: 'deep-boulder-quarry', itemId: 'iron_thorn', fromFloor: 1, toFloor: 48, ratio: 2.87 },
    { dungeonId: 'deep-boulder-quarry', itemId: 'apple_red', fromFloor: 1, toFloor: 48, ratio: 2.69 },
    { dungeonId: 'deep-boulder-quarry', itemId: 'reviver_seed', fromFloor: 1, toFloor: 48, ratio: 2.41 },
    // D83 (DL 81, 52F) <- EoS Barren Valley (5F)
    //   EoS B1-5F -> 1-52F
    { dungeonId: 'barren-valley', itemId: 'petrify_orb', fromFloor: 1, toFloor: 52, ratio: 4.91 },
    { dungeonId: 'barren-valley', itemId: 'totter_seed', fromFloor: 1, toFloor: 52, ratio: 3.59 },
    { dungeonId: 'barren-valley', itemId: 'iron_thorn', fromFloor: 1, toFloor: 52, ratio: 2.87 },
    { dungeonId: 'barren-valley', itemId: 'apple_red', fromFloor: 1, toFloor: 52, ratio: 2.69 },
    { dungeonId: 'barren-valley', itemId: 'reviver_seed', fromFloor: 1, toFloor: 52, ratio: 2.41 },
    // D84 (DL 82, 40F) <- EoS Mt. Travail (18F)
    //   EoS B1-18F -> 1-40F
    { dungeonId: 'mt-travail', itemId: 'geo_pebble', fromFloor: 1, toFloor: 40, ratio: 18.8 },
    { dungeonId: 'mt-travail', itemId: 'doom_seed', fromFloor: 1, toFloor: 40, ratio: 10.33 },
    { dungeonId: 'mt-travail', itemId: 'warp_seed', fromFloor: 1, toFloor: 40, ratio: 8.88 },
    { dungeonId: 'mt-travail', itemId: 'blinker_seed', fromFloor: 1, toFloor: 40, ratio: 8.22 },
    { dungeonId: 'mt-travail', itemId: 'sleep_seed', fromFloor: 1, toFloor: 40, ratio: 3.89 },
    // D85 (DL 83, 42F) <- EoS Mt. Horn (13F)
    //   EoS B1-3F -> 1-10F
    { dungeonId: 'mt-horn', itemId: 'geo_pebble', fromFloor: 1, toFloor: 10, ratio: 15.21 },
    { dungeonId: 'mt-horn', itemId: 'iron_thorn', fromFloor: 1, toFloor: 10, ratio: 3.83 },
    //   EoS B4-5F -> 10-17F
    { dungeonId: 'mt-horn', itemId: 'geo_pebble', fromFloor: 10, toFloor: 17, ratio: 12.29 },
    { dungeonId: 'mt-horn', itemId: 'iron_thorn', fromFloor: 10, toFloor: 17, ratio: 3.1 },
    { dungeonId: 'mt-horn', itemId: 'pecha_berry', fromFloor: 10, toFloor: 17, ratio: 2.14 },
    //   EoS B6-13F -> 17-42F
    { dungeonId: 'mt-horn', itemId: 'geo_pebble', fromFloor: 17, toFloor: 42, ratio: 9.27 },
    { dungeonId: 'mt-horn', itemId: 'iron_thorn', fromFloor: 17, toFloor: 42, ratio: 3.5 },
    // D87 (DL 85, 54F) <- EoS Sealed Ruin (8F)
    //   EoS B1-8F -> 1-54F
    { dungeonId: 'sealed-ruin', itemId: 'apple_red', fromFloor: 1, toFloor: 54, ratio: 2.52 },
    { dungeonId: 'sealed-ruin', itemId: 'pecha_berry', fromFloor: 1, toFloor: 54, ratio: 2.08 },
    // D90 (DL 88, 56F) <- EoS Dusk Forest (7F)
    //   EoS B1-7F -> 1-56F
    { dungeonId: 'dusk-forest', itemId: 'apple_red', fromFloor: 1, toFloor: 56, ratio: 2.22 },
    { dungeonId: 'dusk-forest', itemId: 'iron_thorn', fromFloor: 1, toFloor: 56, ratio: 2.11 },
    // D91 (DL 89, 58F) <- EoS Apple Woods (11F)
    //   EoS B1-11F -> 1-58F
    { dungeonId: 'apple-woods', itemId: 'big_apple', fromFloor: 1, toFloor: 58, ratio: 4.87 },
    // D92 (DL 89, 55F) <- EoS Tiny Meadow (4F)
    //   EoS B1-2F -> 1-28F
    { dungeonId: 'tiny-meadow', itemId: 'cheri_berry', fromFloor: 1, toFloor: 28, ratio: 6.15 },
    { dungeonId: 'tiny-meadow', itemId: 'blast_seed', fromFloor: 1, toFloor: 28, ratio: 5.63 },
    { dungeonId: 'tiny-meadow', itemId: 'pecha_berry', fromFloor: 1, toFloor: 28, ratio: 5.3 },
    { dungeonId: 'tiny-meadow', itemId: 'oran_berry', fromFloor: 1, toFloor: 28, ratio: 3.65 },
    { dungeonId: 'tiny-meadow', itemId: 'iron_thorn', fromFloor: 1, toFloor: 28, ratio: 2.98 },
    //   EoS B3-4F -> 28-55F
    { dungeonId: 'tiny-meadow', itemId: 'cheri_berry', fromFloor: 28, toFloor: 55, ratio: 6.15 },
    { dungeonId: 'tiny-meadow', itemId: 'blast_seed', fromFloor: 28, toFloor: 55, ratio: 5.63 },
    { dungeonId: 'tiny-meadow', itemId: 'pecha_berry', fromFloor: 28, toFloor: 55, ratio: 5.3 },
    { dungeonId: 'tiny-meadow', itemId: 'oran_berry', fromFloor: 28, toFloor: 55, ratio: 3.65 },
    { dungeonId: 'tiny-meadow', itemId: 'iron_thorn', fromFloor: 28, toFloor: 55, ratio: 2.48 },
    // D93 (DL 90, 60F) <- EoS Deep Dusk Forest (11F)
    //   EoS B1-11F -> 1-60F
    { dungeonId: 'deep-dusk-forest', itemId: 'apple_red', fromFloor: 1, toFloor: 60, ratio: 2.22 },
    // D97 (DL 94, 68F) <- EoS Deep Limestone Cavern (5F)
    //   EoS B1-5F -> 1-68F
    { dungeonId: 'deep-limestone-cavern', itemId: 'petrify_orb', fromFloor: 1, toFloor: 68, ratio: 4.91 },
    { dungeonId: 'deep-limestone-cavern', itemId: 'totter_seed', fromFloor: 1, toFloor: 68, ratio: 3.59 },
    { dungeonId: 'deep-limestone-cavern', itemId: 'iron_thorn', fromFloor: 1, toFloor: 68, ratio: 2.87 },
    { dungeonId: 'deep-limestone-cavern', itemId: 'apple_red', fromFloor: 1, toFloor: 68, ratio: 2.69 },
    { dungeonId: 'deep-limestone-cavern', itemId: 'reviver_seed', fromFloor: 1, toFloor: 68, ratio: 2.41 },
    // D99 (DL 96, 74F) <- EoS Rock Path (4F)
    //   EoS B1-4F -> 1-74F
    { dungeonId: 'rock-path', itemId: 'rawst_berry', fromFloor: 1, toFloor: 74, ratio: 11.57 },
    { dungeonId: 'rock-path', itemId: 'geo_pebble', fromFloor: 1, toFloor: 74, ratio: 10.93 },
    { dungeonId: 'rock-path', itemId: 'cheri_berry', fromFloor: 1, toFloor: 74, ratio: 5.76 },
    { dungeonId: 'rock-path', itemId: 'blast_seed', fromFloor: 1, toFloor: 74, ratio: 5.27 },
    { dungeonId: 'rock-path', itemId: 'apple_red', fromFloor: 1, toFloor: 74, ratio: 3.61 },
    // D100 (DL 97, 76F) <- EoS Side Path (4F)
    //   EoS B1-4F -> 1-76F
    { dungeonId: 'side-path', itemId: 'rawst_berry', fromFloor: 1, toFloor: 76, ratio: 11.57 },
    { dungeonId: 'side-path', itemId: 'geo_pebble', fromFloor: 1, toFloor: 76, ratio: 10.93 },
    { dungeonId: 'side-path', itemId: 'cheri_berry', fromFloor: 1, toFloor: 76, ratio: 5.76 },
    { dungeonId: 'side-path', itemId: 'blast_seed', fromFloor: 1, toFloor: 76, ratio: 5.27 },
    { dungeonId: 'side-path', itemId: 'apple_red', fromFloor: 1, toFloor: 76, ratio: 3.61 },
    // D101 (DL 98, 80F) <- EoS Forest Path (4F)
    //   EoS B1-4F -> 1-80F
    { dungeonId: 'forest-path', itemId: 'rawst_berry', fromFloor: 1, toFloor: 80, ratio: 11.92 },
    { dungeonId: 'forest-path', itemId: 'blast_seed', fromFloor: 1, toFloor: 80, ratio: 10.89 },
    { dungeonId: 'forest-path', itemId: 'cheri_berry', fromFloor: 1, toFloor: 80, ratio: 5.91 },
    { dungeonId: 'forest-path', itemId: 'apple_red', fromFloor: 1, toFloor: 80, ratio: 4.03 },
    { dungeonId: 'forest-path', itemId: 'pecha_berry', fromFloor: 1, toFloor: 80, ratio: 2.56 },
];
