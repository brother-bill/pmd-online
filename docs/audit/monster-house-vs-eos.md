# Monster Houses and traps: Explorers of Sky against ours (2026-12-20)

The owner, on 2026-12-19, beside the decision page's Monster House traps
row: "where are the numbers on how this originally works because it doesn't
feel as much as how we have it". This is those numbers. It is research
only: no game code, config or balance value changed with it, and #6899
stays an idea. The recommendation for #7227's per-house trap cap is in §5.

**Since generator 22 (2026-12-22) the house and shop chances are no longer
the ones measured here.** The owner took the original's Monster House rates
and a 10% Kecleon Shop. §6 has what is built now; §1 to §5 stand as measured.

Measured on `main` at `b8f700b74` (generator 20, the Monster House chances
5/8/10/12 by dungeon-level band from #3061). Paths are under `src/app/`
unless they say otherwise.

## Sources and method

- **EoS's rules.** [P] is pmdsky-debug's symbol notes and headers, [S] is
  SkyTemple's dungeon-eos (a line-by-line Python port of the EoS floor
  generator, built from the same disassembly), both pinned under
  [Sources](#sources). Our generator is a vendored copy of dungeon-mystery,
  a TypeScript port of the same code (`shared/lib/floor-generator/README.md`).
- **EoS's numbers.** No dump of `mappa_s.bin` (the floor data) is
  published anywhere we could find, and a ROM is not something this project
  takes. The per-dungeon figures are Bulbapedia's dungeon pages (their "Other
  encounters" table for the Monster House and Kecleon Shop chances, the
  "Traps" section for the trap counts and the trap list's percentages), read
  through the Wayback Machine because the live site refuses automated reads.
  Bulbapedia names no source. The chances are whole percentages (3, 5, 6, 8,
  9, 40, 50), the shape of the raw floor fields rather than of tallies from
  play, and every trap range it states is `floor(d/2)` to `d` for some `d`,
  so each one reads as a trap density. Treat them as a well-kept fan record
  of the game's data, not as the data itself. Two pages were re-read by hand
  for this report (Amp Plains, Spacial Rift) and matched.
- **Our numbers.** A throwaway measurement built every floor the way
  `DungeonScene` builds a seeded registry floor
  (`DungeonGenerator.generateReachableFloor` with the run's trap salt), from
  fixed seeds, and counted tiles: Monster House tiles, trap flags inside and
  outside the house, item flags inside it. It ran 600 floors per dungeon-level
  band, 400 forced houses per band (Monster House chance set to 100), and 40
  whole runs of every registry dungeon of 30 floors or fewer that can have a
  house (56 dungeons, DL 6-63), about 54,000 floors in all. The script is
  committed as text, `docs/audit/monster-house-measure.spec.ts.txt`, with
  how to re-run it; it is not in any suite. Every number in §3 is from that run unless it is
  marked "arithmetic".

## The answer in one screen

**The owner is right: a Monster House here holds about twice as many real
traps as one in Explorers of Sky, and a player meets about twice as many
houses.** The stocking rule itself is EoS's, copied number for number.
The difference comes from three things around it:

1. **EoS's house traps are mostly Wonder Tiles; ours are almost all real
   traps.** A house turns each of its seven picks into an item or a trap
   tile on a coin flip, in both games (3.5 trap tiles on average). What a
   trap tile IS comes from the floor's trap list. In EoS the Wonder Tile is
   37-67% of that list in the story dungeons that have traps, and 17-32%
   in the late post-game ones [B]. Bulbapedia's own summary: "Monster
   Houses usually contain a large number of items or Wonder Tiles." Ours is
   2.8-3.6% Wonder Tile in every band (`trap-table.ts`, weight 4 out of
   111-144). So a house holds **3.8 real traps here** (DL 15 and deeper)
   against **1.2-2.7 in EoS**.
2. **Houses come 2.3 times as often.** EoS's floors that can have one
   mostly carry a 5% chance (3% to 8%, and 40-50% on a handful of special
   floors) [B]. Ours is 12% from DL 15, measured at 11.5% of floors.
3. **From DL 9 to 11 the house is the only place a trap is laid.** That
   band's trap density, 1, lays no normal trap but switches house traps on,
   so 70-73% of the traps in a Lightning Field, Deep Dark Crater or
   Northwind Field run are in its houses (the rest are secondary
   structures' warp tiles). EoS never does this: its story dungeons before
   Dark Hill keep every trap out of their houses on the story visit.

Together: **about 4.4 real house traps per 10 floors here from DL 15,
against 0.6-1.6 in EoS dungeons of the same kind** (arithmetic, §3.5),
two and a half to eight times as many. Traps OUTSIDE houses are not the
problem: about 2.9 real traps a floor from DL 15 here, 2-4 in EoS's mid-game
dungeons once their Wonder Tiles are taken out.

**Recommendation for #7227 (§5):** cap a house's traps at
`floor(trap_density / 2)`, which is 0 to DL 11, 1 at DL 12-14 and 2 from
DL 15, with a capped-out trap roll placing nothing (EoS's own rule on story
floors), so the house keeps its 3.5 items. That gives 0, 1.0 and 1.9
stocked traps a house, inside EoS's 1.2-2.7 real traps, and ends the DL
9-11 inversion. The Wonder Tile share (point 1) is the closer copy of EoS
but changes every floor, not only houses, so it is listed as the
alternative, not the pick.

## 1. Explorers of Sky: Monster House chance and trap density

### 1.1 The data, dungeon by dungeon [B]

"MH" is the Monster House chance, "shop" the Kecleon Shop chance, both per
floor. "Traps" is Bulbapedia's stated range, and `d` is the trap density
it implies. The generator draws `RandRange(d/2, d)`, which pmdsky-debug
documents as the interval from `d/2` to `d - 1`, so Bulbapedia's top number
is probably one more than the game ever lays. Either way, the range counts
Wonder Tiles. "WT" is the Wonder Tile's share of that dungeon's trap list
in Sky (Bulbapedia's "S" column; Time and Darkness differ a little). A dash
is a number Bulbapedia does not give.

| Dungeon | Floors | MH | Shop | Traps (`d`) | WT |
|---|---|---|---|---|---|
| Beach Cave to Steam Cave (ten story dungeons) | all | 0 | 8-10 where stated | "1-2" or "2-3 Wonder Tiles", no real traps | 100% |
| Amp Plains | all | 5 | 5 | "2 to 5" (5): "the first dungeon in the game to have traps" | 66.67% |
| Northern Desert | all | 0 | — | 2-5 (5) | 61.54% |
| Quicksand Cave | B1-B7 / B8-B10 and the Pit | 0 / 8 | — | 2-5 (5) | 55.56% |
| Crystal Cave | B1-B2 / B3-B11 | 0 / 5 | 0 / 9 | 2-5 (5) | 50% |
| Crystal Crossing | B1-B2 / B3-B13 | 0 / 5 | 0 / 9 | 3-6 (6) | 50% |
| Chasm Cave | all | 0 | — | 3-6 (6) | 50% |
| Dark Hill | all | 0 | — | 3-6 (6) | 40% |
| Sealed Ruin | all | 5 | — | 3-6 (6) | 44.45% |
| Dusk Forest | 1-6 / 7-8 | 0 | — | 3-6 (6) / 4-8 (8) | 45% |
| Treeshroud Forest | all | 5 | 9 | 1-3 (3): "much lower than the previous dungeon" | 36.84% |
| Brine Cave | all | 0 | — | 1-3 (3) | 36.84% |
| Hidden Land | all | 3 | — | 3-7 (7) | 44.44% |
| Temporal Tower | all | 5 | — | 3-7 (7) | 44.44% |
| Mystery Jungle | 1-11, 17-22 / 12-16, 23-29 | 5 | 8 | 4-8 (8) / 7-15 (15) | — |
| Murky Forest | 1-5 / 6 / 7 | 0 / 5 / 5 | 8 / 8 / 50 | none on 1, then 3-6, 3-7, 4-8 | 66.67% |
| Spacial Rift | B1-B10 / B11-B14 and Deep B1-B4, B6-B9 / B15 and Deep B5 | 0 / 6 / 40 | — | 7-15 (15) | 32.5% early, 17.5-23.4% deeper |
| Dark Crater | B1-B2 / the rest | 0 / 5 | — | 5-10 (10) | 23.12% |
| Concealed Ruins | all | 5 | 8 | 4-8 (8) | — |
| Zero Isle South | B1-B5 / most / five floors | 0 / 5-6 / 50 | 8 (50 on six floors) | 5 rising to 10 | — |
| Zero Isle East | all | 0 | 7 | 5 rising to 10 | — |

What the table says:

- **A Monster House is a 5% thing in EoS.** Of 21 dungeons, 10 never have
  one, and where one can appear the chance is 5 on most floors, 3 in Hidden
  Land, 6 or 8 in a few deep bands. The 40-50% floors (Spacial Rift B15,
  five Zero Isle South floors) are set pieces.
- **Trap density rises from about 5 to 15.** Mid-game story dungeons sit at
  5-7, the post-game at 8-15. Treeshroud Forest and Brine Cave drop to 3.
- **The Wonder Tile is a big part of every list.** Half the trap tiles in
  the mid story dungeons are Wonder Tiles, two thirds in Amp Plains and
  Murky Forest, a fifth to a third in Spacial Rift and Dark Crater.
- **The itemless house** (`itemless_monster_house_chance`, no items, no
  traps, 3 enemies) exists only in some Sky-only dungeons; Bulbapedia names
  Zero Isle Center and gives no per-floor numbers. It is 0 everywhere here.

### 1.2 Who gets traps in a house in EoS

The house rule (§2.2) lets the trap half through only on a non-story entry
(`nonstory_flag`, which pmdsky-debug glosses "Allows leader changing and
continuing without the partner", [P] `dungeon.h` L545) or in Dark Hill and
every dungeon id after it. So on the story's own visit Amp Plains, Northern
Desert, Quicksand Cave, Crystal Cave and Crystal Crossing stock houses with
items only. Revisits, jobs and the post-game stock traps in every house.
Temporal Tower, Hidden Land, Spacial Rift and Dark Crater are past Dark Hill
(ids 41, 38, 64 and 67 in [P] `enums.h`) and stock them always, as do
Treeshroud Forest (34), Concealed Ruins (70) and Mystery Jungle (85).

## 2. The house stocking rule, EoS against ours

### 2.1 Where a house goes and how often

Both games roll the house once per floor, after the Kecleon Shop: no roll if
the chance is 0, `RandInt(100) >= chance` ends it, a floor with a shop never
gets one, and it is skipped on a mission floor with a target unless the
mission is a Monster House outlaw ([S] `generate_monster_house`, L1551; ours
`GenerateMonsterHouse`, `shared/lib/floor-generator/dungeon.ts:2330`). The
room is picked at random among rooms that are valid, connected, not merged,
not a maze room and (ours) without a secondary structure. Ours matches.

What differs is only the chance fed in: EoS reads it per floor from
`mappa_s.bin` (`floor_properties::monster_house_spawn_chance`, [P]
`dungeon_mode.h` L1166); ours reads one value per dungeon-level band
(`BALANCE.floorHazardsByDL`: 0 to DL 5, 5 to DL 8, 8 to DL 11, 10 to DL 14,
12 after).

### 2.2 What goes into a house

EoS's `MarkNonEnemySpawns` ([P] overlay29 `SpawnNonEnemies` notes L10307;
[S] L3174-L3218), step by step, with ours beside it
(`dungeon.ts:4917-4987`):

| Step | Explorers of Sky | Ours | Same? |
|---|---|---|---|
| Itemless house | a floor property, `itemless_monster_house_chance` ([P] L1194): an "empty" house gets no items, no traps and only 3 enemies | the same property exists and is 0 on every floor (`floor-generation-profile.ts:113`) | rule yes; we never use it |
| Tiles it may stock | every house tile not in a shop and not a hallway junction | the same | yes |
| How many | `max(6, RandRange(5n/10, 8n/10))`, then capped at 7 (`MH_NORMAL_SPAWN_ITEM = 7`, "Originally 7", [S] L65) | the same, cap `max_number_monster_house_item_spawns = 7` (`floor-generator/settings.ts:9`) | yes |
| Item or trap | one `RandInt(2)` per pick: 1 is an item, 0 is a trap | the same | yes |
| What the trap is | the floor's trap list (`GetRandomSpawnTrapId`, [P] L1553), Wonder Tile included: 17-67% of it (§1.1) | the floor's band pool, 2.8-3.6% Wonder Tile (`trap-table.ts`, `trapIdentityAt`) | **no**, see §4 |
| Who may get the trap half | non-story mode (`nonstory_flag`, [S] `free_mode`) or a dungeon id of at least 28, Dark Hill (`MH_MIN_TRAP_DUNGEON = 28`, [S] L66; Dark Hill is `DUNGEON_DARK_HILL = 28` in [P] `enums.h`). Otherwise a 0 roll places NOTHING: the house simply holds fewer things | `nonstory_flag` is set to `trap_density > 0` (`dungeon-generator.ts:153-159`); the dungeon id is always 1, so only the flag matters | **no**, see below |
| The stairs | a pick may land on the stairs; `clear_safe` later strips a trap there ([S] L3402) | `SkipStairsSlot` moves the pick to the next tile (`dungeon.ts:4705`, #5850) | near enough (ours keeps the pick) |
| Normal traps afterwards | `RandRange(d/2, d)` traps (`floor(d/2)` to `d - 1`) on any room tile without an item, the house included ([S] L3220-L3256) | the same (`dungeon.ts:4989-5052`) | yes |
| Hidden | hidden until revealed: "disguised as regular floor tiles and remain hidden until they are stepped on" ([B] Dungeon tile); house traps are placed by the same step as the rest ([P] L10321) | traps are hidden until stepped on or revealed (`dungeon-state.ts` `trapIdentityAt`; doc 30 §1.2) | yes (our Wonder Tile is always shown; EoS's was not checked) |
| Who springs them | a floor's traps are the enemy team's; `TryTriggerTrap` does nothing for a stepper on the trap's own team ([P] overlay29 L2770, `struct trap` in `dungeon_mode.h` L25) | wild Pokémon spring none (`BALANCE.trapEnemiesSpring: false` and the three named flags, since 2026-12-06) | yes |

So the house itself is EoS's, number for number: seven picks on any house of
14 tiles or more (ours: 90% of houses have 20 or more), each a coin flip
between an item and a trap. On a floor that allows house traps the trap
count is binomial(7, ½): mean 3.5, 0 or 1 trap 6% of the time, 5 or more
23%, all 7 under 1% (arithmetic). Normal traps can land in the house on top.

**The one rule that is not EoS's is who gets house traps.** EoS keys it on
the dungeon (story dungeons before Dark Hill: never). Ours keys it on the
floor laying traps at all, and the band DL 9-11 has `trapDensity: 1`, which
lays **no** normal trap (`RandRange(0, 1)` is 0) but does set the flag. So
from Lightning Field to Northwind Field the house is the only place the
generator puts a trap. EoS has no floor like that: there a dungeon whose
floors lay no traps also lays none in its houses, unless it is a non-story
dungeon.

## 3. Measured on our floors

### 3.1 Per floor, by dungeon-level band (600 floors each)

| DL band (sampled at) | House chance | Floors with a house | Traps a floor, all | on floors with no house | on floors with a house | Room tiles a floor |
|---|---|---|---|---|---|---|
| 3-5 (3) | 0 | 0% | 0.05 | 0.05 | — | 122 |
| 6-8 (6) | 5 | 3.7% | 0.08 | 0.09 | 0 | 202 |
| 9-11 (9) | 8 | 5.7% | 0.28 | 0.09 | **3.5** | 202 |
| 12-14 (12) | 10 | 8.2% | 1.84 | 1.57 | 4.84 | 203 |
| 15+ (15) | 12 | 11.5% | 3.39 | 2.98 | 6.51 | 226 |
| 15+ (30) | 12 | 11.5% | 3.38 | 2.98 | 6.51 | 225 |

A floor's chance of a house lands a little under the band's figure because
a floor with a Kecleon Shop (19-21% of floors) never has one. The 0.05-0.09
traps on floors that lay none are secondary structures' warp tiles, EoS's
too (`dungeon.ts:3265`).

### 3.2 What one house holds (400 forced houses a band)

| DL band | House tiles, median (10th-90th) | Stocked traps, mean | All traps in the house, mean | 5 or more traps in the house | Items in the house | Share of house tiles that are traps |
|---|---|---|---|---|---|---|
| 6-8 | 35 (25-81) | 0 | 0 | 0% | 3.50 | 0% |
| 9-11 | 35 (25-81) | 3.41 | 3.41 | 20% | 3.53 | 8.5% |
| 12-14 | 35 (25-81) | 3.41 | 3.71 | 26% | 3.53 | 9.2% |
| 15+ | 30 (20-70) | 3.50 | 3.96 | 33% | 3.47 | 12.8% |

"Stocked" is the house step alone (the same floor rebuilt with no normal
traps); the difference to "all" is normal traps that landed in the house.
Compare the rest of the floor at DL 15+: about 3 traps over about 225 room
tiles, 1.3% of tiles. A house tile is ten times as likely to hold a trap as
any other room tile, and at DL 9-11 every trap is in the house.

### 3.3 Whole runs (40 runs of each registry dungeon to 30 floors)

| Dungeon | DL | Floors | Houses a run | Runs with none | Runs with 2+ | Traps in houses a run | Traps a run | Share in houses |
|---|---|---|---|---|---|---|---|---|
| Mt. Blaze | 6 | 5 | 0.15 | 85% | 0% | 0 | 0.6 | 0% |
| Buried Relic | 8 | 6 | 0.20 | 80% | 0% | 0 | 0.8 | 0% |
| Lightning Field | 9 | 7 | 0.65 | 48% | 12% | 2.2 | 3.0 | **73%** |
| Deep Dark Crater | 10 | 8 | 0.63 | 48% | 10% | 2.3 | 3.1 | **73%** |
| Northwind Field | 11 | 9 | 0.78 | 48% | 22% | 2.6 | 3.7 | **70%** |
| Surrounded Sea | 12 | 10 | 0.72 | 50% | 20% | 3.1 | 18.9 | 16% |
| Purity Forest | 13 | 12 | 0.85 | 45% | 22% | 3.6 | 22.2 | 16% |
| Aegis Cave: Ice | 15 | 9 | 1.13 | 30% | 32% | 4.8 | 30.9 | 16% |
| Pitfall Valley | 17 | 14 | 1.63 | 15% | 50% | 6.8 | 47.9 | 14% |
| Magma Cavern | 20 | 22 | 2.30 | 10% | 75% | 9.3 | 74.8 | 12% |
| Sky Tower | 21 | 24 | 2.60 | 10% | 70% | 10.3 | 81.7 | 13% |
| Foggy Forest | 24 | 13 | 1.38 | 25% | 43% | 5.5 | 43.5 | 13% |
| Quicksand Cave | 25 | 11 | 1.32 | 25% | 40% | 5.3 | 38.3 | 14% |
| Crystal Crossing | 26 | 13 | 1.43 | 20% | 40% | 5.6 | 44.1 | 13% |
| Temporal Tower | 27 | 23 | 2.40 | 10% | 72% | 9.1 | 77.7 | 12% |
| Hidden Land | 36 | 23 | 2.20 | 10% | 68% | 8.4 | 77.3 | 11% |
| Amp Plains | 42 | 22 | 2.02 | 15% | 60% | 8.1 | 74.4 | 11% |
| Northern Desert | 45 | 25 | 2.60 | 10% | 78% | 10.4 | 85.5 | 12% |
| Craggy Coast | 47 | 20 | 2.02 | 8% | 70% | 8.3 | 67.9 | 12% |
| Treeshroud Forest | 50 | 24 | 2.38 | 8% | 75% | 9.8 | 81.8 | 12% |
| Crystal Cave | 52 | 25 | 2.30 | 10% | 70% | 9.0 | 84.1 | 11% |
| Steam Cave | 54 | 28 | 2.88 | 10% | 85% | 11.3 | 95.2 | 12% |

Forty runs a row, so a percentage moves by about ±8 points from run to run
of the script; the per-floor bands in §3.1 are the firmer numbers. The rows
not shown (the other 34 dungeons measured) sit on the same line: houses a
run is about 0.115 × floors from DL 15.

### 3.4 EoS's trap densities on our generator

Forced houses at our DL 12 and DL 15 layouts with trap densities 5, 7 and
10 (EoS's mid and late range, §1) in place of ours:

| Layout, trap density | Stocked traps | All traps in the house | Traps on the floor |
|---|---|---|---|
| DL 12, 5 | 3.35 | 3.99 | 6.34 |
| DL 12, 7 | 3.30 | 4.21 | 7.88 |
| DL 15, 5 | 3.33 | 3.85 | 6.40 |
| DL 15, 7 | 3.31 | 4.06 | 7.82 |
| DL 15, 10 | 3.32 | 4.41 | 10.26 |

A house's own count barely moves with the floor's density (3.3-3.5
stocked, 3.9-4.4 in all); what moves is how much of the floor's traps the
house is. At density 10 it is 43% of a house floor's traps, at our 5 it is
61%.

### 3.5 Next to EoS for similar dungeons

Per 10 floors, so dungeons of different lengths line up. EoS's side is
arithmetic from §1.1: houses = 10 × MH × (1 - shop), real traps a house =
3.5 × (1 - WT) on an entry that stocks house traps (§1.2), plus the few
normal traps that land in the house, left out on both sides. Ours is the
measured run (§3.3) for the dungeon of that name, real traps taking out the
band's Wonder Tile share (3.0% at DL 10-29, 2.8% from DL 30). Our dungeons
reuse EoS names at other depths, so the DL column is ours.

| Dungeon | EoS houses / 10 floors | EoS real traps a house | EoS real house traps / 10 floors | Our DL | Our houses / 10 floors | Our real traps a house | Our real house traps / 10 floors |
|---|---|---|---|---|---|---|---|
| Amp Plains | 0.48 | 1.17 (0 on the story visit) | 0.55 | 42 | 0.92 | 3.9 | 3.6 |
| Crystal Cave (B3+) | 0.46 | 1.75 (0 on the story visit) | 0.80 | 52 | 0.92 | 3.8 | 3.5 |
| Crystal Crossing (B3+) | 0.46 | 1.75 (0 on the story visit) | 0.80 | 26 | 1.10 | 3.8 | 4.2 |
| Quicksand Cave (B8+) | 0.80 | 1.56 (0 on the story visit) | 1.24 | 25 | 1.20 | 3.9 | 4.7 |
| Treeshroud Forest | 0.46 | 2.21 | 1.01 | 50 | 0.99 | 4.0 | 4.0 |
| Temporal Tower | 0.50 | 1.94 | 0.97 | 27 | 1.04 | 3.7 | 3.8 |
| Hidden Land | 0.30 | 1.94 | 0.58 | 36 | 0.96 | 3.7 | 3.6 |
| Spacial Rift (B11+) | 0.60 | 2.73 | 1.64 | 28 | 1.09 | 3.6 | 3.9 |
| Dark Crater (B3+) | 0.50 | 2.69 | 1.35 | 34 | 0.93 | 3.8 | 3.5 |
| Any of ours from DL 15 (§3.1, §3.2) | | | | 15+ | 1.15 | 3.84 | 4.4 |

The house frequency is about twice EoS's, and each house about twice as
dangerous, so a player walks into two and a half to eight times as many
real house traps. On the story visit to EoS's early trap dungeons the EoS
figure is 0.

Outside houses the two games are close. Our floors from DL 15 lay 2-4
normal traps, 2.9 real ones on average. EoS's Temporal Tower lays 3-6 trap
tiles (mean 4.5 if `d` is 7) of which 44% are Wonder Tiles, so about 2.5
real; Spacial Rift lays 7-14, about 8 real; Treeshroud Forest about 1.
(Arithmetic from §1.1.)

## 4. Why ours feels like more

In order of weight, with the number behind each:

1. **Our house traps are real traps; EoS's are half Wonder Tiles.** Same
   3.5 trap tiles a house, but 97% of ours can hurt (a Wonder Tile is 4 of
   111-144 weight in `trap-table.ts`), against 33-83% of EoS's (§1.1). A
   house here holds 3.8 harmful traps from DL 15, an EoS house 1.2-2.7.
   This is the largest single gap and it is not in the house code at all:
   it is the trap list. EoS's houses read as "items and Wonder Tiles"
   (Bulbapedia's own words) because most of their trap tiles are Wonder
   Tiles.
2. **Twice the houses.** 11.5% of our floors from DL 15 have one, against
   EoS's usual 5%. #3061 brought ours down from 20% to 12% on 2026-12-19;
   it is still 2.3 times EoS's common figure. Our runs of 20 or more floors
   meet two to three houses on average, and 60-85% of those runs meet two
   or more (§3.3).
3. **The DL 9-11 inversion.** A house in Lightning Field, Deep Dark Crater
   or Northwind Field holds 3.4 traps on floors that otherwise hold none.
   A player who has seen no trap in six dungeons (Tiny Woods to Buried
   Relic) meets three or four in one room.
   EoS's equivalent dungeons put no traps in houses on the story visit, so
   the first EoS house a player meets is a room of items.
4. **Concentration.** From DL 15 a house tile is a trap 12.8% of the time,
   any other room tile 1.3% (§3.2): one room in a floor holds more than half
   of that floor's traps (3.96 of 6.51 on a house floor). In EoS's mid
   dungeons the rest of the floor carries more trap tiles than ours, so the
   house stands out less.
5. **Not the cause:** the house's size, the seven picks, the coin flip, the
   normal trap count, hidden traps and the wild-Pokémon rule are all EoS's
   (§2.2). Wild Pokémon in a sprung house no longer set traps off
   (`BALANCE.trapEnemiesSpring: false` since 2026-12-06), so a crowd running
   over the room does not spring or reveal anything either.

## 5. A per-house trap cap for #7227

#7227 asks for a cap on traps per house. The stocked count is binomial(7,
½) today; a cap `c` keeps the seven picks and turns a trap roll past the
cap into nothing, the way EoS treats a trap roll on a story floor, so items
stay at 3.5. Expected stocked traps under each cap (arithmetic over the
binomial; real traps are 97% of it):

| Cap | Stocked traps, mean | Houses with the cap's full count | Against EoS's 1.2-2.7 real |
|---|---|---|---|
| none (today) | 3.50 | — | above all of it |
| 4 | 3.20 | 50% | above |
| 3 | 2.70 | 77% | at the top (Spacial Rift, Dark Crater) |
| 2 | 1.93 | 94% | in the middle (Temporal Tower, Treeshroud Forest) |
| 1 | 0.99 | 99% | at the bottom (Amp Plains revisited) |
| 0 | 0 | — | EoS's story visit before Dark Hill |

Normal traps landing in the house come on top in every row (0.3 a house at
DL 12-14, 0.45 from DL 15, measured).

**Recommended: cap = `floor(trap_density / 2)`, so 0 at DL 9-11, 1 at DL
12-14 and 2 from DL 15.** Why this one:

- It makes a house's traps follow the floor's: a floor that lays no normal
  traps (`d` 1) has a house with none, which is EoS's rule for its early
  dungeons and ends point 3 of §4 outright. `floor(d/2)` is also the floor's
  own minimum normal-trap draw, so the house never holds more stocked traps
  than the quietest floor of that band lays across all its rooms.
- From DL 15 it lands at 1.9 stocked traps (2.3 with the spill-over), in the
  middle of EoS's 1.2-2.7 real traps a house, without touching the trap
  list, the item count or the house chance.
- It rides on the band table the owner already tunes
  (`BALANCE.floorHazardsByDL`): a later density change moves the cap with
  it, and no new number is needed. If the owner prefers a number of its own,
  a `houseTrapCap` column in the same table with 0/1/2 is the same result.

It does not close point 2 (houses twice as often) and is not meant to. With
the cap, real house traps per 10 floors from DL 15 come to about 2.6
(1.15 houses × 2.3), against EoS's 0.6-1.6: still above, so if the owner
wants EoS's feel in full, the house chance from DL 15 (12) is the next
lever (5, EoS's common figure, would put a house on about 4.8% of floors).
That is #3061's knob and the owner's call; this report recommends no change
to it.

**The alternative: raise the Wonder Tile share.** EoS's lists are 37-67%
Wonder Tile in its story dungeons. Making ours, say, 33-50% (weight 55-110
of the pool, against 4 today) would make every house EoS's by construction,
with no cap. But it changes every floor's traps, not only houses (a floor
from DL 15 would lay about 1.5-2 real traps, not 2.9), it runs into the
owner's 2026-12-04 call on Wonder Tiles ("more of them, never one on every
floor", `BALANCE.wonderTileFloorChance`), and it is not what #7227 asks.
So it is listed, not recommended.

Either change moves floor layouts, so whoever builds it bumps
`GENERATOR_VERSION` (`generator-version.ts`, 20 when this was measured) and the pinned
version in `floor-purity.spec.ts`.

## 6. What generator 22 builds (owner, 2026-12-22)

The owner's answer to point 2 of §4: Explorers of Sky's own Monster House
rates, and a Kecleon Shop on 10% of floors.

- **A dungeon Explorers of Sky has too** (46 of our 104) plays the original's
  chance on each floor: `EOS_MONSTER_HOUSE_CHANCES`
  (`shared/config/eos-monster-house-chances.config.ts`), read from the game's
  floor data on 2026-12-22. That is the data §1.1 could only quote from
  Bulbapedia, and the two agree on every dungeon that is in both.
- **Where the lengths differ** a floor reads the original by relative depth:
  first floor to first, last to last, the nearest between (`bandFloorFor`,
  the rule the spawn bands use). The length is the registry's, so a story
  descent and a rescue of it build the same floor. Spacial Rift's 40% floor
  is our last one, B23F. World Abyss's two 10% floors come out as one, B22F:
  its 29 floors are 24 here and the other falls between two of ours.
- **Every other floor** is at 5% from DL 6 and 0 before it: our own dungeons,
  the Pit, a raid and a seeded run (`BALANCE.floorHazardsByDL`, 5/8/10/12
  before).
- **21 dungeons never build a house**: the first three, as before, and 18
  that have none in the original (Foggy Forest, Northern Desert, Dark Hill,
  Mt. Horn, Dusk Forest and others). Their Set Out page no longer shows the
  Monster House chip.
- **Kecleon Shops** are at 10% on every dungeon floor
  (`BALANCE.kecleonShopFloorChance`, 20 before). The exclusive-item boost
  still multiplies it by EoS's 0x133 / 0x100 and rounds down, so 10 is 11.
- **Unchanged:** the trap caps of §5, the trap density, what a house holds,
  and the houses a job or a story floor forces.

Measured on one run of every registry dungeon (3,411 floors, the same seeds
each time, counting shop carpet and house tiles on the finished floor):

| Floors | Shops before | Shops now | With the boost | Houses before | Houses now |
|---|---|---|---|---|---|
| All 104 dungeons | 18.6% | 9.5% | 10.4% | 9.0% | 3.3% |
| The 46 with the original's chances | 17.7% | 9.7% | 10.6% | 9.4% | 2.2% |
| The 55 others from DL 6 | 19.4% | 9.3% | 10.2% | 8.7% | 4.3% |

The generator's `has_kecleon_shop` flag is not that count: it stays set when
a layout with a shop is thrown away and rebuilt without one, so it reads
about two points high. Count the carpet (`f_in_kecleon_shop`).

## Open items

- none (built while this audit was open) #7227, the per-house trap cap:
  generator 21 (#3123) lays at most 2 traps in a house from DL 15, 1 at
  DL 12-14 and none below, and gives DL 9-11 one trap a floor. §5 records
  what was measured before it.
- #6899 done: the original's Monster House chances by floor and a 10% Kecleon
  Shop, generator 22 (§6). The trap lists and the itemless house were not part
  of the owner's answer and stay as they are.

## Sources

- [P] pmdsky-debug, commit `f26d4835ffb3db4a27298b1fbbf260737b5ab239`:
  - [`symbols/overlay29.yml`](https://github.com/UsernameFodder/pmdsky-debug/blob/f26d4835ffb3db4a27298b1fbbf260737b5ab239/symbols/overlay29.yml):
    `GetRandomSpawnTrapId` (L1553), `TryTriggerTrap` (L2770), `GenerateKecleonShop` (L10145),
    `GenerateMonsterHouse` (L10159), `MarkNonEnemySpawns` (L10307, the
    item and trap spawn conditions at L10319-L10321 and the empty house).
  - [`headers/types/dungeon_mode/dungeon.h`](https://github.com/UsernameFodder/pmdsky-debug/blob/f26d4835ffb3db4a27298b1fbbf260737b5ab239/headers/types/dungeon_mode/dungeon.h):
    `dungeon::nonstory_flag` (L545).
  - [`headers/types/dungeon_mode/dungeon_mode.h`](https://github.com/UsernameFodder/pmdsky-debug/blob/f26d4835ffb3db4a27298b1fbbf260737b5ab239/headers/types/dungeon_mode/dungeon_mode.h):
    `struct trap` (L25, the team rule), `struct floor_properties`
    (`kecleon_shop_spawn_chance` L1165, `monster_house_spawn_chance` L1166,
    `trap_density` L1179, `itemless_monster_house_chance` L1194).
  - [`headers/types/common/enums.h`](https://github.com/UsernameFodder/pmdsky-debug/blob/f26d4835ffb3db4a27298b1fbbf260737b5ab239/headers/types/common/enums.h):
    `enum dungeon_id` (`DUNGEON_DARK_HILL = 28`, L3033; Hidden Land 38,
    Temporal Tower 41, Spacial Rift 64, Dark Crater 67).
- [S] SkyTemple dungeon-eos, commit `069bffe4290b6ff746e46b112059bd5c713f36ec`:
  [`dungeon_eos/DungeonAlgorithm.py`](https://github.com/SkyTemple/dungeon-eos/blob/069bffe4290b6ff746e46b112059bd5c713f36ec/dungeon_eos/DungeonAlgorithm.py):
  `StaticParam` (L59-L66: `MH_NORMAL_SPAWN_ITEM = 7`, `MH_MIN_TRAP_DUNGEON = 28`),
  `generate_monster_house` (L1551), the house stocking (L3174-L3218), normal
  traps (L3220-L3256), `clear_safe` (L3402).
- dungeon-mystery, commit `a23726d8fb0038668bfb1f3119eb3db6ecf57d98` (upstream
  of our `shared/lib/floor-generator/`):
  <https://github.com/EpicYoshiMaster/dungeon-mystery>.
- [B] Bulbapedia dungeon pages, read through Wayback Machine snapshots dated
  2025-12-10 to 2026-12-18 (`https://web.archive.org/web/<date>/https://bulbapedia.bulbagarden.net/wiki/<Page>`):
  [Amp Plains](https://web.archive.org/web/20261121/https://bulbapedia.bulbagarden.net/wiki/Amp_Plains),
  [Northern Desert](https://web.archive.org/web/20261117/https://bulbapedia.bulbagarden.net/wiki/Northern_Desert),
  [Quicksand Cave](https://web.archive.org/web/20261125/https://bulbapedia.bulbagarden.net/wiki/Quicksand_Cave),
  [Crystal Cave](https://web.archive.org/web/20261121/https://bulbapedia.bulbagarden.net/wiki/Crystal_Cave),
  [Crystal Crossing](https://web.archive.org/web/20260404/https://bulbapedia.bulbagarden.net/wiki/Crystal_Crossing),
  [Chasm Cave](https://web.archive.org/web/20260813/https://bulbapedia.bulbagarden.net/wiki/Chasm_Cave),
  [Dark Hill](https://web.archive.org/web/20261105/https://bulbapedia.bulbagarden.net/wiki/Dark_Hill),
  [Sealed Ruin](https://web.archive.org/web/20261104/https://bulbapedia.bulbagarden.net/wiki/Sealed_Ruin),
  [Dusk Forest](https://web.archive.org/web/20260310/https://bulbapedia.bulbagarden.net/wiki/Dusk_Forest),
  [Treeshroud Forest](https://web.archive.org/web/20260727/https://bulbapedia.bulbagarden.net/wiki/Treeshroud_Forest),
  [Brine Cave](https://web.archive.org/web/20261106/https://bulbapedia.bulbagarden.net/wiki/Brine_Cave),
  [Hidden Land](https://web.archive.org/web/20251210/https://bulbapedia.bulbagarden.net/wiki/Hidden_Land),
  [Temporal Tower](https://web.archive.org/web/20260523/https://bulbapedia.bulbagarden.net/wiki/Temporal_Tower),
  [Mystery Jungle](https://web.archive.org/web/20261209/https://bulbapedia.bulbagarden.net/wiki/Mystery_Jungle_(Explorers_of_Time,_Darkness,_and_Sky)),
  [Murky Forest](https://web.archive.org/web/20260727/https://bulbapedia.bulbagarden.net/wiki/Murky_Forest),
  [Spacial Rift](https://web.archive.org/web/20261218/https://bulbapedia.bulbagarden.net/wiki/Spacial_Rift),
  [Dark Crater](https://web.archive.org/web/20261218/https://bulbapedia.bulbagarden.net/wiki/Dark_Crater),
  [Concealed Ruins](https://web.archive.org/web/20261218/https://bulbapedia.bulbagarden.net/wiki/Concealed_Ruins),
  [Zero Isle South](https://web.archive.org/web/20261105/https://bulbapedia.bulbagarden.net/wiki/Zero_Isle_South),
  [Zero Isle East](https://web.archive.org/web/20261031/https://bulbapedia.bulbagarden.net/wiki/Zero_Isle_East),
  the early story dungeons (Beach Cave to Steam Cave, the same pattern), and
  the general pages [Monster House](https://web.archive.org/web/2026/https://bulbapedia.bulbagarden.net/wiki/Monster_House)
  and [Dungeon tile](https://web.archive.org/web/20261031/https://bulbapedia.bulbagarden.net/wiki/Dungeon_tile).
