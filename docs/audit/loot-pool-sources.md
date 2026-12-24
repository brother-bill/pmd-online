# Loot pool sources: where per-dungeon item tables could come from (phase 1 audit)

Status: **report only, no loot code changed.** Written 2026-12-09 for the
player request "dungeon-specific loot pools (themes, level groups)" (sorbon
and bloodpoison1999, Discord pull 2026-12-08). The owner approved the request
on 2026-12-09, provided this verification comes first. **The owner chose
option A the same day (§7). The operator's EoS facts are on ticket #6021,
and the phase 2 plan built on them is §8.** Coordinate with #6022 (food
supply), which reads the same code (§5). Phase 2 is on `main` (generator
v16), and §9 (2026-12-16, #6643, generator v19) puts the lookalike items on
their Explorers of Sky dungeons' floors.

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
| 5 | **OgreGunner's EoS Dungeon FAQ** v1.085 (GameFAQs 58190) | Per-dungeon item lists by floor range, which the guide says were extracted from the game. Rates are not confirmed (see the right-hand column) | `docs/faq/dungeon.txt`, already listed in `docs/faq/README.md` as cited-only. It is gitignored and **not on this box** (only the README is), so its coverage was not checked first-hand | Medium-high: transcribed from game data, by the author whose `dungeon-pokemon.txt` already feeds `generate:spawn-tables` | Expected to cover every EoS dungeon. Unverified whether it gives weights or only names | **Yes, as the reference for per-dungeon tables**, under the README's rule (facts kept, wording never). It needs a local copy. §7 replaced it with the operator's ROM summary |
| 6 | **Bulbapedia, Mystery Dungeon Wiki** | Bulbapedia has per-floor ground-item tables for some EoS dungeons (Zero Isle East: names and floor ranges, no weights). The Mystery Dungeon Wiki's [EoS items project](https://mysterydungeonwiki.com/wiki/Mystery_Dungeon_Franchise_Wiki:Projects_(Explorers_of_Sky_Items)) says ground, Kecleon, Monster House, secret-room and buried spawns "have been added" to the item pages. The project is unfinished, and its Tiny Woods page has no EoS data | Web | Medium (community-edited, sometimes datamined) | Partial, and mostly names only | Cross-check only |
| 7 | **Super / Gates to Infinity data** | 3DS games with different dungeon lists | No checkout and no pinned dump | Unknown | None of our 104 names come from these games | **No** |
| 8 | **Red/Blue Rescue Team (GBA)** | The game most of our 64 other names come from (Tiny Woods, Mt. Steel, Silent Chasm and so on). Data Crystal maps an "Items Found" table at ROM `0x04C5128`–`0x04CB56B` with a pointer table, and the [pret/pmd-red](https://github.com/pret/pmd-red) decompilation covers it | Not pinned | High if dumped | Unknown | Only if the owner wants R/B fidelity for those rows (not recommended, §6) |

**Bottom line for §1.** Only source 1 is authoritative, and it is out of
reach of the repository by design. Source 5 is the practical reference and
fits the way the repository already uses EoS data. Before phase 2 trusts
it, the operator can spot-check it against a SkyTemple dump of a few floors
(`floor_items` for Apple Woods B1F and Mt. Travail B10F, say) on their own
machine. (§7 went further: the operator read the floor lists from the ROM
itself, and phase 2 took its facts from that summary on #6021.)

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

### What a per-dungeon pool would have to change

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
the special episodes). They are written from that order, not from source 5.
Phase 2 (#6021) took no position from here: its signature items read the
operator's ROM summary (§8). ⚠ marks a row whose EoS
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
   signature items cover it. The phase 2 pull request (#6021) says so, so
   the owner can add a list in review.

**Where the EoS facts come from.** The operator extracts the real EoS
floor item lists from the owner's own ROM with SkyTemple, on their own
machine. What reaches this repository is a summary of facts only: item
names, weights and floor ranges, per dungeon. Never the ROM, and never a
dump. That summary replaces source 5 (§1) as the reference for the
namesake rows.

**Phase 2 starts only once that summary is attached to the ticket** (#6021;
it was, the same day). Its plan, from §2 and §5:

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

## §8 Phase 2 plan (#6021)

**Version note (2026-12-12).** This plan was written when the generator
was at v14, so it says v15 for the bump. v15 went to the wild-moveset
change the same day (docs/audit/wild-move-variance.md), and the floor-loot
switch is **v16**. The plan below says v16 where it names the version; the
§7 bullets keep the plan as the owner approved it.

**Status (2026-12-12).** Steps 1 to 4 are done: floors draw money, then the
treasure share, then `floorLootPool(key)`, at generator v16. #6022 left the
floor pool's food rows as they were and set no food target, so
`minBellyPerItemTile` stays 4.5. The nine namesake ranges whose signature
rows took them under it get the fewest extra Apple entries that clear it
(`buildFloorLootPool`), rather than an exception list.

Written 2026-12-09, after the operator attached the EoS facts to ticket
#6021 (in its body): (1) a per-dungeon summary of every EoS floor-item
list, and (2) the full floor, Monster House and buried lists, with odds and
GUARANTEED items, for the 39 exact namesakes and the near-namesakes (the
Aegis Caves, Far Amp Plains, Sky Peak Summit Pass, Deep Boulder Quarry and
Deep Limestone Cavern). This plan rests on the two facts the operator gave
in their handoff:

- **The Golden Seed is on no EoS floor-item list.** EoS touches therefore
  never add one. Golden Seeds from DL 41 up are the owner's own call
  (§7), and they come from the band table alone.
- **The Joy Seed is on 327 of EoS's 1,696 floors** (19%), so it can turn up
  as a namesake's signature item. The band gate wins: a namesake below
  DL 15 never gets one. Surrounded Sea (D10, DL 12) is the case that
  matters.

The per-dungeon signature lists below come from #6021 by a fixed rule. The
lists themselves are written in step 2 of the work, which reads the ticket
body. This plan was written in a container that could not reach the ticket
(no logged-in `fleet` CLI), so no EoS number below is quoted from it.

### What a floor draws (the new `rollFloorItem`)

1. `rng() < moneyPileChance` → a Poké pile, unchanged.
2. **`rng() < treasureShare` → a treasure row.** A treasure row is a Key,
   a floor-loot deposit box or anything else `treasure-rates.ts`
   publishes. It is drawn from a fixed treasure sub-pool with today's
   relative weights. `treasureShare` is today's combined share of those
   rows (10 of 491 entries: the Key and the four floor boxes), held as a constant in `balance.config.ts`.
3. Otherwise → one draw from **the floor's pool**, `floorLootPool(key)`.

A floor item therefore costs one more gameplay draw than today, which moves
every later draw on the floor. That is covered by the version bump below.
Splitting off step 2 is a technical choice: it keeps every published
treasure odd one number for the whole game, as it is today. A Key cannot be
likelier in a cave than in a meadow because the apples left. The Luminous
Spring's "where to find it" and the wiki's treasure page then need no new
wording.

### The pool key and the tables

- **Key:** `{ theme, band, dungeonId | null, floor }`. The theme is the
  loot theme of the run's dungeon's **first** `themeTag` (the §3 table the
  owner approved). A run with no tags (a debug floor, or the dojo if it has none) gets the
  `neutral` theme, whose multipliers are all 1. The band comes from the
  run's dungeon level, so the Pit's band climbs with `pitDungeonLevel`. A
  raid or a story run uses the tags its def carries. `dungeonId` and
  `floor` matter only on a namesake row.
- **`BALANCE.floorLoot`** (new, in `balance.config.ts`):
  - `bands`: `[{ maxDL: 14, band: 'beginner' }, { maxDL: 40, band: 'middle' },
    { maxDL: 69, band: 'late' }, { maxDL: 100, band: 'deep' }]`.
  - `themeMultipliers[theme][itemId]`: absent means 1.
  - `bandMultipliers[band][itemId]`: `golden_seed` 0 at beginner and
    middle, 1 at late and 2 at deep; `joy_seed` 0 at beginner, 1 at middle
    and late, 1.5 at deep. Deep is where the request's "special dungeons by
    level" lands (§7, choice 3). Since #7680 (2026-12-23) late and deep also
    raise the Max Elixir (×2, ×3) and Sitrus Berry (×1.5, ×2) and lower the
    Elixir, Oran Berry, Gravelerock and Geo Pebble (×0.75, ×0.5), and deep
    raises the four vitamins and the 18 type Gummis (×1.5).
  - `signatureBoost`: the multiplier a signature item gets (starting value
    3).
  - `minBellyPerItemTile`: the food floor (below).
  - `poolResolution`: 4 (today's `floorLootPoolResolution` is 2), so a 0.5
    multiplier on a weight-1 row still has a whole entry.
- **Entries per row:** `0` when any multiplier is 0 (a gated seed). Else
  `max(1, round(base × theme × band × signature × poolResolution))`. Here
  `base` is today's `lootWeight ?? shopWeight`, at least 1, as in
  `floorLootEntries`. Rows go in `ITEM_REGISTRY` order, as today. The
  multipliers never apply to treasure rows, which are not in this pool.
- **Starting theme multipliers.** These are tuning values, held by the specs
  below, not by this list:

  | Theme | Up | Down |
  |---|---|---|
  | Orchard | Apple, Big Apple ×2; Oran, Sitrus and the cure berries ×1.5 | Gravelerock, Geo Pebble ×0.5 |
  | Highland | Gravelerock, Geo Pebble, Iron Thorn, Silver Spike, Golden Thorn ×2 | Apple ×0.4; berries ×0.75 |
  | Cavern | seeds ×1.5; orbs ×1.25 | Apple, Big Apple ×0.5 |
  | Shore | Oran, Rawst, Aspear, Leppa ×1.5 | Apple ×0.75 |
  | Heat | Rawst, Cheri ×2; throwables ×1.5 | Apple ×0.75 |
  | Mystic | orbs ×1.5; Wonder Orb ×2 | Apple ×0.75 |

- **The cache.** Pools are built lazily and kept in a `Map` keyed on the
  key's string. There are 7 × 4 theme-band pools, plus one per distinct
  floor range on a namesake row. They are pure functions of the config, so
  every peer builds the same pool from the run's dungeon and level, with no
  new wire field and no `parse*` change.

### Signature items: the EoS touch (from #6021)

For each exact namesake (§3's 39) and each near-namesake the operator
covered:

1. From #6021's floor lists, take each item's share of that dungeon's
   floor-item weight, by EoS floor range.
2. From #6021's per-dungeon summary, take the same item's mean share over
   all 1,696 EoS floors.
3. **The signature items are the top five by the ratio of (1) to (2), among
   items with a ratio of at least 2.** Drop any item that is not a
   non-treasure `floorLoot` row in our `ITEM_REGISTRY` (EoS has items we
   do not), and any item gated out of the row's band (Golden, and Joy
   below DL 15).
4. **Their floor ranges are EoS's, laid onto our floor count with
   `rescaleFloorBand`**, the same mapping the spawn tables use. An item EoS
   puts on B1F–B5F of a 20-floor dungeon covers our first quarter.
5. The result is a committed table,
   `features/dungeon/config/eos-signature-loot.generated.ts`, with a header
   naming #6021 as its source. It holds facts only: item ids, ranges and
   ratios. No EoS text or list is copied in whole. With no ROM in the
   repository there is no generator to re-run: the header says the table is
   regenerated by hand from a new operator summary.

**Out of scope for phase 2:** EoS's Monster House and buried lists, and
its GUARANTEED items. Monster Houses keep drawing from the floor's pool,
and walls keep `BURIED_LOOT_TABLE`. The generator already has a
`guaranteed_item_id` path (`dungeon.ts`), so a guaranteed signature item is
a small follow-up if the owner wants one. #6021 already holds the data for
both.

**Ours beside them (#7680, 2026-12-23).** The 30 dungeons from #53 on with
no Explorers of Sky list have three signature items each, picked by hand, on
every floor and at the same `signatureBoost`:
`shared/config/late-signature-loot.config.ts` (`spawn-variety.md` §3.2).
Floors draw with both tables (`SIGNATURE_LOOT`).

### The food floor (with #6022)

`minBellyPerItemTile` is the floor for each pool's expected belly per
non-treasure item tile, counting Apples 50, Big Apple 100, Huge Apple
`maxBellyCeiling`, Grimy Food 30, and Gummis and Nectar 20 each. Today's
one pool gives 6.0 per item tile (§4, which includes the treasure share).
Until #6022 sets its target, the provisional floor is **4.5**, 75% of
today. On the starting multipliers the Highland pool is the one that tests
it. A spec fails any (theme, band, signature range) pool below the floor,
so the tuning cannot quietly starve a team on Mt. Steel. If #6022 lands
first, its number replaces 4.5 and its base food weights are the `base`
above.

### Files and readers

| File | Change |
|---|---|
| `shared/config/balance.config.ts` | `BALANCE.floorLoot` (above). `floorLootPoolResolution` moves there |
| `shared/config/item-registry.ts` | `FLOOR_LOOT_POOL` stays as the neutral beginner pool, for readers that want "the" pool. `floorLootEntries` takes the multipliers |
| new `shared/lib/items/floor-loot-pool.ts` | `lootThemeFor(themeTags)`, `lootBandFor(dl)`, `floorLootPool(key)`, `TREASURE_SUBPOOL` (in `shared/`, because `treasure-rates.ts` and the wiki read it) |
| `features/dungeon/lib/dungeon-state.ts` | `processGenerationResult` and `rerollFloorItems` take the pool key as a **required** argument, so the boss floor, secret room and dojo arena callers each choose one. `rollFloorItem` does the three steps |
| `features/dungeon/scenes/dungeon.scene.ts`, `boss-floor.ts` | build the key from `this.run.dungeon()`, `this.run.dl()` and the floor number |
| `shared/lib/items/treasure-rates.ts` | `floorItemTileOdds` for a treasure row: `(1 − moneyPileChance) × treasureShare × its sub-pool share`, one number as today. For other items, `floorItemTileOdds(itemId, key)`. `itemSources().floor` becomes "in any pool" |
| `features/wiki/wiki-treasure.content.ts`, Luminous Spring | no wording change (treasure odds stay one number) |
| `src/testing/opening-sim/opening-run-sim.ts`, `src/testing/treasure-sim/treasure-floor-sim.ts` | the three-step draw |
| `features/dungeon/config/secret-bazaar.config.ts:140` | unchanged: it filters on the `floorLoot` flag, which no row loses |
| `features/dungeon/lib/dungeon-generator/generator-version.ts` | **v16** (v15 went to the wild-moveset change on 2026-12-09), with a history entry naming this change, and #6022's if it shares the bump |
| `features/dungeon/lib/dungeon-generator/floor-purity.spec.ts` | `PINNED_GENERATOR_VERSION = 16`, and the three literals re-pinned in the same commit. All three cases should move: Tiny Woods (Orchard, beginner), Surrounded Sea (Shore, beginner, a namesake) and Sky Tower (Highland, middle) |

No `pmd-contracts` catalog is regenerated: the gift catalog reads item rows,
and no row's `floorLoot` flag changes. api-time checks no floor item.

### Rescue codes

A v15 code is refused by name through the codec's existing mismatch path:
`rescue-code.spec.ts` already proves the refusal for any other version.
Phase 2 adds one literal case, a code minted with `generator: 15` refused
on v16 with the message naming 15. A rescuer on v16 walking a v16 code gets
the same pool as the fallen team, because the key is built from the
dungeon, level and floor the code already carries (#6021).

### Specs (`test:dir` on each folder, plus the full suite: `src/testing` changes)

- `floor-loot-pool.spec.ts`:
  - every registry dungeon gets a theme and a band;
  - Golden Seed entries are 0 below DL 41 and Joy Seed entries 0 below
    DL 15, signature or not;
  - the treasure rows are in no theme pool;
  - every pool clears `minBellyPerItemTile`;
  - one pinned pool's length and order;
  - the cache returns the same array for the same key.
- `eos-signature-loot.spec.ts`:
  - every row names a registry dungeon and a non-treasure `floorLoot` item;
  - every range sits inside that dungeon's floors;
  - no Golden Seed anywhere;
  - no Joy Seed on a row below DL 15.
- `dungeon-state` spec: the draw spends three gameplay draws on an item
  tile and one on a pile.
- `treasure-rates.spec.ts`: the real draw, per band, against the published
  odds.
- `floor-purity.spec.ts` and `rescue-code.spec.ts`, as above.
- `combat-replay.golden.spec.ts` should not move, because combat RNG does
  not run through floor items. A move means the stream leaked.

### Order of work

1. Write `BALANCE.floorLoot`, `floor-loot-pool.ts` and its spec. No floor
   moves yet.
2. Derive `eos-signature-loot.generated.ts` from #6021 by the rule above,
   with its spec.
3. The three-step draw, its callers, the sims, treasure-rates and the wiki
   reader.
4. v16: re-pin the purity literals, add the rescue-code case, run the full
   suite, then run the opening sim and record each band's belly per floor
   and Golden/Joy Seeds per run in the pull request, against §4.

Decided in this plan (not owner calls): the separate treasure draw, the
`neutral` theme for untagged runs, the required pool-key argument, the
signature rule's top five and ratio of 2, the 4.5 provisional food floor,
and leaving Monster House, buried and GUARANTEED EoS data out.

## §9 The lookalikes (#6643, generator v19)

Written 2026-12-16, for the last block of doc 06 §3.12: the thirteen
lookalike items became findable once every effect worked. They are not
`floorLoot` rows, so no theme × band pool, food top-up or
`TREASURE_SUBPOOL` changed, and Swalot's returns
(`secret-bazaar.config.ts`, which filters on `floorLoot`) still never give
one.

### Where they lie

`shared/config/lookalike-loot.ts`, hand-filled like
`eos-signature-loot.generated.ts`: rows of `{ dungeonId, itemId, fromFloor,
toFloor }`, each range laid onto our floor count with `rescaleFloorBand`.
Each item's Explorers of Sky location list is Bulbapedia's ("Lookalike
Item"), joined with the lookalikes #6021's full lists show at 0.3% or more
(the Gone Pebble at Mystifying Forest, The Nightmare, World Abyss and
Mystery Jungle; the Oren Berry and Via Seed at World Abyss; the Via Seed at
Mt. Travail). An EoS place counts only where we have its namesake, onto
these of our dungeons and no others (the plan's table):

| EoS place | Position (§3) | Our dungeons |
|---|---|---|
| Steam Cave | S1 | `steam-cave` |
| Chasm Cave | S2 | `chasm-cave`, `chasm-cave-depths` |
| Dark Hill | S2 | `dark-hill`, `dark-hill-summit` |
| Hidden Land | S2 | `hidden-land` |
| Temporal Tower | S2 | `temporal-tower`, `future-temporal-tower` |
| Aegis Cave | P | `aegis-cave-rock`, `aegis-cave-ice`, `aegis-cave-steel` |
| Sky Peak | P | `sky-peak-summit`, `sky-peak-pass`, `sky-peak-7th-pass` |
| Surrounded Sea | P | `surrounded-sea` |
| Miracle Sea | P | `miracle-sea` |
| Dark Crater | P | `dark-crater` |
| Concealed Ruins | P | `concealed-ruins` |
| Spacial Rift | P | `spacial-rift` |
| Mt. Travail | P | `mt-travail` |
| World Abyss | P | `world-abyss` |
| Mystifying Forest | P | `mystifying-forest` |
| The Nightmare | P | `the-nightmare` |
| Mystery Jungle | P | `mystery-jungle` |

"All dungeons" (Reviser Seed) and "Waterfall Cave onwards" (Slip Seed) are
every place above; "all post-story dungeons" (Dropeye Seed, Wander Gummi)
the P places; "Hidden Land onwards" (Dough Seed) Hidden Land, Temporal Tower
and the P places, less the Aegis Caves, where the seed does nothing. The
Mix Elixir is on Temporal Tower's main-story list only, so it is on
`temporal-tower` alone. Concealed Ruins' EoS B28-29F holds only Poké, the
Gone Pebble and the Wander Gummi, so every other lookalike stops at our
21F, and those two have a second range there (our 21-22F); floor 21 is on
both, and takes the higher odds.

Unmatched, so on none of our floors: Giant Volcano, Lake Afar, Brine Cave,
Zero Isle North, South, East, West and Center, Destiny Tower, Mt. Mistral,
Waterfall Cave, Mt. Bristle and Bottomless Sea, and the rest of the
Gravelyrock, Mix Elixir and Oren Berry lists (the file's header names them
all). Apple Woods, Amp Plains, Crystal Cave, Crystal Crossing and Lush
Prairie are on the Mix Elixir's or the Oren Berry's lists and are
namesakes of ours, but the plan's table leaves them out, so they are
unmatched too.

### The odds

`BALANCE.floorLoot.lookalikes`, in percent of a floor's item tiles (Poké
piles counted), as #6021 gives them:

| Our dungeon | #6021 line | Measured |
|---|---|---|
| Mystifying Forest | 473 | Gone Pebble, Wander Gummi 0.43 |
| Surrounded Sea | 478 | Gone Pebble, Wander Gummi 0.39 |
| Miracle Sea | 483 | Gone Pebble, Wander Gummi 0.37 |
| Mt. Travail | 488 | Dropeye, Reviser, Slip and Via Seeds, Mix Elixir, Oren Berry, Dough Seed 0.31 |
| The Nightmare | 493 | Gone Pebble, Wander Gummi 0.49 |
| Dark Crater | 503 | Gone Pebble, Wander Gummi 0.35 |
| Concealed Ruins 1-21F | 508 | Gone Pebble, Wander Gummi 0.37 |
| Concealed Ruins 21-22F | 509 | Gone Pebble, Wander Gummi 1.22 |
| World Abyss | 514 | the seven of Mt. Travail 0.37; Gone Pebble, Wander Gummi 0.45 |
| Mystery Jungle | 519 | Gone Pebble, Wander Gummi 0.36 |

Every other row is **assumed** at 0.15% (`assumedTileOdds`): #6021's full
lists drop anything under 0.3%, so a lookalike a place's wiki list names
and its full list does not show is somewhere under that. Every Gaggle
Specs, No-Slip Cap and Gravelyrock row is assumed.

### The assumed odds, checked against the ROM (2026-12-23)

**Proposal: `assumedTileOdds` 0.15 → 0.15, no change.** The lists we
already have (#6021) settle it without a new extraction.

**Method.** A list's odds are a category's share times an item's share in
it, and both are ratios of small whole numbers. In the two full lists that
show the seed lookalikes (Mt. Travail and World Abyss, lines 488 and 514),
the same seven are there, each at weight 1: the Dropeye, Reviser, Slip, Via
and Dough Seeds, the Mix Elixir and the Oren Berry. On another list, the
weights of the seeds and berries it does show give the size of one unit,
and the category's full share less their sum is what the 0.3% cut-off hid.

- **Seven units are missing** (to within rounding) on each of the 15
  lists of Steam Cave, Chasm Cave, Dark Hill, Hidden Land, Temporal Tower,
  Mystifying Forest, Surrounded Sea, Miracle Sea, The Nightmare, Spacial
  Rift, Dark Crater, Concealed Ruins (B1-27F) and Mystery Jungle. Sky Peak
  Summit Pass fits seven too, less surely. So one unit is each seed
  lookalike's odds there.
- **None are missing** at Sealed Ruin, Dusk Forest, Deep Dusk Forest and
  Treeshroud Forest, which no lookalike list names. That is the control.
- The food category gives the Gravelyrock the same way: 0.12% to 0.27%
  where it lies, and nothing at Sealed Ruin or Concealed Ruins.

That the seven hidden units are those seven items is an inference from the
two lists that name them, not a reading.

**Result.** It solves 132 of our 143 assumed rows. Weighted by floors,
their mean is **0.150%**: 0.152% for the seed lookalikes, 0.163% for the
Gravelyrock, and five Wander Gummi rows at 0. One place differs from
another, from 0.08% (Concealed Ruins) to 0.26% (The Nightmare).
Without Sky Peak's 21 rows, the least sure, the mean is 0.132%; without
the Aegis Caves' 15 zeros it is 0.156%. So 0.15 is right to about 0.02.

**What it does not settle.** The Gaggle Specs, the No-Slip Cap, Sky Peak's
Wander Gummi and Surrounded Sea's Gravelyrock (11 rows) hide among other
unlisted items, so only "under 0.3%" is known of them.

**Where our map is wrong.** The three Aegis Cave lists add up to 100%
without a lookalike, so Explorers of Sky has none there and our 15 rows on
`aegis-cave-rock`, `-ice` and `-steel` are the wiki's error. The Wander
Gummi is not at Mt. Travail for the same reason, nor, by its usual weight,
at Spacial Rift. Taking those rows out, or giving each place its own
figure, moves floors and needs a `GENERATOR_VERSION` bump, so neither is
proposed here.

### The draw

On a floor whose `FloorLootKey` a row covers, `rollFloorItem` takes one
step after the treasure step: `rng() < lookalikeShare(key)` → a lookalike
(`pickLookalike`, weighted by the odds), else the floor's pool as before.
`lookalikeShare` is the floor's summed lookalike odds over
`(1 − moneyPileChance) × (1 − treasureShare)`, so each lookalike's odds on
an item TILE are its figure above. A floor no row covers spends the same
draws as before (`floor-item-draw.spec.ts`), and a Monster House's items
are item tiles, so they follow the floor draw. A salted reroll keeps a
lookalike tile a lookalike tile. `treasure-rates.ts` publishes the same
odds (`floorItemTileOdds`), and `itemSources` names the dungeons
(`floorDungeons`), which the wiki's lookalike table shows as "Where found".

### The Y-Ray Specs

Bulbapedia names only Zero Isle South's Kecleon shop for them, which we do
not have. They are a dungeon Kecleon stall's ware from DL 70
(`BALANCE.stallMinDungeonLevel`, `stallWeight` 0.25, `maxPerStock` 1),
never the town counter's (`shopWeight` 0), at Explorers of Sky's 9,000
Poké (the Mystery Dungeon Wiki's cost) with the depth markup. Ursaring's
shelf is the stall's own stock function, so it carries them too.

## Open items

- #7680 done: **deeper bands and 30 late dungeons with signature items of
  our own**, and the Heal Seed's weight 5 → 3. The generator version did not
  move with it: it goes out inside generator 22.

Checked against the code on 2026-12-16. Every step of §8 is on `main`:
floors draw a Poké pile, then the treasure share, then the floor's theme ×
band pool, since generator v16 (#6265), with the signature rows of
`eos-signature-loot.generated.ts` (#6263). §9 adds the lookalike step at
v19.

- #6265 done: **floors draw from the theme × band pools** (§8 steps 3 and
  4), at generator v16, with the sims, `treasure-rates.ts` and the wiki
  reader on them and a v15 rescue code refused by name.
- #6263 done: **EoS signature items** (§8 step 2), filled by hand from
  #6021's ROM summary into `eos-signature-loot.generated.ts`.
- #6643 done: **the lookalikes on their EoS dungeons' floors and the Y-Ray
  Specs on deep stalls** (§9), at generator v19.
- #6643 done: the assumed 0.15% (`assumedTileOdds`) checked against #6021's
  lists (§9, 2026-12-23): the mean of the rows it stands for is 0.150%, so
  it stays.
- #6643 The lookalike rows Explorers of Sky does not have (15 on the Aegis
  Caves, the Wander Gummi at Mt. Travail and Spacial Rift) are still on our
  floors; dropping them belongs with the next generator bump.

## Sources

- [SkyTemple skytemple-files: mappa_bin protocol](https://github.com/SkyTemple/skytemple-files/blob/master/skytemple_files/dungeon_data/mappa_bin/protocol.py)
- [pmdsky-debug: dungeon_mode.h](https://github.com/UsernameFodder/pmdsky-debug/blob/master/headers/types/dungeon_mode/dungeon_mode.h)
- [PMDODump at the pinned commit](https://github.com/audinowho/PMDODump/tree/6fdf9e260298479a67841440d9a502e2cfe7a8b8)
- [Mystery Dungeon Wiki: Explorers of Sky items project](https://mysterydungeonwiki.com/wiki/Mystery_Dungeon_Franchise_Wiki:Projects_(Explorers_of_Sky_Items))
- [Bulbapedia: Zero Isle East](https://bulbapedia.bulbagarden.net/wiki/Zero_Isle_East)
- [Data Crystal: Red Rescue Team, Items Found pointer table](https://datacrystal.tcrf.net/wiki/Pok%C3%A9mon_Mystery_Dungeon:_Red_Rescue_Team:Dungeons_Floors_Data:Items_Found_Pointer_Table)
- [pret/pmd-red](https://github.com/pret/pmd-red)
- OgreGunner, EoS Dungeon FAQ (GameFAQs 58190), see `docs/faq/README.md`
