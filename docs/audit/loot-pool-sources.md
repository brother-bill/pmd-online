# Loot pool sources: where per-dungeon item tables could come from (phase 1 audit)

Status: **report only, no loot code changed.** Written 2026-12-09 for the
player request "dungeon-specific loot pools (themes, level groups)" (sorbon
and bloodpoison1999, Discord pull 2026-12-08). The owner approved the request
on 2026-12-09, provided this verification comes first. **The owner chose
option A the same day (§7). Phase 2 waits for the operator's EoS
summary.** Coordinate with #6022 (food supply), which reads the same code
(§5).

The four questions the owner asked, answered in order:

1. Which source holds the original per-dungeon item tables, and how far to
   trust each one (§1).
2. How floor items are chosen today, and whether every dungeon shares one
   pool (§2). **It does: one pool, everywhere.**
3. A mapping from Explorers of Sky dungeons onto our 104, by theme and
   level band, flagging where the order differs (§3).
4. Golden Seed, Joy Seed and food rates per band, today (§4).

## TL;DR

- **The players are right on both counts.** Every floor of every dungeon
  draws from the one `FLOOR_LOOT_POOL` (491 entries). An item tile is a
  Golden Seed 0.32% of the time in Tiny Woods and in Silent Chasm alike
  (2.6% a Tiny Woods run). It is an apple 4.77% of the time on Mt. Steel
  just as in Apple Woods. Only the NUMBER of items scales, with dungeon
  level.
- **No checkout we pin holds Explorers of Sky item tables.** The asset
  pipeline pins PMDODump and SpriteCollab (graphics, sound, ground maps).
  pmdsky-debug is credited, not pinned, and holds type definitions only. The
  authoritative tables are in the ROM's `BALANCE/mappa_s.bin`, which
  SkyTemple reads and this repository cannot carry.
- **Copying EoS tables per dungeon would put the wrong loot at the wrong
  depth.** Our order is National Dex boss order. Apple Woods, Side Path,
  Rock Path, Forest Path and Mt. Horn are early-story EoS dungeons, and here
  they are D85 to D101. Surrounded Sea is EoS post-game, and here it is D10.
  Only 39 of our 104 names match an EoS dungeon exactly, and about 64 are
  Rescue Team (GBA) names or our own.
- **Recommendation:** author our own tables as **theme × level band**. The
  theme comes from each dungeon's existing `themeTags`, and the band from
  our dungeon level, never from EoS's position. Use EoS only as a flavor
  reference where we share a name. Details and the open choices are in §6.

## §1 Sources for the original per-dungeon item tables

| # | Source | What it holds | Where, exactly | Trust | Complete? | Usable here? |
|---|---|---|---|---|---|---|
| 1 | **EoS ROM, `BALANCE/mappa_s.bin`** | The real per-floor lists. Each floor references six item lists (`floor_items`, `shop_items`, `monster_house_items`, `buried_items`, `unk_items1`, `unk_items2`). Each list holds `categories: {category: weight}` and `items: {item: weight}`, where a weight is a number up to `MAX_WEIGHT` or `GUARANTEED = 0xFFFF` | Inside a retail ROM. The reader is SkyTemple's [`skytemple_files/dungeon_data/mappa_bin/protocol.py`](https://github.com/SkyTemple/skytemple-files/blob/master/skytemple_files/dungeon_data/mappa_bin/protocol.py) (`MappaFloorProtocol`, `MappaItemListProtocol`) | **Authoritative** (it is the game) | Complete: every EoS dungeon, every floor, every list | **Not in any checkout.** It needs a user-supplied ROM, and the repository cannot carry the ROM or a dump of it. skytemple-files is GPL-3.0 Python, so a generator would read a local dump the way `docs/faq/` is read (the output facts committed, the source never) |
| 2 | **pmdsky-debug** (UsernameFodder) | Reverse-engineering notes: struct and function definitions. `dungeon_mode.h` has `spawn_flags.f_item`, `entity_table_hdr.item_ptrs[64]` and the tile flags, **but no data tables** | Credited in `THIRD_PARTY_NOTICES.md:36` and cited in code comments. **Not pinned**: `public/asset-attribution/versions.lock.json` pins only PMDODump and SpriteCollab | High, for semantics | Not a data source | Only for what a mappa field means |
| 3 | **PMDODump** (audinowho) | Graphics, sound and ground maps ripped or converted for PMD: Origins (DumpAsset, RawAsset), the PMDC engine, and `DataGenerator`, which builds **PMDO's own** zones in code | Pinned in `public/asset-attribution/versions.lock.json`: PMDODump `6fdf9e260298479a67841440d9a502e2cfe7a8b8` (2025-08-23, marked dirty), DumpAsset `7e04e2aefb582c0936bd1fdaa3d4995b829edf40`, PMDC `86fff8a27c6b8e6a297774c9eacd4de23e78eff2`, RawAsset `7ab5fafdaf3e8355a10f3c010b6378eb7ac45925`. The checkout is in the operator's pmd-asset-tools setup (`docs/asset-pipeline.md`), not on the fleet box | High, for PMDO | No EoS item tables. PMDO's dungeons are its own design, with its own spawns | No. The tables would be PMDO's, not EoS's |
| 4 | **dungeon-eos** (SkyTemple) | The floor generator our `shared/lib/floor-generator/` was ported from. It takes an `item_density` count, never an item list | `THIRD_PARTY_NOTICES.md:37` | High | Layout only | No (it says how many, never which) |
| 5 | **OgreGunner's EoS Dungeon FAQ** v1.085 (GameFAQs 58190) | Per-dungeon item lists by floor range, which the guide says were extracted from the game. Rates are not confirmed (see the right-hand column) | `docs/faq/dungeon.txt`, already listed in `docs/faq/README.md` as cited-only. It is gitignored and **not on this box** (only the README is), so its coverage was not checked first-hand | Medium-high: transcribed from game data, by the author whose `dungeon-pokemon.txt` already feeds `generate:spawn-tables` | Expected to cover every EoS dungeon. Unverified whether it gives weights or only names | **Yes, as the phase 2 reference**, under the README's rule (facts kept, wording never). It needs a local copy |
| 6 | **Bulbapedia, Mystery Dungeon Wiki** | Bulbapedia has per-floor ground-item tables for some EoS dungeons (Zero Isle East: names and floor ranges, no weights). The Mystery Dungeon Wiki's [EoS items project](https://mysterydungeonwiki.com/wiki/Mystery_Dungeon_Franchise_Wiki:Projects_(Explorers_of_Sky_Items)) says ground, Kecleon, Monster House, secret-room and buried spawns "have been added" to the item pages. The project is unfinished, and its Tiny Woods page has no EoS data | Web | Medium (community-edited, sometimes datamined) | Partial, and mostly names only | Cross-check only |
| 7 | **Super / Gates to Infinity data** | 3DS games with different dungeon lists | No checkout and no pinned dump | Unknown | None of our 104 names come from these games | **No** |
| 8 | **Red/Blue Rescue Team (GBA)** | The game most of our 64 other names come from (Tiny Woods, Mt. Steel, Silent Chasm and so on). Data Crystal maps an "Items Found" table at ROM `0x04C5128`–`0x04CB56B` with a pointer table, and the [pret/pmd-red](https://github.com/pret/pmd-red) decompilation covers it | Not pinned | High if dumped | Unknown | Only if the owner wants R/B fidelity for those rows (not recommended, §6) |

**Bottom line for §1.** Only source 1 is authoritative, and it is out of
reach of the repository by design. Source 5 is the practical reference and
fits the way the repository already uses EoS data. Before phase 2 trusts
it, the operator can spot-check it against a SkyTemple dump of a few floors
(`floor_items` for Apple Woods B1F and Mt. Travail B10F, say) on their own
machine.

## §2 How floor items are chosen today

### The draw

| Step | File, function | Rule |
|---|---|---|
| How many item tiles | `shared/lib/floor-generator/dungeon.ts:4825` (the PIGO port) | `max(RandRange(d−2, d+2), 1) + 1`, with RandRange's top exclusive (`random.ts:108`): a mean of 2.75 / 3.5 / 4.5 / 5.5 tiles for density 2 / 3 / 4 / 5 |
| Density | `getFloorItemDensity(dl)` (`balance.config.ts:8451`), `BALANCE.floorItemDensityByDL` (`balance.config.ts:3351`) | DL ≤ 5 → 2, ≤ 14 → 3, ≤ 30 → 4, else 5. Read by `floorGenerationProfile` (`floor-generation-profile.ts:41`) |
| What each tile is | `DungeonStateManager.rollFloorItem` (`features/dungeon/lib/dungeon-state.ts:280`) | `rng() < BALANCE.moneyPileChance` (0.22) → a Poké pile. Otherwise `FLOOR_LOOT_POOL[floor(rng() × length)]` |
| The pool | `FLOOR_LOOT_POOL` (`shared/config/item-registry.ts:1324`) | Every `ITEM_REGISTRY` row with `floorLoot: true`, repeated `floorLootEntries(item)` times: `round(max(1, lootWeight ?? shopWeight) × 2)` (`BALANCE.reviverSeedSupply.floorLootPoolResolution`). **491 entries, 84 items** |
| Rescue or resume visit | `rerollFloorItems` (`dungeon-state.ts:298`) | The same tiles, rolled again from the same pool on a salted stream |

**Every dungeon shares the one pool.** `rollFloorItem` takes no dungeon, no
dungeon level and no floor. The same draw serves Monster House items (the
generator flags their tiles with `f_item`), the sealed chamber's strewn items
(`BALANCE.sealedChamberItems`), the Pit, raids and story runs.

### The pool's weights (live config, 2026-12-09)

Shares are of the 491 entries. Multiply by 0.78 for the odds per item tile.

| Entries each | Share each | Items |
|---|---|---|
| 20 | 4.07% | Apple, Oran Berry |
| 16 | 3.26% | Gravelerock, Geo Pebble |
| 12 | 2.44% | Pecha, Cheri, Chesto, Rawst and Aspear Berries; Blast Seed, Sleep Seed; Elixir |
| 10 | 2.04% | Sitrus, Leppa; Stun, Heal, Blinker and Totter Seeds; Escape Orb; Iron Thorn |
| 8 | 1.63% | Big Apple; Warp and Eyedrop Seeds; Petrify Orb, Luminous Orb |
| 6 | 1.22% | Lum Berry; Quick Seed; Wonder, Totter, Warp, Cleanse and Slumber Orbs; Silver Spike |
| 4 | 0.81% | the 18 type Gummis; Violent and Vile Seeds; Max Elixir; All-Mach, Foe-Hold, Invisify and All-Protect Orbs; Link Box; Golden Thorn |
| 3 | 0.61% | Reviver Seed |
| 2 | 0.41% | **Golden Seed, Joy Seed**, Life Seed, Doom Seed; Wonder Gummi, Nectar; Huge Apple, Grimy Food; Protein, Iron, Calcium, Zinc; Stamina Band; Key; the Nifty, Heavy, Dainty and Pretty Boxes; Crate, Barrel, Cushion, Candle (furniture) |

### What already varies by dungeon (none of it is the floor pool)

| Lever | Where | Varies by |
|---|---|---|
| How many items a floor has | `floorItemDensityByDL` | dungeon level (4 steps) |
| Buried items | `BURIED_LOOT_TABLE` (`buried-loot.config.ts`, its own 203-weight table), `buriedItemDensityFor` | the count only, and only on the two Buried Relic rows (`DungeonDef.buriedItemDensity`) |
| Kecleon shelf | `floorStallStock` / `layShopWares` (`floor-dressing.ts:50`) | dungeon level, plus `EVOLUTION_STALL_DUNGEONS` (`shops/evolution-stall.config.ts:50`): six dungeons sell an evolution band |
| Boss drop | `bossDropItem` (`shared/lib/rank/rank-engine.ts:108`) | three DL tiers (< 25, < 55, the rest); Joy Seed only in the last |
| First-clear item | `firstClearItem` (`rank-engine.ts:57`) | dungeon index ≤ 13 → Reviver Seed; DL < 35 Max Elixir, < 55 Protein, < 75 one Joy Seed, then two |
| Halfway feast | `DungeonDef.halfway.feast` | Apple Woods only (it fills the belly; it is not loot) |

### What a per-dungeon pool would have to change (for phase 2's scope)

- **The floor promise.** `FLOOR_LOOT_POOL` and its draw are on the
  `GENERATOR_VERSION` list (`dungeon-generator/generator-version.ts`, now
  14). A per-dungeon pool moves every seeded floor's items: a bump to 15, the
  `floor-purity.spec.ts` literals re-pinned, and every outstanding rescue code
  refused by name. Each pool change so far (v2, v4, v5, v6, v13 and v14) did the same.
- **The published odds.** `floorItemTileOdds` (`shared/lib/items/treasure-rates.ts`)
  assumes one pool, and the wiki's treasure page and the Luminous Spring's
  "where to find it" read it. `src/testing/treasure-sim/treasure-rates.spec.ts`
  runs the real draw against it. Both would take a dungeon (or a band).
- **Other readers of the one pool.** `src/testing/opening-sim/opening-run-sim.ts`,
  `src/testing/treasure-sim/treasure-floor-sim.ts`, the wiki's
  `lib/floor-generation.ts`, and `secret-bazaar.config.ts:140` (which filters
  on `floorLoot`).
- **Multiplayer.** The pool is chosen from the run's dungeon, which every
  peer already knows, so the floor stays deterministic for the party with no
  new wire field.

## §3 Mapping EoS dungeons onto our order

Our order is **National Dex boss order**, and the level is
`dungeonLevel(index) = 3 + round((index − 1) × 0.95)`, capped at 100
(`dungeon-registry.ts:377`). Only 39 rows match an EoS dungeon name exactly.
Those are the rows `generate:spawn-tables` already blends with EoS spawns,
by name (`scripts/generate-spawn-tables.ts:230`). About ten more are EoS
names written differently. The rest are Rescue Team (GBA) names or our own.

EoS positions below follow the EoS story order: **S1** is early story
(Beach Cave to Steam Cave), **S2** late story (Amp Plains to Temporal
Tower), **P** post-game, and **C** a Sky-only addition (Spinda's Café and
the special episodes). They are written from that order, not from source 5,
so phase 2 confirms them against `dungeon.txt`. ⚠ marks a row whose EoS
loot would land at the wrong depth here: an S1 row at D40 or later, or a
P/C row at D25 or earlier.

### The 39 exact namesakes

| Our # | Dungeon | Our DL | EoS position | Flag |
|---|---|---|---|---|
| 10 | Surrounded Sea | 12 | P | ⚠ post-game loot in Act 1 |
| 23 | Foggy Forest | 24 | S1 | |
| 24 | Quicksand Cave | 25 | S2 | |
| 25 | Crystal Crossing | 26 | S2 | |
| 26 | Temporal Tower | 27 | S2 (finale) | earlier here than in EoS |
| 27 | Spacial Rift | 28 | P | |
| 29 | Concealed Ruins | 30 | P | |
| 30 | World Abyss | 31 | P | |
| 31 | The Nightmare | 32 | P | |
| 32 | Miracle Sea | 32 | P | |
| 34 | Dark Crater | 34 | P | |
| 36 | Hidden Land | 36 | S2 | |
| 40 | Lush Prairie | 40 | P | |
| 42 | Amp Plains | 42 | S2 | |
| 45 | Northern Desert | 45 | S2 | |
| 46 | Vast Ice Mountain | 46 | C | |
| 47 | Craggy Coast | 47 | S1 | ⚠ |
| 48 | Mystifying Forest | 48 | P | |
| 50 | Treeshroud Forest | 50 | S2 | |
| 51 | Dark Wasteland | 51 | C | |
| 53 | Crystal Cave | 52 | S2 | |
| 55 | Steam Cave | 54 | S1 | ⚠ |
| 61 | Spacial Cliffs | 60 | C | |
| 65 | Southern Jungle | 64 | C | |
| 66 | Mystery Jungle | 65 | P | |
| 71 | Dark Hill | 70 | S2 | |
| 73 | Murky Forest | 71 | C | |
| 74 | Chasm Cave | 72 | S2 | |
| 83 | Barren Valley | 81 | C | |
| 84 | Mt. Travail | 82 | P | |
| 85 | Mt. Horn | 83 | S1 | ⚠ |
| 87 | Sealed Ruin | 85 | S2 | |
| 90 | Dusk Forest | 88 | S2 | |
| 91 | Apple Woods | 89 | S1 | ⚠ (its EoS table is beginner loot) |
| 92 | Tiny Meadow | 89 | P | |
| 93 | Deep Dusk Forest | 90 | S2 | |
| 99 | Rock Path | 96 | S1 | ⚠ |
| 100 | Side Path | 97 | S1 | ⚠ |
| 101 | Forest Path | 98 | S1 | ⚠ |

Near-namesakes, EoS dungeons the name matcher misses: Aegis Cave Rock, Ice
and Steel (13–15, EoS P), Far Amp Plains (44, EoS S2), Sky Peak Summit, Sky
Peak Pass and Sky Peak 7th Pass (35, 41, 60, EoS P), Deep Boulder Quarry
(80, EoS C) and Deep Limestone Cavern (97, EoS C). Chasm Cave Depths, Dark
Hill Summit, Mystery Jungle Depths, Treeshroud Thicket and Crystal Cave
Depths are our own deeper copies of EoS rows, on their parents' tilesets.

**Read across the table:** EoS difficulty and ours agree only loosely
between D23 and D55. Outside that range they invert. Eight early-story EoS
dungeons sit in our Acts 4 to 8, and one post-game sea sits in Act 1. A
faithful per-dungeon copy would hand Apple Woods' early-story Apples and
Oran Berries to a DL 89 team, and Surrounded Sea's post-game table to DL 12.

### Proposed mapping: theme from our tags, band from our level

**Theme.** A dungeon's loot theme is its **first `themeTag`**, a field every
row already has:

| Loot theme | Our tags | Rows | Flavor (the request's own examples) |
|---|---|---|---|
| Orchard | forest, jungle, grass, meadow | 20 | apples and berries up (the request's "forest = apples") |
| Highland | mountain, rock, steel, desert, sky | 23 | rocks and spikes up, apples well down (the request's "treeless alpine": Mt. Steel, Great Canyon, Sky Tower) |
| Cavern | cave, crystal, poison | 14 | seeds and orbs up, apples down |
| Shore | water, ice | 13 | berries (Oran, Rawst, Aspear) up |
| Heat | fire, electric | 12 | cure berries (Rawst, Cheri) and throwables up |
| Mystic | ruin, spooky, space | 22 | orbs and Wonder items up |

Where a row is an EoS namesake, that EoS table is the reference for its
theme's flavor (what kind of item), never for its band (how good).

**Band.** Four bands on the breakpoints the item density already uses, so
"how many" and "how good" step together:

| Band | DL | Dungeons | Golden Seed | Joy Seed |
|---|---|---|---|---|
| Beginner | ≤ 14 | D1–D13 | none on floors | none on floors |
| Middle | 15–40 | D14–D40 | none on floors | rare |
| Late | 41–69 | D41–D70 | rare | as today |
| Deep | 70+ | D71–D104 | as today or more ("special dungeons drop Joy/Golden Seeds by level") | as today or more |

These are proposals for the owner to set. No weight in the band table is
final.

## §4 Golden Seed, Joy Seed and food today, by band

Computed from the live config (the pool in §2, `moneyPileChance` 0.22, the
density table and the authored floor counts). The counts are regular floors
only: Monster House items and the sealed chamber's three strewn items come
from the same pool, so they only add to these numbers.

**Per item tile, the same in every dungeon:** Golden Seed 0.318%, Joy Seed
0.318%, apples (Apple, Big Apple, Huge Apple) 4.77%, Grimy Food 0.32%, Gummis
and Nectar 12.07% (each fills 20 belly in a dungeon). That is about 6 belly
per item tile.

| Act (dungeons) | DL | Item tiles a floor | Floors | Golden Seeds a run (mean; Joy the same) | Apples a floor | Apples a run (mean) | Belly a floor from loot |
|---|---|---|---|---|---|---|---|
| 1 (D1–10) | 3–12 | 2.75–3.5 | 3–10 | 0.07 | 0.16 | 1.0 | 16.5–21 |
| 2 (D11–25) | 13–26 | 3.5–4.5 | 8–24 | 0.20 | 0.21 | 3.0 | 21–27 |
| 3 (D26–40) | 27–40 | 4.5–5.5 | 12–26 | 0.34 | 0.25 | 5.1 | 27–33 |
| 4 (D41–55) | 41–54 | 5.5 | 20–28 | 0.44 | 0.26 | 6.6 | 33 |
| 5 (D56–70) | 55–69 | 5.5 | 30–40 | 0.59 | 0.26 | 8.8 | 33 |
| 6 (D71–85) | 70–83 | 5.5 | 40–52 | 0.79 | 0.26 | 11.8 | 33 |
| 7 (D86–95) | 84–92 | 5.5 | 52–62 | 0.99 | 0.26 | 14.9 | 33 |
| 8 (D96–104) | 93–100 | 5.5 | 64–98 | 1.37 | 0.26 | 20.6 | 33 |

Single rows: Tiny Woods (DL 3, 3 floors) gives at least one Golden Seed in
**2.6%** of runs and 0.39 apples a run. Mt. Blaze gives 5.4%, Aegis Cave:
Ice 12%, World Abyss 34%, Apple Woods 64% and Silent Chasm 82%.

**Why the request is right about Golden Seeds.** A Golden Seed is +5 levels
(`BALANCE.goldenSeedLevels`), and per FLOOR it is only 3× rarer in Tiny
Woods (0.87% a floor) than in Silent Chasm (1.75%). A three-floor beginner
run is minutes long and repeatable, so per minute of play the first dungeon
is a competitive Golden Seed farm, and its +5 is worth most at level 5.

**Non-floor sources, for the same picture:** a Joy Seed is a boss drop only
at DL ≥ 55 (1 in 4 on a first defeat, 1 in 3 on a revisit, which drops the
Reviver Seed entry). It is the first-clear item at DL 55–74 (one) and 75+
(two). The Golden Apple and Sitrus come mostly from walls (`BURIED_LOOT_TABLE`:
the Golden Apple 1 in 203, Sitrus 24 in 203). The free Kecleon food
delivery after a clear (#2279) is town stock, not floor loot.

## §5 Coordination with #6022 (food supply)

#6022 reads the same draw: `rollFloorItem`, `FLOOR_LOOT_POOL`'s food rows
(Apple 20, Big Apple 8, Huge Apple 2, Grimy Food 2, Gummis 4 each) and
`floorItemDensityByDL`. Two rules keep the lanes from colliding:

- **One owner for the pool's shape.** If #6022 retunes the food weights in
  the one pool before phase 2 lands, phase 2 starts from those weights. The
  theme tables then become multipliers on the base row (Orchard apples ×2,
  Highland apples ×0.25), not a second copy of the weights.
- **One generator bump.** Both changes move seeded floors. If they land
  within a release, they share one `GENERATOR_VERSION` bump and one
  `floor-purity.spec.ts` re-pin rather than invalidating rescue codes twice.

The band table also fixes a food floor in the Highland theme: fewer apples
there must not starve a team in a treeless dungeon. #6022's food target
(whatever belly a floor it settles on) is the floor the multipliers may not
go under. The phase 2 sim (`opening-run-sim.ts`) measures it.

## §6 Recommendation and the owner's choices

**Recommended (option A): theme × band, authored by us.**

- Six loot themes from the first `themeTag`, four bands on the density
  breakpoints (§3). Each (theme, band) pool is the base row's weight times a
  theme multiplier and a band multiplier, so the pool stays one table to
  tune, and treasure-rates and the wiki read the pool for a dungeon.
- Golden Seed out of floor loot below DL 41, Joy Seed below DL 15. They stay
  in boss drops and first clears as they are.
- EoS (source 5, spot-checked against a SkyTemple dump by the operator) is
  the flavor reference for the namesake rows, never the band.
- Cost: one generator bump (shared with #6022 if close), the
  treasure-rates and wiki readers, the sims.

**Option B: faithful EoS tables for the 39 namesakes, theme for the other 65.**
Not recommended. §3 shows that eight of those 39 sit far from their EoS
depth, and that a faithful copy needs the ROM dump at every regeneration.

**Option C: bands only, no themes.** The smallest change. It answers the
Golden Seed half of the request but not the apples half.

Open choices inside A, for the owner:

1. Six themes, or fewer (merge Heat into Cavern, say).
2. Whether Golden and Joy Seeds disappear below their bands or only become
   rarer.
3. Whether "special dungeons" (the request's word) means the Deep band, or a
   named list of dungeons with a bonus Joy/Golden row (the Buried Relics,
   Joyous Tower, Golden Chamber).

## §7 Owner decision

**2026-12-09, owner:** option A. Our own theme × level-band tables: six
themes from `themeTags`, four bands, Golden Seeds on floors from DL 41 up,
Joy Seeds from DL 15 up. Add **a sprinkle of faithful EoS touches**
wherever a dungeon shares an EoS name: that dungeon's signature items.

How the open choices in §6 resolve:

1. Six themes, as in §3.
2. Golden and Joy Seeds are **absent** from floor loot below their bands
   ("from DL 41 up", "from DL 15 up"), not just rarer. Boss drops and
   first-clear items are unchanged.
3. "Special dungeons": no separate named list. The Deep band and the EoS
   signature items cover it. The phase 2 pull request says so, so the owner
   can add a list in review.

**Where the EoS facts come from.** The operator extracts the real EoS
floor item lists from the owner's own ROM with SkyTemple, on their own
machine. What reaches this repository is a summary of facts only: item
names, weights and floor ranges, per dungeon. Never the ROM, and never a
dump. That summary replaces source 5 (§1) as the reference for the
namesake rows.

**Phase 2 starts only once that summary is attached to the ticket.** Its
plan, from §2 and §5:

- **Tables.** A `(theme, band)` pool built from the base row's weight times
  a theme multiplier and a band multiplier, in `balance.config.ts`. On a
  namesake row, a short list of signature items from the summary is added
  as extra weight. It is never a whole copied table, because the depth
  inversions in §3 still hold. The pool is chosen from the run's dungeon id
  and level, so every peer derives it with no new wire field.
- **Floors move once.** Bump `GENERATOR_VERSION` from 14 to 15, with a
  history entry. Re-pin the `floor-purity.spec.ts` literals in the same
  commit. Outstanding rescue codes are then refused by name, which the
  existing codec already does for an older version. A spec asserts that a
  v14 code gets that refusal. If #6022 lands close by, the two share the
  one bump.
- **Published odds.** `floorItemTileOdds` and `itemSources`
  (`treasure-rates.ts`) take a dungeon or band. The wiki's treasure page
  and the Luminous Spring read per band, and `treasure-rates.spec.ts` runs
  the real draw for each band.
- **The other readers.** `opening-run-sim.ts`, `treasure-floor-sim.ts`,
  the wiki's `lib/floor-generation.ts` and `secret-bazaar.config.ts`.
- **Food floor.** The Highland theme's apple multiplier may not take a
  floor's belly from loot below #6022's target. `opening-run-sim.ts`
  measures it.

## Sources

- [SkyTemple skytemple-files: mappa_bin protocol](https://github.com/SkyTemple/skytemple-files/blob/master/skytemple_files/dungeon_data/mappa_bin/protocol.py)
- [pmdsky-debug: dungeon_mode.h](https://github.com/UsernameFodder/pmdsky-debug/blob/master/headers/types/dungeon_mode/dungeon_mode.h)
- [PMDODump at the pinned commit](https://github.com/audinowho/PMDODump/tree/6fdf9e260298479a67841440d9a502e2cfe7a8b8)
- [Mystery Dungeon Wiki: Explorers of Sky items project](https://mysterydungeonwiki.com/wiki/Mystery_Dungeon_Franchise_Wiki:Projects_(Explorers_of_Sky_Items))
- [Bulbapedia: Zero Isle East](https://bulbapedia.bulbagarden.net/wiki/Zero_Isle_East)
- [Data Crystal: Red Rescue Team, Items Found pointer table](https://datacrystal.tcrf.net/wiki/Pok%C3%A9mon_Mystery_Dungeon:_Red_Rescue_Team:Dungeons_Floors_Data:Items_Found_Pointer_Table)
- [pret/pmd-red](https://github.com/pret/pmd-red)
- OgreGunner, EoS Dungeon FAQ (GameFAQs 58190), see `docs/faq/README.md`
