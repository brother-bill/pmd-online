# 3D home room surfaces: the grading pass

Part of #4727 (T3, #4732). Every tileset's wall and floor swatch, graded by
looking at it in the woven 3D room (T2, #4730), never from its name. The
grades are `SWATCH_FIT` in `src/app/shared/config/swatch-fit.config.ts`;
this file is the reason for each one.

## How the rooms were rendered

`scripts/capture-home-3d-surfaces.cjs --section both --title woven` over all
104 tilesets, on the e2e build of this branch before any grade changed (an
`unsuited` swatch is refused by the editor, so the capture had to come
first): the empty tier-2 room, 3D editor open, the stage camera's default
framing, 1280x720 at DPR 1 under SwiftShader. Every apply returned
`applied` (`woven/capture.json`). The labeled room sheets are
[`woven/sheet-both-01.jpg`](woven/sheet-both-01.jpg) to `-05`; the full-size
shots stay under `dist/home-surfaces-woven` (not committed).

[`kept/`](kept/) is every swatch still offered, cut out of those shots by
`scripts/home-surfaces-kept-sheets.cjs`: the back wall's face for a wall, the
back half of the floor for a floor, `best` first.

## The bar

- **A wall reads as a wall.** No open ground, foliage or water standing
  upright: a hedge, a row of treetops, tall grass, cloud, sea, flame or lava
  on the face is `unsuited`. Rock, masonry, brick, timber, plaster-like
  snow or sand, and crystal (it is rock) are walls.
- **A floor reads as ground indoors.** Paving, cobbles, flagstone, packed
  earth, sand, stone and ice that reads as slate or marble are floors. Water,
  sky, a void and a lawn or meadow (grass as the ground itself, not tufts on
  earth) are `unsuited`.
- **No visible repetition grid** at the default zoom. T1's survey names the
  thin ones: SurroundedSea, StormySea1 and MiracleSea have one floor middle
  (each is water and `unsuited` anyway), SouthernCavern1 one wall middle
  (grass blades, `unsuited`), and RockMaze, WaterMaze and PoisonMaze two wall
  middles (RockMaze's courses read as courses and stay; the other two are
  grass).
- **No clipped tiles or misaligned seams.** None was seen in any of the 104
  rooms: the weave is exactly two tiles tall on each wall face (T2's second
  review), so this bar removed nothing.
- **`best`** leads the shelf: a built or dressed surface (masonry, brick,
  logs, laid paving) that would suit any room. **`fine`** is offered after
  it: sound, but rougher, darker or busier.

## Totals

| | best | fine | unsuited | offered |
|---|---|---|---|---|
| Wall | 17 | 39 | 48 | 56 |
| Floor | 9 | 70 | 25 | 79 |

## The three reviews of the kept sheets

1. **Walls at sheet scale.** WyvernHill's and TinyMeadow's walls carry grass
   or leaf sprigs along every cell, which the room shot had hidden at its
   size: `best` → `fine`. CrystalCave2's crystal wall had been cut as a
   geode while CrystalCave1, CrystalCrossing and SouthernCavern2, the same
   crystal rock, were kept: `unsuited` → `fine`, so like is graded like.
2. **Floors at sheet scale.** The first floor cut took the room's middle,
   where the player stands, and the door posts; it now takes the floor's
   back half. FarAmpPlains', GrassMaze's and AppleWoods' floors read as a
   field or meadow once seen side by side with the earthen floors: `fine` →
   `unsuited`. MtSteel1's floor is nearly flat orange: `best` → `fine`.
3. **Everything again, after those changes.** TinyMeadow's leaf sprigs sit
   one per cell on both bands, a grid as well as foliage: `fine` →
   `unsuited`. Nothing else moved. IceMaze's icicle frieze also repeats per
   cell but reads as a border on an ice wall, so it stays `fine`.

## Every tileset

Registry order. Each line is what the room shows.

| Tileset | Wall | Why | Floor | Why |
|---|---|---|---|---|
| TinyWoods | unsuited | grass band stands upright over the dirt cliff: a hedge, not a wall | fine | sandy dirt with scattered leaf sprigs, reads as an earthen floor |
| FrostyForest | unsuited | a row of frosted trees stands up the face, one per cell | fine | pale snow-crust ground reads as a marbled floor; brown patches scatter |
| MtThunder | fine | cream rock with a violet stone band, reads as plaster over stone | fine | blue-gray pebble stone; dry grass tufts are accents |
| MtBlaze | fine | gray rock face, lava flecks only along the foot and rim | fine | rose cracked earth, even and quiet |
| WesternCave1 | unsuited | a flowering hedge, pink blooms in a row per cell | fine | flagstone paving; weed sprigs scatter across it |
| BuriedRelic1 | unsuited | standing yellow straw over a stone foot, grass upright | best | sandstone cobbles, a paved interior floor with no grid |
| LightningField | unsuited | golden wheat bushes, one per cell in two rows | fine | cracked brown earth; gray stones with leaves as accents |
| DeepDarkCrater | unsuited | black face with flames and lava along both bands | fine | blue cobbles with red glowing seams, volcanic but a floor |
| NorthwindField | unsuited | a bank of white cloud over a spiky sand ridge: open sky standing up | fine | rose pebbles; yellow flowers and sprigs scatter |
| SurroundedSea | unsuited | icy breaking water stands up the face | unsuited | open sea water, one animated variant that repeats per cell |
| MtFaraway2 | fine | a white face between dark icicle bands, reads as a frosted plaster wall | unsuited | frozen pond swirls with reeds standing out of the ice |
| PurityForest2 | unsuited | a jungle hedge of broad leaves over a root band | fine | warm sand with palm sprouts and pits, an earthen floor |
| RockAegisCave | best | olive dressed stone over a block plinth, a masonry wall | fine | dark mossy cobbles, sound but gloomy |
| IceAegisCave | best | teal dressed stone over a block plinth, a masonry wall | fine | dark teal cobbles with soot marks |
| SteelAegisCave | best | gray dressed stone over a block plinth, a masonry wall | fine | charcoal cobbles with rust flecks |
| PitfallValley1 | best | stacked log ends, reads as a log-cabin wall; berries are small accents | fine | sandy earth with grass tufts and twigs |
| NorthernRange1 | fine | a dark olive face between pale stone bands, reads as a painted wall with trim | fine | mottled green moss stone; round hollows scatter |
| StormySea1 | unsuited | deep sea water standing up the face | unsuited | open sea water |
| MagmaCavern2 | unsuited | a row of flames burns along the foot of every cell | fine | gray-green cracked rock |
| SkyTower | unsuited | a bank of cloud, open sky standing up | unsuited | cloud tops with blue sky between: no ground at all |
| WishCave1 | best | cream brick courses, a built wall with a quiet top band | fine | blue brick paving with pink and green bricks; dark cracks blot it |
| MeteorCave | fine | pale pink cratered stone, reads as rough stucco | fine | cratered tan earth, even all over |
| FoggyForest | unsuited | misty shrubs stand in a row, one per cell | fine | rose marbled ground; orange flower clumps scatter |
| QuicksandCave | fine | ochre sandstone strata, a rock-cut wall | fine | rippled sand with vine sprigs |
| CrystalCrossing | fine | blue crystal shards in two bands with tan boulders, reads as a crystal-lined wall | best | lavender flagstones, a laid stone floor |
| TemporalTower | best | pale green stone blocks with fine cracks, a tower's masonry | best | terracotta brick paving; darker worn patches scatter |
| SpacialRift1 | fine | gray pitted stone face | fine | dark green mottled stone, quiet but gloomy |
| MagmaCavern3 | unsuited | molten lava runs along both bands | fine | dark red cobbles with glowing seams |
| ConcealedRuins | unsuited | yellow roots and vines climb over the face | fine | olive cobbles with sprouts |
| WorldAbyss2 | unsuited | neon swirls on black, a void rather than a wall | unsuited | a dark starfield with sparkles: no ground to stand on |
| TheNightmare | fine | pale violet wavy face, reads as a dreamlike plaster wall | unsuited | rippling violet like deep water |
| MiracleSea | fine | sand with a diagonal ripple, reads as a striped wallpaper | unsuited | shallow sea water |
| WaterfallPond | unsuited | blue fronds and green sprouts, foliage standing up | unsuited | shallow water over blue stones |
| DarkCrater | unsuited | lava runs along both bands of a black face | fine | plum cobbles with red flecks |
| SkyPeakSummitPass | best | gray fieldstone laid in courses, a rubble-stone wall | fine | charcoal cobbles, even and dark |
| HiddenLand | unsuited | a grass hedge over a stony ridge | unsuited | an open lawn with flowers, outdoor ground |
| FinalMaze2 | unsuited | a leafy hedge over a red earth band | unsuited | an open lawn with red flowers |
| MtSteel2 | fine | pale gray-green rock between jagged dark bands, a cave wall | best | gray-green cobbles laid close, a paved floor |
| GreatCanyon | fine | ochre sandstone with red cracks, a canyon rock wall; sprouts are tiny | fine | pale sandy earth with grass tufts |
| LushPrairie | unsuited | a teal leaf hedge over a red earth band | unsuited | an open meadow with flowers |
| SkyPeak4thPass | unsuited | a clipped green hedge | unsuited | an open lawn with flowers and pebbles |
| AmpPlains | fine | gray layered rock, a cliff-cut wall | fine | tan gravel with scattered gray stones |
| WyvernHill | fine | rose cobbles laid like scales, a stone wall; grass sprouts line the foot of every cell | unsuited | a lawn with bare earth patches |
| FarAmpPlains | fine | tan layered rock, a cliff-cut wall | unsuited | olive grass with stones and pits: at the default zoom it reads as a field |
| NorthernDesert1 | fine | orange sandstone with dark root cracks along the foot | fine | pale rippled sand with small bones |
| VastIceMountain | fine | gray pebble rubble, a rough stone wall | fine | blue-gray slate with a wavy grain |
| CraggyCoast | fine | a dark plum face between brown rock bands | fine | blue-gray pebble stone, reads as a pebbled floor |
| MystifyingForest | unsuited | a leaf hedge over a root band | fine | red-brown earth; blue flowers and weeds scatter |
| DarknightRelic | best | golden brick over a timber lattice plinth, a built wall | fine | sandy floor with small stones |
| TreeshroudForest1 | unsuited | a row of treetops | unsuited | an open lawn with red sprouts and bare patches |
| DarkWasteland | fine | gray rock between dark root bands, a cave wall | fine | charcoal ash ground with pebble marks |
| SouthernCavern1 | unsuited | violet and green grass blades in two rows; one middle variant, so the bands repeat per cell | fine | pale stone with lichen discs and cracks |
| CrystalCave1 | fine | violet crystal shards in two bands; green leaves are small accents | fine | lavender mottled stone |
| DeepSealedRuin | best | rose fieldstone laid in courses, moss only at the foot | fine | blue-gray cobbles with moss |
| SteamCave | unsuited | orange flames lick along both bands | fine | amber pebble cobbles with sprigs |
| ElectricMaze | best | cream brick over a railing plinth, a built wall | best | gray cobbles with square inlaid plates, a laid floor |
| JoyousTower | best | white dressed stone with a carved emblem, a tower hall | best | rose star-lattice tile, reads as a patterned hall floor |
| GrassMaze | unsuited | a leafy hedge in two rows | unsuited | olive ground under dense grass tufts: a meadow, not a room |
| WaterMaze | unsuited | tall grass standing up the face | unsuited | pond water with lily pads |
| SkyPeak7thPass | fine | a white snow face between plum rock bands, a plastered look | fine | packed snow with footprints and twigs |
| SpacialCliffs | fine | gray stone with dark drip bands at the foot | fine | charcoal stone with faint scratches |
| SolarCave1 | unsuited | a grass fringe climbs the foot and rim of an olive face | best | salmon cobbles, a warm laid floor |
| MoonlitCourtyard | unsuited | a teal leaf hedge | unsuited | blue night lawn with flowers, an outdoor sward |
| PoisonMaze | unsuited | tall yellow grass standing up the face | unsuited | purple poison water with lily pads |
| SouthernJungle | unsuited | a jungle hedge over a root band | unsuited | a dark lawn with fallen leaves |
| MysteryJungle1 | unsuited | a thick leaf hedge | fine | red-brown earth with purple flowers and weeds |
| ThunderwaveCave | fine | cream cracked plaster between rust rock bands | fine | orange flagstone; teal grass clumps scatter |
| HiddenHighland | unsuited | a leaf hedge over a golden root band | unsuited | a teal lawn with flowers and weeds |
| TreeshroudForest2 | unsuited | a row of treetops with purple flowers | fine | brown earth with flowering sprouts |
| MurkyCave | unsuited | brown roots climb a dark face over a carved band | fine | olive mossy cobbles with root cracks |
| DarkHill1 | fine | gray-violet stone between dark thorn bands | fine | dark teal cobbles with faint red flecks |
| BuriedRelic2 | best | cream sandstone blocks, a vault's masonry | best | tan cobbles with inset grate plates, a laid floor |
| MurkyForest | unsuited | a row of dark treetops | fine | plum leaf-litter ground, even and dark |
| ChasmCave1 | unsuited | a black void with a fringe of stalactites: open dark, no face | fine | mauve rough stone |
| ChasmCave2 | unsuited | a black void with blue icicles along the rim | fine | slate-blue rough stone |
| RockMaze | fine | pale cobble bands over a dark rock face; two middle variants, the bands read as courses | fine | sandy brown rippled earth |
| DarkHill2 | fine | a teal mottled face between dark blue thorn bands | fine | olive-gray stone with blue puddle marks |
| NorthernRange2 | fine | cream cratered stone with violet trim bands | fine | gray-green cratered stone |
| MtSteel1 | fine | a dark olive face between pale jagged rock bands | fine | amber cobbles, warm but nearly flat at the default zoom |
| DeepBoulderQuarry | fine | a maroon face between rose rock bands, a quarry wall | fine | maroon cratered stone |
| HowlingForest1 | unsuited | a leaf hedge with pink blooms | fine | brown earth with twigs and sprouts |
| HowlingForest2 | unsuited | olive roots and vines over a dark face | fine | gray-brown cobbles with moss |
| BarrenValley | best | gray fieldstone laid in courses, a rubble-stone wall | fine | gray flagstone with cracks, cold but sound |
| MtTravail | fine | cream face between violet and rust crystal-spike bands | fine | brown gravel with green tufts |
| MtHorn | fine | tan stucco between plum rock bands | fine | gray gravel with fern sprigs |
| MysteryJungle2 | unsuited | glowing green ripples on a dark face, like swamp water standing up | unsuited | a dark lawn with blue mushrooms |
| SealedRuin | best | olive fieldstone laid in courses, a rubble-stone wall | fine | ochre cobbles with dark cracks |
| SouthernCavern2 | fine | ruby crystal blocks in two bands; amber shards are small accents | fine | pale pink stone with violet crystal chips |
| SnowPath | fine | a white snow face between straw-fringe bands, a plastered look | fine | pale blue swirled ice, reads as a marbled floor; no water edge shows |
| DuskForest1 | unsuited | a row of dark fern fronds | fine | dark loam with sprouts and stumps |
| AppleWoods | unsuited | an apple hedge with red fruit | unsuited | grass and pink blooms over orange leaf litter: a meadow |
| TinyMeadow | unsuited | stacked log ends, but a leaf sprig sits on every cell of both bands: foliage on a grid | unsuited | an open lawn with red flowers |
| DeepDuskForest1 | unsuited | a row of dark fern fronds | fine | brown loam with violet flowers |
| IceMaze | fine | pale ice face with a diamond frost pattern, reads as a patterned wallpaper | fine | blue-gray streaked ice with cracks, like slate |
| DesertRegion | fine | yellow sandstone with root cracks, a rock-cut wall | fine | pale rippled sand with bones |
| GoldenChamber | best | gold nugget masonry, a treasure-vault wall | fine | dark ore-flecked earth with blue crystals |
| DeepLimestoneCavern | fine | brown cobble bands with blue mineral flecks over a dark face | fine | tan earth with dark cracks |
| FutureTemporalTower | best | gray dressed stone with cracks, a tower's masonry | best | charcoal brick paving, a laid floor |
| RockPathTDS | fine | rose rock bands over a maroon face, moss small | fine | violet mottled stone with pink pebbles |
| SidePath | fine | a plum face between orange straw bands | fine | pale rippled sand |
| ForestPath | unsuited | a leafy hedge in two rows | unsuited | an open lawn with flower petals |
| UproarForest | unsuited | a yellow-green leaf hedge | fine | ochre earth with dry grass tufts |
| CrystalCave2 | fine | ruby and blue crystal spikes in two bands over a dark face: rock, as CrystalCave1 and CrystalCrossing | fine | rose cracked stone, an even floor |
| SilentChasm | best | cream sandstone cells laid like masonry | fine | orange earth with cracks and grass sprigs |
