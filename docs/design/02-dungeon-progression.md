# 02 — Dungeon Progression: The 104-Dungeon Main Quest

## Shape of the main quest

- **Linear unlock chain.** One dungeon (Tiny Woods) is unlocked at the start.
  Clearing dungeon _t_ for the first time unlocks dungeon _t+1_. Previously
  cleared dungeons stay open forever (needed for revisit-recruit, missions,
  and story quests).
- **Every dungeon is 5 floors + a boss floor.** Floors 1–5 follow standard
  mystery-dungeon rules (PIGO generation, stairs, traps, items, wild spawns,
  monster houses, Kecleon shops). Stepping on floor 5's stairs leads to a
  fixed **boss floor**: a single arena room, a brief scripted interaction,
  then the fight (doc 03).
- **Dungeon 1's boss is Bidoof** (brief dialogue, then 4 Bidoof spawn).
  **Every dungeon after that has a legendary/mythical/UB boss, in strict
  National Dex order**, and the dungeon's tileset/spawn theme is chosen to
  match that boss (Articuno gets an ice dungeon, Zapdos a thunder mountain…
  — the dungeon *order* was arranged to fit the dex order, which is exactly
  how PMD1's Frosty Forest → Mt. Thunder → Mt. Blaze sequence worked).

## Dungeon registry (new data module)

New file: `shared/config/dungeon-registry.ts` — a single typed array of 104
entries, the authoritative source for everything below. This replaces the
hard-coded `FloorProperties` in `dungeon-generator.ts` (the existing
`// todo map to ui inputs`) and the debug `availableMaps` list as the source
of playable dungeons.

```ts
export interface DungeonDef {
  id: string;              // kebab-case slug, e.g. 'frosty-forest'
  index: number;           // 1..104, unlock order
  displayName: string;     // i18n key
  tileset: string;         // one of the 141 CDN tileset names
  floors: 5;               // main-quest dungeons are always 5 + boss
  boss: { species: string; dexNo: number; count?: number };  // count for Bidoof×4-style fights
  spawnTable: SpawnEntry[];        // species pool, weighted (see §5)
  weatherPool?: WeatherType[];     // floor weather candidates
  floorPropsOverride?: Partial<FloorProperties>; // density tweaks per dungeon
}
```

`DL` (dungeon level), floor enemy levels, and boss level are **derived**, not
stored (§3). Spawn tables are data-generated first (§5), hand-tuned later.

## §3 Level scaling (simple, understandable)

One linear ramp across the whole quest:

```
DL(index)        = min(100, 3 + round((index − 1) × 0.95))   // dungeon level
enemyLevel(f)    = max(1, DL − 2 + (f − 1))                  // floors 1..5 span DL−2 .. DL+2
bossLevel        = min(100, DL + 5)
recommendedLevel = DL                                        // shown on dungeon select
```

Sample points: dungeon 1 → DL 3 (Bidoof ~lvl 8 boss), dungeon 2 (Articuno) →
DL 4, dungeon 27 (Dialga) → DL 28, dungeon 54 (Kyurem) → DL 53, dungeon 80
(Melmetal) → DL 78, dungeon 104 (Pecharunt) → DL 100 (boss capped at 100).

Player XP curve (doc 03 §party) is tuned so that clearing each dungeon once,
with normal mission play, keeps the party within ±3 of `recommendedLevel`.
Enemy stats come from `@pkmn/data` at `enemyLevel`; the balance layer
(doc 01) keeps their damage in PMD pacing regardless of species.

Display grouping: dungeons are badged by team-rank bands (doc 04) —
1–10 Normal, 11–25 Bronze, 26–40 Silver, 41–55 Gold, 56–70 Diamond,
71–85 Super, 86–95 Ultra, 96–104 Master — purely cosmetic labels that make
"104 dungeons" legible on the map screen.

## §4 The full boss ↔ dungeon mapping

Rules used to build this table:
- Bosses in strict National Dex order (legendaries + mythicals + Ultra Beasts, Gen 1–9 = 103).
- Each boss gets the best thematic tileset from the 141 available; canon PMD boss locations honored where they exist (marked ©).
- Each tileset used at most once; leftovers go to the bonus pool (§6).

| # | Dungeon (display) | Tileset | Boss | Dex |
|---|---|---|---|---|
| 1 | Tiny Woods © | `TinyWoods` | Bidoof ×4 | 399 |
| 2 | Frosty Forest © | `FrostyForest` | Articuno | 144 |
| 3 | Mt. Thunder © | `MtThunder` | Zapdos | 145 |
| 4 | Mt. Blaze © | `MtBlaze` | Moltres | 146 |
| 5 | Western Cave © | `WesternCave1` | Mewtwo | 150 |
| 6 | Buried Relic © | `BuriedRelic1` | Mew | 151 |
| 7 | Lightning Field © | `LightningField` | Raikou | 243 |
| 8 | Deep Dark Crater | `DeepDarkCrater` | Entei | 244 |
| 9 | Northwind Field © | `NorthwindField` | Suicune | 245 |
| 10 | Surrounded Sea © | `SurroundedSea` | Lugia | 249 |
| 11 | Mt. Faraway © | `MtFaraway2` | Ho-Oh | 250 |
| 12 | Purity Forest © | `PurityForest2` | Celebi | 251 |
| 13 | Aegis Cave — Rock © | `RockAegisCave` | Regirock | 377 |
| 14 | Aegis Cave — Ice © | `IceAegisCave` | Regice | 378 |
| 15 | Aegis Cave — Steel © | `SteelAegisCave` | Registeel | 379 |
| 16 | Pitfall Valley © | `PitfallValley1` | Latias | 380 |
| 17 | Northern Range © | `NorthernRange1` | Latios | 381 |
| 18 | Stormy Sea © | `StormySea1` | Kyogre | 382 |
| 19 | Magma Cavern © | `MagmaCavern2` | Groudon | 383 |
| 20 | Sky Tower © | `SkyTower` | Rayquaza | 384 |
| 21 | Wish Cave © | `WishCave1` | Jirachi | 385 |
| 22 | Meteor Cave © | `MeteorCave` | Deoxys | 386 |
| 23 | Foggy Forest © | `FoggyForest` | Uxie | 480 |
| 24 | Quicksand Cave © | `QuicksandCave` | Mesprit | 481 |
| 25 | Crystal Crossing © | `CrystalCrossing` | Azelf | 482 |
| 26 | Temporal Tower © | `TemporalTower` | Dialga | 483 |
| 27 | Spacial Rift © | `SpacialRift1` | Palkia | 484 |
| 28 | Magma Cavern Pit | `MagmaCavern3` | Heatran | 485 |
| 29 | Concealed Ruins | `ConcealedRuins` | Regigigas | 486 |
| 30 | World Abyss © | `WorldAbyss2` | Giratina | 487 |
| 31 | The Nightmare © | `TheNightmare` | Cresselia | 488 |
| 32 | Miracle Sea © | `MiracleSea` | Phione | 489 |
| 33 | Waterfall Pond | `WaterfallPond` | Manaphy | 490 |
| 34 | Dark Crater © | `DarkCrater` | Darkrai | 491 |
| 35 | Sky Peak Summit © | `SkyPeakSummitPass` | Shaymin | 492 |
| 36 | Hidden Land © | `HiddenLand` | Arceus | 493 |
| 37 | Final Maze | `FinalMaze2` | Victini | 494 |
| 38 | Mt. Steel Depths | `MtSteel2` | Cobalion | 638 |
| 39 | Great Canyon | `GreatCanyon` | Terrakion | 639 |
| 40 | Lush Prairie | `LushPrairie` | Virizion | 640 |
| 41 | Sky Peak Pass | `SkyPeak4thPass` | Tornadus | 641 |
| 42 | Amp Plains © | `AmpPlains` | Thundurus | 642 |
| 43 | Wyvern Hill | `WyvernHill` | Reshiram | 643 |
| 44 | Far Amp Plains © | `FarAmpPlains` | Zekrom | 644 |
| 45 | Northern Desert © | `NorthernDesert1` | Landorus | 645 |
| 46 | Vast Ice Mountain © | `VastIceMountain` | Kyurem | 646 |
| 47 | Craggy Coast © | `CraggyCoast` | Keldeo | 647 |
| 48 | Mystifying Forest © | `MystifyingForest` | Meloetta | 648 |
| 49 | Darknight Relic © | `DarknightRelic` | Genesect | 649 |
| 50 | Treeshroud Forest © | `TreeshroudForest1` | Xerneas | 716 |
| 51 | Dark Wasteland © | `DarkWasteland` | Yveltal | 717 |
| 52 | Southern Cavern © | `SouthernCavern1` | Zygarde | 718 |
| 53 | Crystal Cave © | `CrystalCave1` | Diancie | 719 |
| 54 | Deep Sealed Ruin © | `DeepSealedRuin` | Hoopa | 720 |
| 55 | Steam Cave © | `SteamCave` | Volcanion | 721 |
| 56 | Electric Maze | `ElectricMaze` | Tapu Koko | 785 |
| 57 | Joyous Tower © | `JoyousTower` | Tapu Lele | 786 |
| 58 | Grass Maze | `GrassMaze` | Tapu Bulu | 787 |
| 59 | Water Maze | `WaterMaze` | Tapu Fini | 788 |
| 60 | Sky Peak 7th Pass | `SkyPeak7thPass` | Cosmog | 789 |
| 61 | Spacial Cliffs © | `SpacialCliffs` | Cosmoem | 790 |
| 62 | Solar Cave © | `SolarCave1` | Solgaleo | 791 |
| 63 | Moonlit Courtyard © | `MoonlitCourtyard` | Lunala | 792 |
| 64 | Poison Maze | `PoisonMaze` | Nihilego | 793 |
| 65 | Southern Jungle © | `SouthernJungle` | Buzzwole | 794 |
| 66 | Mystery Jungle © | `MysteryJungle1` | Pheromosa | 795 |
| 67 | Thunderwave Cave © | `ThunderwaveCave` | Xurkitree | 796 |
| 68 | Hidden Highland © | `HiddenHighland` | Celesteela | 797 |
| 69 | Treeshroud Thicket | `TreeshroudForest2` | Kartana | 798 |
| 70 | Murky Cave © | `MurkyCave` | Guzzlord | 799 |
| 71 | Dark Hill © | `DarkHill1` | Necrozma | 800 |
| 72 | Buried Relic Vault | `BuriedRelic2` | Magearna | 801 |
| 73 | Murky Forest © | `MurkyForest` | Marshadow | 802 |
| 74 | Chasm Cave © | `ChasmCave1` | Poipole | 803 |
| 75 | Chasm Cave Depths | `ChasmCave2` | Naganadel | 804 |
| 76 | Rock Maze | `RockMaze` | Stakataka | 805 |
| 77 | Dark Hill Summit | `DarkHill2` | Blacephalon | 806 |
| 78 | Northern Range Peak | `NorthernRange2` | Zeraora | 807 |
| 79 | Mt. Steel © | `MtSteel1` | Meltan ×4 | 808 |
| 80 | Deep Boulder Quarry © | `DeepBoulderQuarry` | Melmetal | 809 |
| 81 | Howling Forest © | `HowlingForest1` | Zacian | 888 |
| 82 | Howling Forest Depths | `HowlingForest2` | Zamazenta | 889 |
| 83 | Barren Valley © | `BarrenValley` | Eternatus | 890 |
| 84 | Mt. Travail © | `MtTravail` | Kubfu | 891 |
| 85 | Mt. Horn © | `MtHorn` | Urshifu | 892 |
| 86 | Mystery Jungle Depths | `MysteryJungle2` | Zarude | 893 |
| 87 | Sealed Ruin © | `SealedRuin` | Regieleki | 894 |
| 88 | Southern Cavern Pit | `SouthernCavern2` | Regidrago | 895 |
| 89 | Snow Path © | `SnowPath` | Glastrier | 896 |
| 90 | Dusk Forest © | `DuskForest1` | Spectrier | 897 |
| 91 | Apple Woods © | `AppleWoods` | Calyrex | 898 |
| 92 | Tiny Meadow © | `TinyMeadow` | Enamorus | 905 |
| 93 | Deep Dusk Forest © | `DeepDuskForest1` | Wo-Chien | 1001 |
| 94 | Ice Maze | `IceMaze` | Chien-Pao | 1002 |
| 95 | Desert Region © | `DesertRegion` | Ting-Lu | 1003 |
| 96 | Golden Chamber © | `GoldenChamber` | Chi-Yu | 1004 |
| 97 | Deep Limestone Cavern © | `DeepLimestoneCavern` | Koraidon | 1007 |
| 98 | Future Temporal Tower | `FutureTemporalTower` | Miraidon | 1008 |
| 99 | Rock Path © | `RockPathTDS` | Okidogi | 1014 |
| 100 | Side Path © | `SidePath` | Munkidori | 1015 |
| 101 | Forest Path © | `ForestPath` | Fezandipiti | 1016 |
| 102 | Uproar Forest © | `UproarForest` | Ogerpon | 1017 |
| 103 | Crystal Cave Depths | `CrystalCave2` | Terapagos | 1024 |
| 104 | Silent Chasm © | `SilentChasm` | Pecharunt | 1025 |

Theme notes worth keeping (they inform dialogue/story writing): Solgaleo in
*Solar Cave* and Lunala in *Moonlit Courtyard*; Zacian/Zamazenta as the twin
*Howling Forest* wolves; Kubfu training on *Mt. Travail*; Calyrex ruling
*Apple Woods*' harvest; Chi-Yu hoarding the *Golden Chamber*; the Loyal Three
ambushing travelers on the three *Path* dungeons; Koraidon/Terapagos deep in
crystal caverns (Area Zero flavor); Miraidon in the *future* Temporal Tower;
Meltan ×4 mirrors the Bidoof ×4 opener as a mid-game callback gag. Weak-boss
mythicals (Cosmog, Phione, Meltan) are gimmick encounters, not stat walls
(doc 03).

## §5 Spawn tables (which Pokémon live where)

Generate first, tune later. A build-time script
(`scripts/generate-spawn-tables.ts`) produces each dungeon's `SpawnEntry[]`
from rules, committed as generated data so it can be hand-edited afterwards:

1. **Type affinity from tileset theme.** Each tileset gets 1–3 theme tags
   (water, fire, ice, electric, ground, cave, forest, ruin, sky, spooky,
   space…) in a small hand-written map (~141 lines, one-time). A dungeon's
   pool = species whose typing matches its tags.
2. **Level band.** Only species whose evolution stage suits the DL:
   basic forms at DL<20, mid stages 15–55, final stages 45+. (Use
   `@pkmn/data` evolution chains.)
3. **BST guardrail.** Exclude species with BST > 540 from regular spawns
   (pseudo-legendary finals appear only in DL 80+ dungeons).
4. **Pool size 8–12 species** per dungeon, weighted; 1–2 "rare" entries at
   low weight for recruit-hunting flavor.
5. **No legendaries/mythicals/UBs in wild spawns** — bosses only.

This is how "all the Pokémon" get used: ~1000 species distributed across 104
themed dungeons by type/stage/BST, with every species appearing somewhere
(script asserts full coverage and prints orphans to assign manually).

## §6 Bonus pool (unused tilesets)

~37 tilesets remain (BeachCave, DrenchedBluff, MtBristle, LapisCave,
WaterfallCave, BrineCave, LowerBrineCave, StormySea2, IcicleForest, MtFreeze,
MtThunderPeak, TemporalSpire, FutureTemporalSpire, VastIceMountainPeak,
DarkIceMountain(+Peak), PurityForest4/6/7, ZeroIsle×4, QuicksandPit,
NorthernDesert2, WesternCave2, WishCave2, MtFaraway4, BuriedRelic3,
LimestoneCavern, DuskForest2, DeepDuskForest2, RescueTeamMaze, RockPathRB,
and the Test/Unused variants). Reserved for:

- **Mission-only dungeons** — daily bulletin missions can point at bonus
  dungeons so the board doesn't only reuse story dungeons (doc 05).
- **Challenge dungeons (post-game)** — e.g. *Zero Isle* (no items brought in),
  *Purity Forest* deep-run (level-1 entry), multi-tileset long dungeons
  (10–20 floors switching tileset every 5).
- `TestDungeon` and `*Unused*` tilesets stay dev-only.

## §7 Validation scripts (must exist before content lock)

- `scripts/validate-dungeon-registry.ts`:
  - every tileset in the registry exists on the CDN (`dungeon-atlas.png/json` HEAD check);
  - every boss dex number has a sprite directory (IDs are 4-digit, ≤1025);
  - no duplicate tilesets; indexes are 1..104 contiguous.
  - On sprite failure: report — the fix is swapping that boss's dungeon into the bonus pool and renumbering, a content decision, not an auto-fix.
- Wire into CI (`pnpm validate:content`).

## Definition of done (M2, progression part)

- [ ] `dungeon-registry.ts` with all 104 entries + derived DL helpers
- [ ] Generator consumes registry (floors, spawn table, weather, boss floor hook)
- [ ] Linear unlock chain read from save data; dungeon-select lists unlocked dungeons with recommended level
- [ ] Spawn-table generation script + coverage assertion
- [ ] Registry/CDN/sprite validation script in CI
