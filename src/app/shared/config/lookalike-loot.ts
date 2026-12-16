// Where the lookalike items lie loose on our floors (doc 06 §3.12, #6643; docs/audit/
// loot-pool-sources.md §9). Hand-filled, facts only, the eos-signature-loot.generated.ts
// pattern: dungeon ids, item ids and floor ranges. The odds are not here: they are
// `BALANCE.floorLoot.lookalikes` (measured where #6021 measured them, assumed elsewhere).
//
// Sources:
// - Each item's Explorers of Sky location list: Bulbapedia, "Lookalike Item" (each item's
//   `locmds` row, read 2026-12-16).
// - The floor item odds the operator extracted from the owner's ROM (#6021, kept as
//   scripts/data/eos-floor-item-odds-ticket-6021.txt). Its full lists name every item of
//   0.3% or more, so a lookalike in one of them is on that floor list even where the wiki's
//   list misses the place: the Gone Pebble at Mystifying Forest, The Nightmare, World Abyss
//   and Mystery Jungle (lines 473, 493, 514 and 519), the Oren Berry and the Via Seed at
//   World Abyss (514), the Via Seed at Mt. Travail (488).
//
// The mapping (decided in the plan, #6643): an EoS place counts only where we have its
// namesake, onto these of our dungeons, and onto no other:
//
//   Hidden Land -> hidden-land                Aegis Cave -> aegis-cave-rock/ice/steel
//   Sky Peak -> sky-peak-summit, sky-peak-pass, sky-peak-7th-pass (Mountain Path and Summit
//   Pass alike)                               Surrounded Sea -> surrounded-sea
//   Miracle Sea -> miracle-sea                Dark Crater -> dark-crater
//   Concealed Ruins -> concealed-ruins        Chasm Cave -> chasm-cave, chasm-cave-depths
//   Dark Hill -> dark-hill, dark-hill-summit  Temporal Tower -> temporal-tower,
//   future-temporal-tower                     Spacial Rift -> spacial-rift
//   Steam Cave -> steam-cave                  Mt. Travail -> mt-travail
//   World Abyss -> world-abyss                Mystifying Forest -> mystifying-forest
//   The Nightmare -> the-nightmare            Mystery Jungle -> mystery-jungle
//
// "All dungeons" (Reviser Seed), "all post-story dungeons" (Dropeye Seed, Wander Gummi) and
// "X onwards" (Slip Seed from Waterfall Cave, Dough Seed from Hidden Land) resolve over
// those places by loot-pool-sources.md §3's EoS positions: Steam Cave is S1; Chasm Cave,
// Dark Hill, Hidden Land and Temporal Tower are S2, in that story order; every other place
// above is P. So the Reviser and Slip Seeds are on all of them, the Dropeye Seed and the
// Wander Gummi on the P places, and the Dough Seed on Hidden Land, Temporal Tower and the P
// places, less the Aegis Caves, where its own effect does nothing.
//
// Floors: each place's whole run, laid onto our floor count with `rescaleFloorBand`. The
// one split is Concealed Ruins: EoS B28-29F lists only Poké, the Gone Pebble and the Wander
// Gummi (line 509), so every other lookalike stops at B27F (our 1-21F), and those two have
// a second row for B28-29F (our 21-22F), measured apart. The two ranges share floor 21, and
// a floor two rows of one item cover takes the higher odds (`lookalikesOnFloor`).
//
// Unmatched, so on none of our floors (the places on the sources' lists with no namesake
// in the table above):
// - Giant Volcano (Gaggle Specs, Mix Elixir); Lake Afar (Gone Pebble, Mix and Oren Berry);
//   Brine Cave (Gravelyrock, Mix Elixir, No-Slip Cap, Oren Berry); Zero Isle North, South,
//   East, West and Center, and Destiny Tower (Gravelyrock and Oren Berry, and the Mix Elixir
//   on all but Zero Isle North);
//   Mt. Mistral (No-Slip Cap, Mix Elixir, Oren Berry); Waterfall Cave (Mix Elixir, Oren
//   Berry; the Slip Seed's "onwards" starts there); Mt. Bristle (Via Seed, Mix Elixir, Oren
//   Berry); Bottomless Sea (Gone Pebble and Wander Gummi on its B48-49F, line 143; Mix
//   Elixir, Oren Berry).
// - The other places on the Gravelyrock, Mix Elixir and Oren Berry lists: Drenched Bluff,
//   Crevice Cave, Marine Resort, Shimmer Desert, Blizzard Island, Happy Outlook, Shimmer
//   Hill, Lost Wilderness, Midnight Forest, Mt. Avalanche, Sky Stairway, Oblivion Forest,
//   Treacherous Waters, Southeastern Islands and Inferno Cave, and Apple Woods, Amp Plains,
//   Crystal Cave, Crystal Crossing and Lush Prairie, which are namesakes of ours the plan's
//   table leaves out.
// - The Mix Elixir is on Temporal Tower's main-story list only, so it is on
//   `temporal-tower` and not `future-temporal-tower`.
// - The Y-Ray Specs lie on no floor here: Bulbapedia names only a Kecleon shop (Zero Isle
//   South) for them, and they are sold on deep dungeon stalls instead
//   (`BALANCE.stallMinDungeonLevel`).
//
// It lives in shared/ because `shared/lib/items/floor-loot-pool.ts` reads it.

/** One lookalike on one namesake dungeon's floor range. */
export interface LookalikeLootRow {
    /** A `DUNGEON_REGISTRY` id. */
    readonly dungeonId: string;
    /** An `ITEM_REGISTRY` lookalike id. */
    readonly itemId: string;
    /** First floor of the range, on our floor count (1-based, inclusive). */
    readonly fromFloor: number;
    /** Last floor of the range, on our floor count (inclusive). */
    readonly toFloor: number;
}

/** Every lookalike row, by dungeon in registry order, each dungeon's items by id. */
export const LOOKALIKE_LOOT: readonly LookalikeLootRow[] = [
    // D10 (10F) <- EoS Surrounded Sea (P)
    { dungeonId: 'surrounded-sea', itemId: 'dough_seed', fromFloor: 1, toFloor: 10 },
    { dungeonId: 'surrounded-sea', itemId: 'dropeye_seed', fromFloor: 1, toFloor: 10 },
    { dungeonId: 'surrounded-sea', itemId: 'gone_pebble', fromFloor: 1, toFloor: 10 },
    { dungeonId: 'surrounded-sea', itemId: 'gravelyrock', fromFloor: 1, toFloor: 10 },
    { dungeonId: 'surrounded-sea', itemId: 'mix_elixir', fromFloor: 1, toFloor: 10 },
    { dungeonId: 'surrounded-sea', itemId: 'no_slip_cap', fromFloor: 1, toFloor: 10 },
    { dungeonId: 'surrounded-sea', itemId: 'oren_berry', fromFloor: 1, toFloor: 10 },
    { dungeonId: 'surrounded-sea', itemId: 'reviser_seed', fromFloor: 1, toFloor: 10 },
    { dungeonId: 'surrounded-sea', itemId: 'slip_seed', fromFloor: 1, toFloor: 10 },
    { dungeonId: 'surrounded-sea', itemId: 'wander_gummi', fromFloor: 1, toFloor: 10 },
    // D13 (8F) <- EoS Aegis Cave (P)
    { dungeonId: 'aegis-cave-rock', itemId: 'dropeye_seed', fromFloor: 1, toFloor: 8 },
    { dungeonId: 'aegis-cave-rock', itemId: 'gravelyrock', fromFloor: 1, toFloor: 8 },
    { dungeonId: 'aegis-cave-rock', itemId: 'reviser_seed', fromFloor: 1, toFloor: 8 },
    { dungeonId: 'aegis-cave-rock', itemId: 'slip_seed', fromFloor: 1, toFloor: 8 },
    { dungeonId: 'aegis-cave-rock', itemId: 'wander_gummi', fromFloor: 1, toFloor: 8 },
    // D14 (9F) <- EoS Aegis Cave (P)
    { dungeonId: 'aegis-cave-ice', itemId: 'dropeye_seed', fromFloor: 1, toFloor: 9 },
    { dungeonId: 'aegis-cave-ice', itemId: 'gravelyrock', fromFloor: 1, toFloor: 9 },
    { dungeonId: 'aegis-cave-ice', itemId: 'reviser_seed', fromFloor: 1, toFloor: 9 },
    { dungeonId: 'aegis-cave-ice', itemId: 'slip_seed', fromFloor: 1, toFloor: 9 },
    { dungeonId: 'aegis-cave-ice', itemId: 'wander_gummi', fromFloor: 1, toFloor: 9 },
    // D15 (10F) <- EoS Aegis Cave (P)
    { dungeonId: 'aegis-cave-steel', itemId: 'dropeye_seed', fromFloor: 1, toFloor: 10 },
    { dungeonId: 'aegis-cave-steel', itemId: 'gravelyrock', fromFloor: 1, toFloor: 10 },
    { dungeonId: 'aegis-cave-steel', itemId: 'reviser_seed', fromFloor: 1, toFloor: 10 },
    { dungeonId: 'aegis-cave-steel', itemId: 'slip_seed', fromFloor: 1, toFloor: 10 },
    { dungeonId: 'aegis-cave-steel', itemId: 'wander_gummi', fromFloor: 1, toFloor: 10 },
    // D26 (23F) <- EoS Temporal Tower (S2)
    { dungeonId: 'temporal-tower', itemId: 'dough_seed', fromFloor: 1, toFloor: 23 },
    { dungeonId: 'temporal-tower', itemId: 'gravelyrock', fromFloor: 1, toFloor: 23 },
    { dungeonId: 'temporal-tower', itemId: 'mix_elixir', fromFloor: 1, toFloor: 23 },
    { dungeonId: 'temporal-tower', itemId: 'oren_berry', fromFloor: 1, toFloor: 23 },
    { dungeonId: 'temporal-tower', itemId: 'reviser_seed', fromFloor: 1, toFloor: 23 },
    { dungeonId: 'temporal-tower', itemId: 'slip_seed', fromFloor: 1, toFloor: 23 },
    // D27 (23F) <- EoS Spacial Rift (P)
    { dungeonId: 'spacial-rift', itemId: 'dough_seed', fromFloor: 1, toFloor: 23 },
    { dungeonId: 'spacial-rift', itemId: 'dropeye_seed', fromFloor: 1, toFloor: 23 },
    { dungeonId: 'spacial-rift', itemId: 'gravelyrock', fromFloor: 1, toFloor: 23 },
    { dungeonId: 'spacial-rift', itemId: 'mix_elixir', fromFloor: 1, toFloor: 23 },
    { dungeonId: 'spacial-rift', itemId: 'no_slip_cap', fromFloor: 1, toFloor: 23 },
    { dungeonId: 'spacial-rift', itemId: 'oren_berry', fromFloor: 1, toFloor: 23 },
    { dungeonId: 'spacial-rift', itemId: 'reviser_seed', fromFloor: 1, toFloor: 23 },
    { dungeonId: 'spacial-rift', itemId: 'slip_seed', fromFloor: 1, toFloor: 23 },
    { dungeonId: 'spacial-rift', itemId: 'wander_gummi', fromFloor: 1, toFloor: 23 },
    // D29 (22F) <- EoS Concealed Ruins (P)
    { dungeonId: 'concealed-ruins', itemId: 'dough_seed', fromFloor: 1, toFloor: 21 },
    { dungeonId: 'concealed-ruins', itemId: 'dropeye_seed', fromFloor: 1, toFloor: 21 },
    { dungeonId: 'concealed-ruins', itemId: 'gone_pebble', fromFloor: 1, toFloor: 21 },
    { dungeonId: 'concealed-ruins', itemId: 'gone_pebble', fromFloor: 21, toFloor: 22 },
    { dungeonId: 'concealed-ruins', itemId: 'mix_elixir', fromFloor: 1, toFloor: 21 },
    { dungeonId: 'concealed-ruins', itemId: 'no_slip_cap', fromFloor: 1, toFloor: 21 },
    { dungeonId: 'concealed-ruins', itemId: 'oren_berry', fromFloor: 1, toFloor: 21 },
    { dungeonId: 'concealed-ruins', itemId: 'reviser_seed', fromFloor: 1, toFloor: 21 },
    { dungeonId: 'concealed-ruins', itemId: 'slip_seed', fromFloor: 1, toFloor: 21 },
    { dungeonId: 'concealed-ruins', itemId: 'wander_gummi', fromFloor: 1, toFloor: 21 },
    { dungeonId: 'concealed-ruins', itemId: 'wander_gummi', fromFloor: 21, toFloor: 22 },
    // D30 (24F) <- EoS World Abyss (P)
    { dungeonId: 'world-abyss', itemId: 'dough_seed', fromFloor: 1, toFloor: 24 },
    { dungeonId: 'world-abyss', itemId: 'dropeye_seed', fromFloor: 1, toFloor: 24 },
    { dungeonId: 'world-abyss', itemId: 'gone_pebble', fromFloor: 1, toFloor: 24 },
    { dungeonId: 'world-abyss', itemId: 'mix_elixir', fromFloor: 1, toFloor: 24 },
    { dungeonId: 'world-abyss', itemId: 'oren_berry', fromFloor: 1, toFloor: 24 },
    { dungeonId: 'world-abyss', itemId: 'reviser_seed', fromFloor: 1, toFloor: 24 },
    { dungeonId: 'world-abyss', itemId: 'slip_seed', fromFloor: 1, toFloor: 24 },
    { dungeonId: 'world-abyss', itemId: 'via_seed', fromFloor: 1, toFloor: 24 },
    { dungeonId: 'world-abyss', itemId: 'wander_gummi', fromFloor: 1, toFloor: 24 },
    // D31 (17F) <- EoS The Nightmare (P)
    { dungeonId: 'the-nightmare', itemId: 'dough_seed', fromFloor: 1, toFloor: 17 },
    { dungeonId: 'the-nightmare', itemId: 'dropeye_seed', fromFloor: 1, toFloor: 17 },
    { dungeonId: 'the-nightmare', itemId: 'gone_pebble', fromFloor: 1, toFloor: 17 },
    { dungeonId: 'the-nightmare', itemId: 'mix_elixir', fromFloor: 1, toFloor: 17 },
    { dungeonId: 'the-nightmare', itemId: 'oren_berry', fromFloor: 1, toFloor: 17 },
    { dungeonId: 'the-nightmare', itemId: 'reviser_seed', fromFloor: 1, toFloor: 17 },
    { dungeonId: 'the-nightmare', itemId: 'slip_seed', fromFloor: 1, toFloor: 17 },
    { dungeonId: 'the-nightmare', itemId: 'wander_gummi', fromFloor: 1, toFloor: 17 },
    // D32 (12F) <- EoS Miracle Sea (P)
    { dungeonId: 'miracle-sea', itemId: 'dough_seed', fromFloor: 1, toFloor: 12 },
    { dungeonId: 'miracle-sea', itemId: 'dropeye_seed', fromFloor: 1, toFloor: 12 },
    { dungeonId: 'miracle-sea', itemId: 'gone_pebble', fromFloor: 1, toFloor: 12 },
    { dungeonId: 'miracle-sea', itemId: 'gravelyrock', fromFloor: 1, toFloor: 12 },
    { dungeonId: 'miracle-sea', itemId: 'mix_elixir', fromFloor: 1, toFloor: 12 },
    { dungeonId: 'miracle-sea', itemId: 'no_slip_cap', fromFloor: 1, toFloor: 12 },
    { dungeonId: 'miracle-sea', itemId: 'oren_berry', fromFloor: 1, toFloor: 12 },
    { dungeonId: 'miracle-sea', itemId: 'reviser_seed', fromFloor: 1, toFloor: 12 },
    { dungeonId: 'miracle-sea', itemId: 'slip_seed', fromFloor: 1, toFloor: 12 },
    { dungeonId: 'miracle-sea', itemId: 'wander_gummi', fromFloor: 1, toFloor: 12 },
    // D34 (26F) <- EoS Dark Crater (P)
    { dungeonId: 'dark-crater', itemId: 'dough_seed', fromFloor: 1, toFloor: 26 },
    { dungeonId: 'dark-crater', itemId: 'dropeye_seed', fromFloor: 1, toFloor: 26 },
    { dungeonId: 'dark-crater', itemId: 'gone_pebble', fromFloor: 1, toFloor: 26 },
    { dungeonId: 'dark-crater', itemId: 'gravelyrock', fromFloor: 1, toFloor: 26 },
    { dungeonId: 'dark-crater', itemId: 'mix_elixir', fromFloor: 1, toFloor: 26 },
    { dungeonId: 'dark-crater', itemId: 'oren_berry', fromFloor: 1, toFloor: 26 },
    { dungeonId: 'dark-crater', itemId: 'reviser_seed', fromFloor: 1, toFloor: 26 },
    { dungeonId: 'dark-crater', itemId: 'slip_seed', fromFloor: 1, toFloor: 26 },
    { dungeonId: 'dark-crater', itemId: 'wander_gummi', fromFloor: 1, toFloor: 26 },
    // D35 (25F) <- EoS Sky Peak (P)
    { dungeonId: 'sky-peak-summit', itemId: 'dough_seed', fromFloor: 1, toFloor: 25 },
    { dungeonId: 'sky-peak-summit', itemId: 'dropeye_seed', fromFloor: 1, toFloor: 25 },
    { dungeonId: 'sky-peak-summit', itemId: 'gaggle_specs', fromFloor: 1, toFloor: 25 },
    { dungeonId: 'sky-peak-summit', itemId: 'gravelyrock', fromFloor: 1, toFloor: 25 },
    { dungeonId: 'sky-peak-summit', itemId: 'mix_elixir', fromFloor: 1, toFloor: 25 },
    { dungeonId: 'sky-peak-summit', itemId: 'oren_berry', fromFloor: 1, toFloor: 25 },
    { dungeonId: 'sky-peak-summit', itemId: 'reviser_seed', fromFloor: 1, toFloor: 25 },
    { dungeonId: 'sky-peak-summit', itemId: 'slip_seed', fromFloor: 1, toFloor: 25 },
    { dungeonId: 'sky-peak-summit', itemId: 'wander_gummi', fromFloor: 1, toFloor: 25 },
    // D36 (23F) <- EoS Hidden Land (S2)
    { dungeonId: 'hidden-land', itemId: 'dough_seed', fromFloor: 1, toFloor: 23 },
    { dungeonId: 'hidden-land', itemId: 'gravelyrock', fromFloor: 1, toFloor: 23 },
    { dungeonId: 'hidden-land', itemId: 'mix_elixir', fromFloor: 1, toFloor: 23 },
    { dungeonId: 'hidden-land', itemId: 'oren_berry', fromFloor: 1, toFloor: 23 },
    { dungeonId: 'hidden-land', itemId: 'reviser_seed', fromFloor: 1, toFloor: 23 },
    { dungeonId: 'hidden-land', itemId: 'slip_seed', fromFloor: 1, toFloor: 23 },
    // D41 (25F) <- EoS Sky Peak (P)
    { dungeonId: 'sky-peak-pass', itemId: 'dough_seed', fromFloor: 1, toFloor: 25 },
    { dungeonId: 'sky-peak-pass', itemId: 'dropeye_seed', fromFloor: 1, toFloor: 25 },
    { dungeonId: 'sky-peak-pass', itemId: 'gaggle_specs', fromFloor: 1, toFloor: 25 },
    { dungeonId: 'sky-peak-pass', itemId: 'gravelyrock', fromFloor: 1, toFloor: 25 },
    { dungeonId: 'sky-peak-pass', itemId: 'mix_elixir', fromFloor: 1, toFloor: 25 },
    { dungeonId: 'sky-peak-pass', itemId: 'oren_berry', fromFloor: 1, toFloor: 25 },
    { dungeonId: 'sky-peak-pass', itemId: 'reviser_seed', fromFloor: 1, toFloor: 25 },
    { dungeonId: 'sky-peak-pass', itemId: 'slip_seed', fromFloor: 1, toFloor: 25 },
    { dungeonId: 'sky-peak-pass', itemId: 'wander_gummi', fromFloor: 1, toFloor: 25 },
    // D48 (22F) <- EoS Mystifying Forest (P)
    { dungeonId: 'mystifying-forest', itemId: 'dough_seed', fromFloor: 1, toFloor: 22 },
    { dungeonId: 'mystifying-forest', itemId: 'dropeye_seed', fromFloor: 1, toFloor: 22 },
    { dungeonId: 'mystifying-forest', itemId: 'gone_pebble', fromFloor: 1, toFloor: 22 },
    { dungeonId: 'mystifying-forest', itemId: 'gravelyrock', fromFloor: 1, toFloor: 22 },
    { dungeonId: 'mystifying-forest', itemId: 'mix_elixir', fromFloor: 1, toFloor: 22 },
    { dungeonId: 'mystifying-forest', itemId: 'oren_berry', fromFloor: 1, toFloor: 22 },
    { dungeonId: 'mystifying-forest', itemId: 'reviser_seed', fromFloor: 1, toFloor: 22 },
    { dungeonId: 'mystifying-forest', itemId: 'slip_seed', fromFloor: 1, toFloor: 22 },
    { dungeonId: 'mystifying-forest', itemId: 'wander_gummi', fromFloor: 1, toFloor: 22 },
    // D55 (28F) <- EoS Steam Cave (S1)
    { dungeonId: 'steam-cave', itemId: 'mix_elixir', fromFloor: 1, toFloor: 28 },
    { dungeonId: 'steam-cave', itemId: 'oren_berry', fromFloor: 1, toFloor: 28 },
    { dungeonId: 'steam-cave', itemId: 'reviser_seed', fromFloor: 1, toFloor: 28 },
    { dungeonId: 'steam-cave', itemId: 'slip_seed', fromFloor: 1, toFloor: 28 },
    { dungeonId: 'steam-cave', itemId: 'via_seed', fromFloor: 1, toFloor: 28 },
    // D60 (34F) <- EoS Sky Peak (P)
    { dungeonId: 'sky-peak-7th-pass', itemId: 'dough_seed', fromFloor: 1, toFloor: 34 },
    { dungeonId: 'sky-peak-7th-pass', itemId: 'dropeye_seed', fromFloor: 1, toFloor: 34 },
    { dungeonId: 'sky-peak-7th-pass', itemId: 'gaggle_specs', fromFloor: 1, toFloor: 34 },
    { dungeonId: 'sky-peak-7th-pass', itemId: 'gravelyrock', fromFloor: 1, toFloor: 34 },
    { dungeonId: 'sky-peak-7th-pass', itemId: 'mix_elixir', fromFloor: 1, toFloor: 34 },
    { dungeonId: 'sky-peak-7th-pass', itemId: 'oren_berry', fromFloor: 1, toFloor: 34 },
    { dungeonId: 'sky-peak-7th-pass', itemId: 'reviser_seed', fromFloor: 1, toFloor: 34 },
    { dungeonId: 'sky-peak-7th-pass', itemId: 'slip_seed', fromFloor: 1, toFloor: 34 },
    { dungeonId: 'sky-peak-7th-pass', itemId: 'wander_gummi', fromFloor: 1, toFloor: 34 },
    // D66 (32F) <- EoS Mystery Jungle (P)
    { dungeonId: 'mystery-jungle', itemId: 'dough_seed', fromFloor: 1, toFloor: 32 },
    { dungeonId: 'mystery-jungle', itemId: 'dropeye_seed', fromFloor: 1, toFloor: 32 },
    { dungeonId: 'mystery-jungle', itemId: 'gone_pebble', fromFloor: 1, toFloor: 32 },
    { dungeonId: 'mystery-jungle', itemId: 'mix_elixir', fromFloor: 1, toFloor: 32 },
    { dungeonId: 'mystery-jungle', itemId: 'oren_berry', fromFloor: 1, toFloor: 32 },
    { dungeonId: 'mystery-jungle', itemId: 'reviser_seed', fromFloor: 1, toFloor: 32 },
    { dungeonId: 'mystery-jungle', itemId: 'slip_seed', fromFloor: 1, toFloor: 32 },
    { dungeonId: 'mystery-jungle', itemId: 'wander_gummi', fromFloor: 1, toFloor: 32 },
    // D71 (41F) <- EoS Dark Hill (S2)
    { dungeonId: 'dark-hill', itemId: 'gravelyrock', fromFloor: 1, toFloor: 41 },
    { dungeonId: 'dark-hill', itemId: 'mix_elixir', fromFloor: 1, toFloor: 41 },
    { dungeonId: 'dark-hill', itemId: 'oren_berry', fromFloor: 1, toFloor: 41 },
    { dungeonId: 'dark-hill', itemId: 'reviser_seed', fromFloor: 1, toFloor: 41 },
    { dungeonId: 'dark-hill', itemId: 'slip_seed', fromFloor: 1, toFloor: 41 },
    // D74 (43F) <- EoS Chasm Cave (S2)
    { dungeonId: 'chasm-cave', itemId: 'gravelyrock', fromFloor: 1, toFloor: 43 },
    { dungeonId: 'chasm-cave', itemId: 'mix_elixir', fromFloor: 1, toFloor: 43 },
    { dungeonId: 'chasm-cave', itemId: 'oren_berry', fromFloor: 1, toFloor: 43 },
    { dungeonId: 'chasm-cave', itemId: 'reviser_seed', fromFloor: 1, toFloor: 43 },
    { dungeonId: 'chasm-cave', itemId: 'slip_seed', fromFloor: 1, toFloor: 43 },
    // D75 (45F) <- EoS Chasm Cave (S2)
    { dungeonId: 'chasm-cave-depths', itemId: 'gravelyrock', fromFloor: 1, toFloor: 45 },
    { dungeonId: 'chasm-cave-depths', itemId: 'mix_elixir', fromFloor: 1, toFloor: 45 },
    { dungeonId: 'chasm-cave-depths', itemId: 'oren_berry', fromFloor: 1, toFloor: 45 },
    { dungeonId: 'chasm-cave-depths', itemId: 'reviser_seed', fromFloor: 1, toFloor: 45 },
    { dungeonId: 'chasm-cave-depths', itemId: 'slip_seed', fromFloor: 1, toFloor: 45 },
    // D77 (46F) <- EoS Dark Hill (S2)
    { dungeonId: 'dark-hill-summit', itemId: 'gravelyrock', fromFloor: 1, toFloor: 46 },
    { dungeonId: 'dark-hill-summit', itemId: 'mix_elixir', fromFloor: 1, toFloor: 46 },
    { dungeonId: 'dark-hill-summit', itemId: 'oren_berry', fromFloor: 1, toFloor: 46 },
    { dungeonId: 'dark-hill-summit', itemId: 'reviser_seed', fromFloor: 1, toFloor: 46 },
    { dungeonId: 'dark-hill-summit', itemId: 'slip_seed', fromFloor: 1, toFloor: 46 },
    // D84 (40F) <- EoS Mt. Travail (P)
    { dungeonId: 'mt-travail', itemId: 'dough_seed', fromFloor: 1, toFloor: 40 },
    { dungeonId: 'mt-travail', itemId: 'dropeye_seed', fromFloor: 1, toFloor: 40 },
    { dungeonId: 'mt-travail', itemId: 'mix_elixir', fromFloor: 1, toFloor: 40 },
    { dungeonId: 'mt-travail', itemId: 'oren_berry', fromFloor: 1, toFloor: 40 },
    { dungeonId: 'mt-travail', itemId: 'reviser_seed', fromFloor: 1, toFloor: 40 },
    { dungeonId: 'mt-travail', itemId: 'slip_seed', fromFloor: 1, toFloor: 40 },
    { dungeonId: 'mt-travail', itemId: 'via_seed', fromFloor: 1, toFloor: 40 },
    { dungeonId: 'mt-travail', itemId: 'wander_gummi', fromFloor: 1, toFloor: 40 },
    // D98 (72F) <- EoS Temporal Tower (S2)
    { dungeonId: 'future-temporal-tower', itemId: 'dough_seed', fromFloor: 1, toFloor: 72 },
    { dungeonId: 'future-temporal-tower', itemId: 'gravelyrock', fromFloor: 1, toFloor: 72 },
    { dungeonId: 'future-temporal-tower', itemId: 'oren_berry', fromFloor: 1, toFloor: 72 },
    { dungeonId: 'future-temporal-tower', itemId: 'reviser_seed', fromFloor: 1, toFloor: 72 },
    { dungeonId: 'future-temporal-tower', itemId: 'slip_seed', fromFloor: 1, toFloor: 72 },
];
