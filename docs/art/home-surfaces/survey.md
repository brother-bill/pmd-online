# 3D home room surfaces: atlas survey

Written by `pnpm run survey:home-surfaces` (`scripts/survey-home-surfaces.ts`) from the live CDN (`https://assets.tahatime.com`).
Part of #4727 (T1). Evidence only: nothing the game draws changed.

## Which frame is the solid middle

**Index 7 is the solid middle; index 0 is a corner.** The 47-rule table in
`DungeonTileSelector` gives index 7 for a cell whose eight neighbors are all
its own terrain, and index 0 for one whose east, south and south-east
neighbors are (a mass's top-left corner). The cut agrees, in all five rows of
[`before/index-0-vs-7.png`](before/index-0-vs-7.png):

- wall 0 carries the wall's rim along its top and left sides, and only its
  bottom-right is the open texture; wall 7 is that texture edge to edge;
- floor 0 differs from floor 7 only toward its top and left (pebbles, a rim
  or shading where the wall would meet it); its bottom-right quarter matches
  floor 7 in every row (measured: no pixel off by more than 30 in summed RGB);
- wall 13 has its rim along the bottom (open to the south) and wall 1 along
  the top (open to the north): the two straight edges a wall face needs.

So `home-3d-art.ts`, `interior-set.ts` and `gate-thumb.ts`, which draw `_0`
as "the solid middle", draw a top-left corner tile on a grid. T2 (#4730) and
T6 (#4731) read this.

![Wall 0, wall 7, wall 13, wall 1, floor 0, floor 7, variant 0, at 4x](before/index-0-vs-7.png)

Rows, top to bottom: TinyWoods, MtBlaze, FrostyForest, BuriedRelic1, SurroundedSea. Columns, left to right: wall 0, wall 7, wall 13, wall 1, floor 0, floor 7
(variant 0, each tile at 4x).

## The indices

From `DungeonTileSelector.getTileIndexFromMask`, pinned by `home-3d-surface-frames.spec.ts`:

| Role | Mask | Index |
|---|---|---|
| Solid middle | all eight neighbors | 7 |
| Edge open to the south (a wall face's bottom) | NW, N, NE, W, E | 13 |
| Edge open to the north (a wall face's top) | W, E, SW, S, SE | 1 |

## Every tileset

104 tilesets. "Middles" is how many variants carry the solid middle; an edge column
reads index ✓ when variant 0 or any other carries it; "Animated" lists which of the three
indices animate in any variant. The per-variant lists are in [`survey.json`](survey.json).

| Tileset | Tile px | Wall middles | Wall S edge | Wall N edge | Wall animated | Floor middles | Floor S edge | Floor N edge | Floor animated |
|---|---|---|---|---|---|---|---|---|---|
| TinyWoods | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 2 | 13 ✓ | 1 ✓ | — |
| FrostyForest | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 2 | 13 ✓ | 1 ✓ | — |
| MtThunder | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 2 | 13 ✓ | 1 ✓ | — |
| MtBlaze | 24×24 | 3 | 13 ✓ | 1 ✓ | 1, 13 | 2 | 13 ✓ | 1 ✓ | — |
| WesternCave1 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| BuriedRelic1 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| LightningField | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 2 | 13 ✓ | 1 ✓ | — |
| DeepDarkCrater | 24×24 | 3 | 13 ✓ | 1 ✓ | 1, 7, 13 | 3 | 13 ✓ | 1 ✓ | 1, 7, 13 |
| NorthwindField | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 2 | 13 ✓ | 1 ✓ | — |
| SurroundedSea | 24×24 | 3 | 13 ✓ | 1 ✓ | 1, 13 | 1 | 13 ✓ | 1 ✓ | 1, 7, 13 |
| MtFaraway2 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| PurityForest2 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| RockAegisCave | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| IceAegisCave | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| SteelAegisCave | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| PitfallValley1 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| NorthernRange1 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 2 | 13 ✓ | 1 ✓ | — |
| StormySea1 | 24×24 | 3 | 13 ✓ | 1 ✓ | 1, 13 | 1 | 13 ✓ | 1 ✓ | 1, 7, 13 |
| MagmaCavern2 | 24×24 | 3 | 13 ✓ | 1 ✓ | 1, 7, 13 | 2 | 13 ✓ | 1 ✓ | — |
| SkyTower | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 2 | 13 ✓ | 1 ✓ | — |
| WishCave1 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| MeteorCave | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 2 | 13 ✓ | 1 ✓ | — |
| FoggyForest | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| QuicksandCave | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| CrystalCrossing | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| TemporalTower | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| SpacialRift1 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| MagmaCavern3 | 24×24 | 3 | 13 ✓ | 1 ✓ | 1, 7, 13 | 3 | 13 ✓ | 1 ✓ | 1, 7, 13 |
| ConcealedRuins | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| WorldAbyss2 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| TheNightmare | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| MiracleSea | 24×24 | 3 | 13 ✓ | 1 ✓ | 1, 13 | 1 | 13 ✓ | 1 ✓ | 1, 7, 13 |
| WaterfallPond | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| DarkCrater | 24×24 | 3 | 13 ✓ | 1 ✓ | 1, 7, 13 | 3 | 13 ✓ | 1 ✓ | 1, 7, 13 |
| SkyPeakSummitPass | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| HiddenLand | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| FinalMaze2 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| MtSteel2 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| GreatCanyon | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| LushPrairie | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| SkyPeak4thPass | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| AmpPlains | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| WyvernHill | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| FarAmpPlains | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| NorthernDesert1 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| VastIceMountain | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| CraggyCoast | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| MystifyingForest | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| DarknightRelic | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| TreeshroudForest1 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| DarkWasteland | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| SouthernCavern1 | 24×24 | 1 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| CrystalCave1 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| DeepSealedRuin | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| SteamCave | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| ElectricMaze | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| JoyousTower | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| GrassMaze | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 2 | 13 ✓ | 1 ✓ | — |
| WaterMaze | 24×24 | 2 | 13 ✓ | 1 ✓ | 1, 13 | 3 | 13 ✓ | 1 ✓ | 1, 7, 13 |
| SkyPeak7thPass | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| SpacialCliffs | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| SolarCave1 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| MoonlitCourtyard | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| PoisonMaze | 24×24 | 2 | 13 ✓ | 1 ✓ | 1, 13 | 3 | 13 ✓ | 1 ✓ | 1, 7, 13 |
| SouthernJungle | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| MysteryJungle1 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| ThunderwaveCave | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| HiddenHighland | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| TreeshroudForest2 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| MurkyCave | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| DarkHill1 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| BuriedRelic2 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| MurkyForest | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| ChasmCave1 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| ChasmCave2 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| RockMaze | 24×24 | 2 | 13 ✓ | 1 ✓ | — | 2 | 13 ✓ | 1 ✓ | — |
| DarkHill2 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| NorthernRange2 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 2 | 13 ✓ | 1 ✓ | — |
| MtSteel1 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| DeepBoulderQuarry | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 2 | 13 ✓ | 1 ✓ | — |
| HowlingForest1 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| HowlingForest2 | 24×24 | 3 | 13 ✓ | 1 ✓ | 1, 7, 13 | 3 | 13 ✓ | 1 ✓ | 1, 7, 13 |
| BarrenValley | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| MtTravail | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| MtHorn | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| MysteryJungle2 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| SealedRuin | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| SouthernCavern2 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| SnowPath | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 2 | 13 ✓ | 1 ✓ | — |
| DuskForest1 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| AppleWoods | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| TinyMeadow | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| DeepDuskForest1 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| IceMaze | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 2 | 13 ✓ | 1 ✓ | — |
| DesertRegion | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 2 | 13 ✓ | 1 ✓ | — |
| GoldenChamber | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| DeepLimestoneCavern | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| FutureTemporalTower | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| RockPathTDS | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| SidePath | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| ForestPath | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| UproarForest | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 2 | 13 ✓ | 1 ✓ | — |
| CrystalCave2 | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |
| SilentChasm | 24×24 | 3 | 13 ✓ | 1 ✓ | — | 3 | 13 ✓ | 1 ✓ | — |

## Totals

- **wall**: solid-middle variants: 100 tilesets have 3, 3 tilesets have 2, 1 tileset has 1. The south edge in 104 of 104,
  the north edge in 104 of 104; animated at one of the three indices in 11 (MtBlaze, DeepDarkCrater, SurroundedSea, StormySea1, MagmaCavern2, MagmaCavern3, MiracleSea, DarkCrater, WaterMaze, PoisonMaze, HowlingForest2).
- **floor**: solid-middle variants: 83 tilesets have 3, 18 tilesets have 2, 3 tilesets have 1. The south edge in 104 of 104,
  the north edge in 104 of 104; animated at one of the three indices in 9 (DeepDarkCrater, SurroundedSea, StormySea1, MagmaCavern3, MiracleSea, DarkCrater, WaterMaze, PoisonMaze, HowlingForest2).

## Before captures

[`before/`](before/) holds the 3D room as it drew each swatch on the day of this survey
(`scripts/capture-home-3d-surfaces.cjs`): contact sheets `sheet-both-NN.jpg`, each room
wearing one tileset's wall AND floor swatch, so every wall and floor swatch is on a sheet;
and `capture.json` with what each apply returned. They are the "before" the later tickets
compare against.
