# 3D models: material response, albedo and texel density

Parent #4819. Every shipped `MODEL_REGISTRY` row (353), at every tier the
CDN's `models/manifest.json` lists for it (all three for every row: 1,059
files), read by `pnpm run measure:model-materials`
(`scripts/measure-model-materials.ts`, its spec beside it) on 2026-11-24 with
a fresh `?v=`. The generated section at the end is the script's output;
`model-materials.json` beside this file holds every tier of every material
(`-- --only <ids> --write` re-measures a few rows into it). Everything above
the generated section is the reading, written by hand.

What the models stand among, per world unit:

- the room's floor and walls: the style's pictures at 16 art px a 0.5 cell,
  **32 px**, sampled crisp; their corner-occlusion map 16;
- the residents' billboards: **32 texels** in the room and the camp, 24 at
  the lake;
- the camp ground: a vertex color every 8 painting px, **4 samples** (plus
  the ground shader's detail).

The room's surfaces, the camp ground and the cards are Lambert. The models
keep the loader's metal-rough material (`MeshStandardMaterial`), and no view
sets a scene environment. When this audit was taken `PmdModelLibrary`
touched only filtering and flat shading. Since 2026-11-25 it also holds
every material to the "matte, like the surfaces" rule below at load
(`matteModel`, `STAGE_MODEL_MATERIAL`: metalness 0, roughness 1, with a
per-row `metal` opt-out no row uses). Doc 79 §8 has the decision. The
census below is the files as authored, before that rule.

## Material response: one setting everywhere, so a rule changes all or nothing

- **1,056 of 1,110 materials are metalness 0, roughness 0.9, with a base
  color map and nothing else.** The other 54: the 17 flower blooms' second
  material (their petals, 0 and 0.92), and `sudowoodo_stand`, the one file
  with more maps. It has a metallic-roughness map and a normal map at
  factors 1 and 1, and the map brings it back to the same place, metalness
  0.01 and roughness 0.89, with no texel metal. No file has an emissive map,
  an emissive factor or an occlusion map. No file uses a material extension:
  `EXT_texture_webp` is the only extension in the set.
- **A "matte, like the surfaces" rule** (metalness 0, roughness 1) changes
  all 353 rows, by 0.1 of roughness (0.08 on the petals). All it removes is
  the faint, broad key-light highlight that roughness 0.9 still draws on a
  Standard material and that the Lambert floor beside it never has. It also
  overrides `sudowoodo_stand`'s map, which only restates the same values.
  It is cheap and low risk, and the only material rule this audit can
  recommend.
- **A metalness rule for the metal-looking pieces** (`anvil`,
  `iron_lantern`, the five trophies, `bell`, `kitchen_fridge`,
  `kitchen_stove_small`, `stove`, `kitchen_microwave`, `spooky_cauldron`,
  `lantern_stone`, `guild_lantern`, `music_gramophone`, `tech_pc`,
  `tech_tv`) would change those rows only, and should not be made. Their
  metal is painted into the albedo (`trophy_silver`: luminance 0.71,
  saturation 0.08), and with no environment map a metallic Standard
  material has nothing to reflect: it turns that paint dark. Metal needs an
  environment (or a matcap) first, and that is a renderer decision, not a
  material rule.
- **Lamps:** nothing in the files glows. A lamp's light is
  `FurnitureDef.emissive` and the room's lamp pool. A glowing shade would
  need an emissive mask per model, which is art and not a rule.

## Albedo

Over the texels the UVs cover (a median 61% of each texture; the rest is
atlas gutter):

- mean sRGB luminance: median 0.39, 10th to 90th percentile 0.27 to 0.57.
  Darkest: `flower_mum_bloom` 0.17, `statue_groudon` 0.18,
  `extra_fireplace_tools`, `stove`, `flower_seed`, `crop_reviver_seed` and
  `kitchen_stove_small` 0.20. Brightest: `flower_hyacinth_bloom` 0.77,
  `kitchen_fridge` and `scenery_ice_pillar` 0.75;
- saturation: median 0.51 (0.17 to 0.72);
- **near-black (under sRGB 30, below any real albedo): 75 rows hold more
  than 10% of their covered texels there**, led by `flower_mum_bloom` 44%,
  `statue_groudon`, `flower_seed` and `crop_reviver_seed` 37%,
  `flower_lotus_bloom` 32%, `garden_lantern_post` and `driftwood_table` 29%,
  `stove` 27%, `spooky_gravestone`, `house_tent` and `tent` 25%. That much
  black is mostly shadow painted in (next section). Under the view's own
  light it stays black, and under the contact shadow it reads as a hole;
- near-white (over sRGB 240) is rare: `flower_lily_bloom` 21%,
  `kitchen_fridge` 18%, `block_blank` 16%, `bath_toilet` 15%.

## Baked light: most of the set (an art-pipeline follow-up, not code)

The tell is albedo luminance, sampled at each vertex's UV, against its world
normal's Y, area weighted (desktop tier). Paint lit from above is brighter
on what faces up. **227 rows read baked** (r ≥ 0.3, up at least 1.3× as
bright as down, at least 3% of the area facing down), 60 more read
possible (r ≥ 0.15), and 66 read none.

| family | rows | baked | possible | none |
|---|---|---|---|---|
| room pieces (fitted) | 121 | 88 | 21 | 12 |
| yard pieces | 111 | 75 | 20 | 16 |
| flowers and crops | 23 | 17 | 6 | 0 |
| lake | 10 | 8 | 1 | 1 |
| starter tents (yard `tent_*`) | 18 | 12 | 1 | 5 |
| structures (`house_*`) | 37 | 15 | 6 | 16 |
| landscape (`scenery_*`) | 33 | 8 | 9 | 16 |

- The strongest are the wood: `stump_chair`, `trunk_small` and
  `trunk_large` (r 0.84, an underside 49× darker than the top),
  `stump_chair_indoors` (0.85, 17×), `rustic_stool`, `block_blank`,
  `stump_table` (0.81), `lake_driftwood` (0.80) and `sofa_cozy` (0.79).
  They were painted with a top light and a black underside.
- What reads none or negative is mostly real albedo: a roof darker than its
  walls (`house_house`, most hero houses, `house_tent_squirtle`), or a
  green crown over a bark trunk (the bushes, the ferns, the mossy rocks).
  The tell cannot tell a dark roof from shade, or snow on a cap from light,
  so a row's verdict is a pointer to look at, not a finding.
- What it costs: the view lights these pieces again. The top gets the key
  light on top of its painted highlight, and the painted black underside
  sits inside the contact shadow, so a baked piece reads harder-lit than
  the flat-lit floor and billboards around it, and stays the same at night.
- **Follow-up idea (art pipeline):** ask Tripo for unlit (albedo-only)
  textures, or de-light the masters before `models:tiers derive`, starting
  with the wood pieces and the near-black list above. Nothing in the game
  should compensate in code: a per-model brightness fix would only flatten
  the paint.

## Texel density: no model is under the surfaces; they are out of step with each other

- **Every model is denser than every surface around it, at every tier.**
  The sparsest file in the set is `scenery_spring_ledge`'s phone tier at
  40 px a unit, over the room's 32. The median row is 11× its reference on
  phone, 22× on desktop and 44× on high (about 360, 710 and 1,420 px a
  unit). Each tier step doubles it, since `models:tiers` gives every model
  the tier's one texture edge (512, 1024, 2048).
- So the mismatch with the surfaces is a look, not a lack: a smooth model
  with detail far past the screen (mipmapped away), standing on 32 px
  pixel art sampled crisp and on a ground colored every quarter unit. Doc
  67 decides that (the owner's "models render smooth"); this audit does not
  argue for blurring either side.
- **Between models the spread is about 25× on the same tier**, and the
  reason is that one fixed texture edge goes on every size of model:
  - sparse, 0.11× to 0.5× the median (88 of the 101 rows in the table
    below, sparsest first). The big pieces sit at 0.11× to 0.35×:
    `scenery_spring_ledge` and `scenery_cave_mouth` (6 units),
    `scenery_mesa_wall`, `scenery_ice_arch`, `lake_jetty`,
    `scenery_conifer_c`, every structure (`house_*`, 2.4 to 3 units: 130 to
    250 px a unit on desktop) and the yard `tent`. Pieces a unit or so
    across (`well`, `logs_large`, `bed_canopy`, `stump_table`) sit just
    under 0.5×;
  - dense, 2× to 2.7× the median: the small surface pieces at a third of
    a cell (`extra_teapot`, `tech_console`, `candle`, `teaset`,
    `cafe_cup_stack`, `crystal_geode`, `tech_radio`, `crystal_lamp`), the
    seed and sprout (`flower_*`, `crop_reviver_*`) and `lake_bait_bucket`.
  - A house beside a candle on the desktop tier is 150 px a unit against
    1,600. The house is the one a player walks up to, so it is where the
    texture budget is short. The phone tier of the big pieces (40 to 80 px
    a unit) is the only place a model comes near the surfaces' density.
- **Follow-up idea (pipeline):** size each model's texture edge by its world
  size in `models:tiers` (aim each tier at a target density, capped by the
  tier's edge) rather than one edge for all, so the structures and the big
  scenery get the larger textures and the table-top pieces smaller ones.

## How it was measured (and what it does not see)

- The GLB's JSON and binary chunks are parsed in Node; the WebP images are
  decoded by Chromium (Playwright) from a loopback server and handed back
  as RGBA. No sharp, no glTF library.
- Albedo statistics count only the texels a UV triangle covers.
  Luminance is Rec. 709 weights on the encoded sRGB values.
- Density is `sqrt(UV area in texture px² / world area)` at the size the
  model stands at: the row's `scale` for a yard or landscape row, and for a
  fitted room row the room's fit (`furniture3dFit`) to its piece at rot 0,
  its picture height read off the piece's `art` box. A yard row that a room
  re-fits is measured at its yard size, and a turned piece's yaw is not
  applied.
- The flowers' tint and the room's `HOME_3D_MODEL_GRADE` (the wooden
  chair) multiply the albedo at run time. They are not in these numbers.

<!-- measure:model-materials:begin -->

Measured 2026-11-24 by `pnpm run measure:model-materials`: 353 shipped rows, 1059 files. Do not edit this section by hand; `-- --write` rewrites it.

### Census

| material | materials, every tier of every file |
|---|---|
| `m0 r0.9` | 1056 |
| `m0 r0.92` | 51 |
| `m1 r1 +MR+N (map: m0.01 r0.89, 0% metal)` | 2 |
| `m1 r1 +MR+N (map: m0.01 r0.9, 0% metal)` | 1 |

Extensions used: `EXT_texture_webp` (1059).

Surfaces around the models, texture px (or color samples) per world unit:

| surface | per world unit |
|---|---|
| room floor and walls (`CELL_PX` art px a `HOME_3D.cellWorld` cell) | 32 |
| room corner occlusion map (`surfaces.occlusion.texelsPerCell`) | 16 |
| billboards, room and camp (`1 / HOME_3D.worldPerTexel`) | 32 |
| billboards, lake (`1 / FISHING_3D.worldPerTexel`) | 24 |
| camp ground, vertex colored (`1 / (CAMP_3D.texelPx × worldPerPx)`) | 4 |

Model density over its reference (32, or 24 for a `lake_` row), median of every row: phone 11.3×, desktop 22.3×, high 44.3×.

### Baked light (read off the desktop tier)

- **baked** (r ≥ 0.3, up ≥ 1.3× down, ≥ 3.0% of the area facing down), 227: `house_dome`, `house_hut`, `house_tent_bulbasaur`, `house_tent_charmander`, `house_tent_pikachu`, `house_tent_chikorita`, `house_tent_totodile`, `house_tent_torchic`, `house_tent_turtwig`, `house_tent_shinx`, `house_tent_riolu`, `house_tent_phanpy`, `house_h1s08`, `house_h1s09`, `sign`, `pot`, `fence`, `hedge`, `stump_chair`, `stump_table`, `logs_small`, `logs_large`, `logs_stacked`, `trunk_small`, `trunk_large`, `tree_town`, `block_blank`, `block_guild`, `block_vault`, `chest_open`, `mission_board`, `tent_plain`, `house_normal`, `statue_guild`, `statue_dungeon`, `statue_friend`, `plant_tall`, `crate`, `bench`, `mailbox`, `lantern_stone`, `campfire_set`, `fountain_stone`, `hammock`, `market_stall`, `sudowoodo_stand`, `tent_camping`, `beach_ball`, `beach_sandcastle`, `cafe_menu_board`, `cottage_birdhouse`, `cottage_honey_pot`, `crystal_cluster`, `crystal_glow_shroom`, `extra_crates`, `festival_drum`, `garden_beehive`, `garden_bird_bath`, `spooky_cauldron`, `spooky_gravestone`, `spooky_pumpkin`, `winter_pine`, `winter_snowman`, `crafting_table`, `anvil`, `potters_wheel`, `rustic_stool`, `plank_table`, `woven_basket`, `clay_planter`, `statue_wigglytuff`, `statue_pikachu`, `statue_piplup`, `statue_riolu`, `statue_chikorita`, `statue_cyndaquil`, `statue_totodile`, `statue_eevee`, `statue_lugia`, `statue_jirachi`, `statue_manaphy`, `statue_groudon`, `kangaskhan_rock`, `wonder_tile_plinth`, `guild_lantern`, `kecleon_wares_crate`, `outlaw_board`, `spinda_juice_bar`, `dojo_dummy`, `pelipper_post_box`, `explorer_campfire_set`, `tent_bulbasaur`, `tent_charmander`, `tent_chikorita`, `tent_phanpy`, `tent_pikachu`, `tent_riolu`, `tent_shinx`, `tent_torchic`, `tent_totodile`, `tent_turtwig`, `flower_seed`, `flower_sprout`, `flower_daisy_bloom`, `flower_tulip_bloom`, `flower_pansy_bloom`, `flower_hibiscus_bloom`, `flower_lily_bloom`, `flower_rose_bloom`, `flower_sunflower_bloom`, `flower_cosmos_bloom`, `flower_mum_bloom`, `flower_windflower_bloom`, `flower_bellflower_bloom`, `flower_orchid_bloom`, `flower_poppy_bloom`, `flower_lotus_bloom`, `flower_gracidea_bloom`, `crop_reviver_seed`, `crop_reviver_sprout`, `crop_reviver_bud`, `crop_reviver_bloom`, `driftwood_table`, `pickup_twigs`, `stump_chair_indoors`, `stump_table_indoors`, `dresser`, `wardrobe_closet`, `extra_desk_writing`, `extra_dresser_small`, `plank_shelf`, `storage_box`, `punching_bag`, `fireplace`, `beach_shell_lamp`, `explorer_globe`, `extra_globe_blue`, `extra_grandfather_clock`, `extra_rug_rolled`, `extra_side_table_lamp`, `extra_wardrobe_small`, `festival_daruma`, `music_drum`, `music_gramophone`, `music_harp`, `music_stand`, `pokeball_bin`, `pokeball_stool`, `spooky_crystal_ball`, `tech_pc`, `tech_speaker`, `tech_tv`, `toys_ball_pit`, `toys_blocks`, `toys_train`, `winter_cocoa`, `winter_present`, `doll_bulbasaur`, `doll_charmander`, `doll_eevee`, `doll_jigglypuff`, `doll_togepi`, `doll_psyduck`, `doll_mudkip`, `bath_rubber_duck`, `kitchen_stove_small`, `kitchen_fridge`, `trophy_gold`, `treasure_chest_deluxe`, `cafe_juice_press`, `chair_soft`, `candle`, `teaset`, `cafe_bread_basket`, `cafe_coffee_machine`, `cafe_cup_stack`, `crystal_geode`, `crystal_lamp`, `crystal_vase`, `extra_teapot`, `tech_console`, `tech_radio`, `bathtub`, `bed_double`, `bunk_bed`, `kotatsu`, `sofa_cozy`, `extra_armchair_leather`, `bath_toilet`, `snorlax_beanbag`, `bed_canopy`, `sewing_machine`, `patchwork_quilt_bed`, `trophy_bronze`, `trophy_silver`, `trophy_diamond`, `chest`, `stove`, `aquarium`, `arcade_cabinet`, `piano_upright`, `chess_table`, `card_table`, `gummi_table`, `dining_table`, `desk_study`, `pool_table`, `bath_sink`, `kitchen_microwave`, `kitchen_counter`, `trophy_shelf`, `scenery_conifer_a`, `scenery_ice_arch`, `scenery_snow_rock`, `scenery_gracidea_stump`, `scenery_garden_boulder`, `scenery_rail_fence`, `scenery_cave_boulder`, `scenery_cave_mouth`, `lake_jetty`, `lake_mooring_post`, `lake_reeds_a`, `lake_reeds_b`, `lake_lily_pads`, `lake_pebbles`, `lake_driftwood`, `lake_signboard`.
- **possible** (r ≥ 0.15), 60: `house_tent_chimchar`, `house_h1s01`, `house_h1s04`, `house_h1s07`, `house_h1s10`, `house_h1s12`, `campfire`, `berry_basket_blue`, `berry_basket_red`, `plant_leafy`, `well`, `bell`, `hot_spring`, `beach_surfboard`, `cottage_log_stool`, `cottage_mushroom_stool`, `craft_barrel_of_wood`, `extra_succulent`, `garden_scarecrow`, `garden_sunflower`, `winter_candy_cane`, `clay_vase`, `statue_chatot`, `chimecho_bell_stand`, `apple_display`, `tent_chimchar`, `flower_hyacinth_bloom`, `flower_lavender_bloom`, `pickup_plant_fiber`, `bed`, `table`, `chair_wood`, `lamp`, `bookcase_wide`, `extra_fireplace_small`, `pokeball_shelf`, `explorer_compass`, `explorer_scrolls`, `extra_fireplace_tools`, `extra_grandfather_clock_2`, `spooky_ghost_lamp`, `tech_lava_lamp`, `toys_plush`, `doll_squirtle`, `gummi_jar_shelf`, `vase`, `cafe_cake_stand`, `bouquet_vase`, `spinning_wheel`, `loom`, `scenery_bush_round`, `scenery_stump_small`, `scenery_spring_ledge`, `scenery_spring_crystal`, `scenery_snowflake_dais`, `scenery_cliff_rocks`, `scenery_plank_bridge`, `scenery_red_rocks`, `scenery_mesa_wall`, `lake_tackle_box`.

### Texel density out of step

Under 0.5× or over 2× the median model's density (over its reference) at any tier, or under its reference (32 px a unit, 24 for a lake row) at any tier, sparsest first:

| model | scale | px/u phone | desktop | high | ×median phone / desktop / high | under its reference |
|---|---|---|---|---|---|---|
| `scenery_spring_ledge` | 6.00 | 40 | 79 | 158 | 0.11 / 0.11 / 0.11 | — |
| `scenery_cave_mouth` | 6.00 | 45 | 89 | 178 | 0.13 / 0.13 / 0.13 | — |
| `scenery_mesa_wall` | 4.00 | 60 | 117 | 233 | 0.16 / 0.16 / 0.16 | — |
| `house_hut` | 2.83 | 69 | 131 | 254 | 0.19 / 0.18 / 0.18 | — |
| `scenery_ice_arch` | 4.00 | 70 | 137 | 273 | 0.19 / 0.19 / 0.19 | — |
| `scenery_conifer_c` | 3.00 | 73 | 140 | 281 | 0.20 / 0.20 / 0.20 | — |
| `lake_jetty` | 7.50 | 56 | 110 | 218 | 0.20 / 0.21 / 0.20 | — |
| `house_dome` | 2.98 | 76 | 146 | 292 | 0.21 / 0.21 / 0.21 | — |
| `house_h1s06` | 3.00 | 75 | 149 | 298 | 0.21 / 0.21 / 0.21 | — |
| `house_h1s09` | 3.00 | 76 | 152 | 303 | 0.21 / 0.21 / 0.21 | — |
| `house_h1s05` | 3.00 | 76 | 152 | 304 | 0.21 / 0.21 / 0.21 | — |
| `house_h1s08` | 3.00 | 76 | 152 | 304 | 0.21 / 0.21 / 0.21 | — |
| `house_h1s15` | 3.00 | 77 | 153 | 305 | 0.21 / 0.21 / 0.22 | — |
| `house_h1s10` | 3.00 | 76 | 153 | 306 | 0.21 / 0.21 / 0.22 | — |
| `house_h1s04` | 3.00 | 77 | 154 | 307 | 0.21 / 0.22 / 0.22 | — |
| `house_tent` | 2.48 | 78 | 154 | 307 | 0.21 / 0.22 / 0.22 | — |
| `tent` | 2.48 | 78 | 154 | 307 | 0.21 / 0.22 / 0.22 | — |
| `house_h1s03` | 3.00 | 77 | 154 | 309 | 0.21 / 0.22 / 0.22 | — |
| `house_h1s01` | 3.00 | 78 | 155 | 309 | 0.21 / 0.22 / 0.22 | — |
| `house_h1s11` | 3.00 | 78 | 156 | 312 | 0.22 / 0.22 / 0.22 | — |
| `house_h1s13` | 3.00 | 78 | 156 | 312 | 0.22 / 0.22 / 0.22 | — |
| `house_h1s14` | 3.00 | 79 | 157 | 313 | 0.22 / 0.22 / 0.22 | — |
| `house_h1s12` | 3.00 | 79 | 157 | 314 | 0.22 / 0.22 / 0.22 | — |
| `house_h1s07` | 3.00 | 79 | 157 | 315 | 0.22 / 0.22 / 0.22 | — |
| `scenery_conifer_a` | 3.60 | 79 | 158 | 316 | 0.22 / 0.22 / 0.22 | — |
| `house_h1s02` | 3.00 | 80 | 159 | 318 | 0.22 / 0.22 / 0.22 | — |
| `house_h1s16` | 3.00 | 80 | 160 | 320 | 0.22 / 0.22 / 0.23 | — |
| `house_house` | 3.00 | 81 | 161 | 321 | 0.22 / 0.23 / 0.23 | — |
| `tree_town` | 2.22 | 80 | 161 | 294 | 0.22 / 0.23 / 0.21 | — |
| `scenery_gracidea_stump` | 3.00 | 90 | 172 | 340 | 0.25 / 0.24 / 0.24 | — |
| `house_tent_squirtle` | 2.40 | 89 | 177 | 354 | 0.24 / 0.25 / 0.25 | — |
| `scenery_plank_bridge` | 3.50 | 97 | 186 | 369 | 0.27 / 0.26 / 0.26 | — |
| `house_tent_torchic` | 2.40 | 96 | 192 | 384 | 0.27 / 0.27 / 0.27 | — |
| `house_tent_phanpy` | 2.40 | 97 | 193 | 387 | 0.27 / 0.27 / 0.27 | — |
| `house_tent_cyndaquil` | 2.40 | 98 | 195 | 390 | 0.27 / 0.27 / 0.27 | — |
| `house_tent_chikorita` | 2.40 | 98 | 196 | 390 | 0.27 / 0.27 / 0.28 | — |
| `house_tent_pikachu` | 2.40 | 99 | 197 | 394 | 0.27 / 0.28 / 0.28 | — |
| `house_tent_piplup` | 2.40 | 99 | 198 | 395 | 0.27 / 0.28 / 0.28 | — |
| `house_tent_bulbasaur` | 2.40 | 99 | 198 | 396 | 0.27 / 0.28 / 0.28 | — |
| `tent_plain` | 2.56 | 100 | 198 | 396 | 0.27 / 0.28 / 0.28 | — |
| `scenery_snowflake_dais` | 3.00 | 102 | 199 | 396 | 0.28 / 0.28 / 0.28 | — |
| `house_tent_totodile` | 2.40 | 101 | 201 | 401 | 0.28 / 0.28 / 0.28 | — |
| `house_tent_treecko` | 2.40 | 102 | 204 | 407 | 0.28 / 0.29 / 0.29 | — |
| `house_tent_turtwig` | 2.40 | 105 | 210 | 420 | 0.29 / 0.29 / 0.30 | — |
| `house_tent_shinx` | 2.40 | 106 | 211 | 422 | 0.29 / 0.30 / 0.30 | — |
| `house_tent_mudkip` | 2.40 | 106 | 212 | 423 | 0.29 / 0.30 / 0.30 | — |
| `tent_squirtle` | 2.00 | 107 | 213 | 425 | 0.29 / 0.30 / 0.30 | — |
| `logs_stacked` | 1.66 | 109 | 213 | 422 | 0.30 / 0.30 / 0.30 | — |
| `house_tent_chimchar` | 2.40 | 109 | 217 | 435 | 0.30 / 0.31 / 0.31 | — |
| `house_tent_riolu` | 2.40 | 112 | 223 | 446 | 0.31 / 0.31 / 0.31 | — |
| `tent_torchic` | 2.00 | 116 | 231 | 461 | 0.32 / 0.32 / 0.32 | — |
| `tent_phanpy` | 2.00 | 116 | 232 | 464 | 0.32 / 0.33 / 0.33 | — |
| `tent_cyndaquil` | 2.00 | 117 | 234 | 468 | 0.32 / 0.33 / 0.33 | — |
| `tent_chikorita` | 2.00 | 118 | 235 | 469 | 0.32 / 0.33 / 0.33 | — |
| `scenery_spring_boulder` | 2.00 | 119 | 236 | 470 | 0.33 / 0.33 / 0.33 | — |
| `scenery_ice_pillar` | 2.50 | 119 | 236 | 472 | 0.33 / 0.33 / 0.33 | — |
| `tent_pikachu` | 2.00 | 118 | 236 | 473 | 0.33 / 0.33 / 0.33 | — |
| `tent_piplup` | 2.00 | 119 | 237 | 475 | 0.33 / 0.33 / 0.33 | — |
| `tent_bulbasaur` | 2.00 | 119 | 238 | 476 | 0.33 / 0.33 / 0.34 | — |
| `tent_totodile` | 2.00 | 121 | 241 | 481 | 0.33 / 0.34 / 0.34 | — |
| `tent_treecko` | 2.00 | 122 | 244 | 489 | 0.34 / 0.34 / 0.34 | — |
| `house_normal` | 1.69 | 127 | 245 | 489 | 0.35 / 0.34 / 0.34 | — |
| `scenery_log_fallen` | 2.20 | 127 | 247 | 494 | 0.35 / 0.35 / 0.35 | — |
| `house_tent_charmander` | 2.40 | 124 | 247 | 495 | 0.34 / 0.35 / 0.35 | — |
| `tent_turtwig` | 2.00 | 126 | 252 | 504 | 0.35 / 0.35 / 0.36 | — |
| `tent_shinx` | 2.00 | 127 | 253 | 506 | 0.35 / 0.35 / 0.36 | — |
| `tent_mudkip` | 2.00 | 127 | 254 | 508 | 0.35 / 0.36 / 0.36 | — |
| `tent_chimchar` | 2.00 | 131 | 261 | 522 | 0.36 / 0.37 / 0.37 | — |
| `tent_riolu` | 2.00 | 134 | 268 | 535 | 0.37 / 0.38 / 0.38 | — |
| `mission_board` | 1.83 | 146 | 287 | 568 | 0.40 / 0.40 / 0.40 | — |
| `scenery_boulder` | 1.70 | 146 | 290 | 580 | 0.40 / 0.41 / 0.41 | — |
| `tent_charmander` | 2.00 | 148 | 297 | 594 | 0.41 / 0.42 / 0.42 | — |
| `scenery_spring_crystal` | 1.50 | 157 | 297 | 590 | 0.43 / 0.42 / 0.42 | — |
| `bunk_bed` | 1.14 | 159 | 303 | 598 | 0.44 / 0.43 / 0.42 | — |
| `sign_crossroads` | 1.75 | 159 | 305 | 605 | 0.44 / 0.43 / 0.43 | — |
| `scenery_bush_leafy` | 1.20 | 166 | 306 | 611 | 0.46 / 0.43 / 0.43 | — |
| `chest_open` | 1.10 | 163 | 313 | 624 | 0.45 / 0.44 / 0.44 | — |
| `scenery_garden_boulder` | 1.50 | 163 | 320 | 638 | 0.45 / 0.45 / 0.45 | — |
| `loom` | 1.08 | 165 | 320 | 630 | 0.45 / 0.45 / 0.44 | — |
| `market_stall` | 1.06 | 168 | 325 | 645 | 0.46 / 0.46 / 0.45 | — |
| `bookcase_wide` | 0.92 | 178 | 327 | 650 | 0.49 / 0.46 / 0.46 | — |
| `well` | 1.15 | 169 | 334 | 667 | 0.46 / 0.47 / 0.47 | — |
| `scenery_cave_boulder` | 1.50 | 167 | 334 | 668 | 0.46 / 0.47 / 0.47 | — |
| `logs_large` | 1.12 | 175 | 335 | 663 | 0.48 / 0.47 / 0.47 | — |
| `gummi_jar_shelf` | 0.92 | 174 | 344 | 672 | 0.48 / 0.48 / 0.47 | — |
| `outlaw_board` | 1.24 | 181 | 345 | 687 | 0.50 / 0.48 / 0.48 | — |
| `bed_canopy` | 1.09 | 178 | 348 | 692 | 0.49 / 0.49 / 0.49 | — |
| `stump_table` | 1.50 | 181 | 362 | 725 | 0.50 / 0.51 / 0.51 | — |
| `crystal_lamp` | 0.32 | 720 | 1422 | 2844 | 1.98 / 2.00 / 2.00 | — |
| `teaset` | 0.31 | 729 | 1441 | 2876 | 2.01 / 2.02 / 2.03 | — |
| `tech_radio` | 0.31 | 732 | 1465 | 2775 | 2.01 / 2.06 / 1.96 | — |
| `crystal_geode` | 0.31 | 766 | 1498 | 3000 | 2.11 / 2.10 / 2.11 | — |
| `cafe_cup_stack` | 0.31 | 765 | 1502 | 2995 | 2.10 / 2.11 / 2.11 | — |
| `crop_reviver_seed` | 0.50 | 767 | 1526 | 3051 | 2.11 / 2.14 / 2.15 | — |
| `flower_seed` | 0.50 | 767 | 1526 | 3051 | 2.11 / 2.14 / 2.15 | — |
| `candle` | 0.40 | 817 | 1622 | 3246 | 2.25 / 2.28 / 2.29 | — |
| `crop_reviver_sprout` | 0.50 | 851 | 1691 | 3381 | 2.34 / 2.37 / 2.38 | — |
| `flower_sprout` | 0.50 | 851 | 1691 | 3381 | 2.34 / 2.37 / 2.38 | — |
| `lake_bait_bucket` | 0.35 | 721 | 1427 | 2854 | 2.65 / 2.67 / 2.68 | — |
| `extra_teapot` | 0.31 | 983 | 1941 | 3879 | 2.71 / 2.72 / 2.73 | — |
| `tech_console` | 0.31 | 993 | 1955 | 3890 | 2.73 / 2.74 / 2.74 | — |

### Every row

Albedo, light and material off the desktop tier; density (texture px per world unit at the standing scale) at all three. `cover`: the share of the texture the UVs use. `luma`/`sat`: mean sRGB luminance and saturation over those texels; `black`/`white`: the share under sRGB 30 or over 240. `r`: luminance against normal Y; `up/down`: mean luminance facing up over facing down. `scale`: world units per file unit (`fit` for a fitted room row).

| model | scale | tris | material | tex | cover | luma | sat | black | white | r | up/down | light | px/u phone | desktop | high | ×median |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `anvil` | 0.67 | 4499 | `m0 r0.9` | 1024 | 61% | 0.25 | 0.39 | 15% | 0.1% | 0.71 | 3.66 | baked | 366 | 722 | 1437 | 1.01 |
| `apple_display` | 0.63 | 4499 | `m0 r0.9` | 1024 | 52% | 0.25 | 0.72 | 24% | 0% | 0.17 | 1.34 | possible | 234 | 442 | 866 | 0.62 |
| `aquarium` | fit 0.83 | 4680 | `m0 r0.9` | 1024 | 55% | 0.47 | 0.36 | 0.1% | 1.3% | 0.49 | 1.83 | baked | 234 | 455 | 903 | 0.64 |
| `arcade_cabinet` | fit 1.05 | 4500 | `m0 r0.9` | 1024 | 65% | 0.25 | 0.44 | 16% | 0.5% | 0.40 | 2.83 | baked | 286 | 568 | 1133 | 0.80 |
| `barrel` | 0.55 | 4500 | `m0 r0.9` | 1024 | 58% | 0.33 | 0.70 | 0.0% | 0% | 0.04 | 1.02 |  | 358 | 677 | 1348 | 0.95 |
| `bath_rubber_duck` | fit 0.46 | 4500 | `m0 r0.9` | 1024 | 61% | 0.64 | 0.85 | 0.0% | 0.0% | 0.66 | 1.60 | baked | 589 | 1175 | 2349 | 1.65 |
| `bath_sink` | fit 0.55 | 4498 | `m0 r0.9` | 1024 | 59% | 0.50 | 0.24 | 0.3% | 8.0% | 0.50 | 2.20 | baked | 367 | 721 | 1437 | 1.01 |
| `bath_toilet` | fit 0.46 | 4499 | `m0 r0.9` | 1024 | 64% | 0.68 | 0.10 | 1.2% | 15% | 0.63 | 1.75 | baked | 494 | 967 | 1926 | 1.36 |
| `bathtub` | fit 0.78 | 4500 | `m0 r0.9` | 1024 | 59% | 0.64 | 0.21 | 0.0% | 5.7% | 0.46 | 1.35 | baked | 366 | 727 | 1449 | 1.02 |
| `beach_ball` | 0.46 | 4499 | `m0 r0.9` | 1024 | 63% | 0.50 | 0.55 | 0.7% | 2.6% | 0.59 | 2.19 | baked | 500 | 989 | 1971 | 1.39 |
| `beach_sandcastle` | 0.56 | 4500 | `m0 r0.9` | 1024 | 59% | 0.55 | 0.58 | 2.0% | 0% | 0.36 | 1.40 | baked | 455 | 888 | 1774 | 1.25 |
| `beach_shell_lamp` | fit 0.70 | 4499 | `m0 r0.9` | 1024 | 59% | 0.56 | 0.48 | 0.0% | 0.9% | 0.34 | 1.46 | baked | 436 | 866 | 1727 | 1.22 |
| `beach_surfboard` | 0.79 | 4500 | `m0 r0.9` | 1024 | 61% | 0.70 | 0.36 | 0.0% | 9.6% | 0.35 | 2.11 | possible | 568 | 1116 | 2225 | 1.57 |
| `beach_tiki_torch` | 0.77 | 4896 | `m0 r0.9` | 1024 | 62% | 0.46 | 0.61 | 0.3% | 0.5% | 0.11 | 1.16 |  | 637 | 1252 | 2509 | 1.76 |
| `bed` | fit 0.92 | 11316 | `m0 r0.9` | 1024 | 57% | 0.39 | 0.79 | 0.0% | 0.0% | 0.24 | 1.34 | possible | 246 | 489 | 978 | 0.69 |
| `bed_canopy` | fit 1.09 | 4499 | `m0 r0.9` | 1024 | 53% | 0.36 | 0.52 | 0.8% | 0% | 0.59 | 1.96 | baked | 178 | 348 | 692 | 0.49 |
| `bed_double` | fit 0.92 | 4500 | `m0 r0.9` | 1024 | 57% | 0.40 | 0.44 | 0.1% | 0.5% | 0.49 | 1.85 | baked | 239 | 470 | 934 | 0.66 |
| `bell` | 0.89 | 4500 | `m0 r0.9` | 1024 | 59% | 0.33 | 0.70 | 0.1% | 0.1% | 0.30 | 1.41 | possible | 322 | 636 | 1270 | 0.89 |
| `bench` | 1.19 | 4552 | `m0 r0.9` | 1024 | 53% | 0.43 | 0.72 | 0% | 0% | 0.70 | 1.98 | baked | 204 | 402 | 796 | 0.56 |
| `berry_basket_blue` | 0.60 | 4499 | `m0 r0.9` | 1024 | 51% | 0.33 | 0.63 | 15% | 0.2% | 0.29 | 1.73 | possible | 279 | 527 | 1012 | 0.74 |
| `berry_basket_red` | 0.63 | 4499 | `m0 r0.9` | 1024 | 51% | 0.30 | 0.69 | 19% | 0.2% | 0.21 | 1.47 | possible | 266 | 502 | 964 | 0.70 |
| `block_blank` | 0.75 | 4499 | `m0 r0.9` | 1024 | 60% | 0.55 | 0.11 | 0.1% | 16% | 0.81 | 4.41 | baked | 258 | 510 | 1014 | 0.72 |
| `block_guild` | 0.69 | 4500 | `m0 r0.9` | 1024 | 66% | 0.54 | 0.11 | 0.0% | 0.4% | 0.78 | 2.78 | baked | 258 | 515 | 1030 | 0.72 |
| `block_vault` | 0.70 | 4498 | `m0 r0.9` | 1024 | 64% | 0.60 | 0.03 | 0% | 0.1% | 0.66 | 2.29 | baked | 262 | 521 | 1041 | 0.73 |
| `bookcase_wide` | fit 0.92 | 4637 | `m0 r0.9` | 1024 | 55% | 0.28 | 0.50 | 0.1% | 0% | 0.18 | 1.28 | possible | 178 | 327 | 650 | 0.46 |
| `bookshelf` | fit 0.72 | 10981 | `m0 r0.9` | 1024 | 53% | 0.36 | 0.75 | 0.0% | 0.0% | 0.12 | 1.11 |  | 268 | 531 | 1061 | 0.74 |
| `bouquet_vase` | fit 0.43 | 4499 | `m0 r0.9` | 1024 | 55% | 0.34 | 0.56 | 1.9% | 0.8% | 0.20 | 1.32 | possible | 574 | 1095 | 2121 | 1.54 |
| `bouquet_wrapped` | fit 0.41 | 4833 | `m0 r0.9` | 1024 | 56% | 0.37 | 0.54 | 6.1% | 0.0% | -0.04 | 1.05 |  | 537 | 1084 | 2154 | 1.52 |
| `bunk_bed` | fit 1.14 | 4498 | `m0 r0.9` | 1024 | 52% | 0.29 | 0.53 | 1.9% | 0.0% | 0.57 | 1.83 | baked | 159 | 303 | 598 | 0.43 |
| `cafe_bread_basket` | fit 0.31 | 4500 | `m0 r0.9` | 1024 | 58% | 0.39 | 0.75 | 9.8% | 0% | 0.31 | 1.72 | baked | 631 | 1209 | 2392 | 1.70 |
| `cafe_cake_stand` | fit 0.37 | 4500 | `m0 r0.9` | 1024 | 58% | 0.61 | 0.25 | 0.0% | 0.3% | 0.28 | 1.18 | possible | 616 | 1196 | 2379 | 1.68 |
| `cafe_coffee_machine` | fit 0.39 | 4499 | `m0 r0.9` | 1024 | 58% | 0.32 | 0.51 | 1.2% | 0.2% | 0.35 | 1.70 | baked | 497 | 982 | 1955 | 1.38 |
| `cafe_cup_stack` | fit 0.31 | 4500 | `m0 r0.9` | 1024 | 63% | 0.51 | 0.39 | 0.0% | 3.6% | 0.30 | 1.50 | baked | 765 | 1502 | 2995 | 2.11 |
| `cafe_herb_pot` | 0.65 | 4499 | `m0 r0.9` | 1024 | 51% | 0.32 | 0.63 | 3.1% | 0% | 0.05 | 1.09 |  | 301 | 565 | 1100 | 0.79 |
| `cafe_juice_press` | fit 0.70 | 4500 | `m0 r0.9` | 1024 | 62% | 0.33 | 0.70 | 3.0% | 0.4% | 0.43 | 1.85 | baked | 409 | 806 | 1609 | 1.13 |
| `cafe_menu_board` | 0.78 | 4500 | `m0 r0.9` | 1024 | 64% | 0.29 | 0.46 | 4.7% | 0% | 0.64 | 4.65 | baked | 380 | 757 | 1509 | 1.06 |
| `campfire` | 0.80 | 14999 | `m0 r0.9` | 1024 | 62% | 0.45 | 0.34 | 0.7% | 0% | 0.25 | 1.15 | possible | 316 | 628 | 1253 | 0.88 |
| `campfire_set` | 1.25 | 4500 | `m0 r0.9` | 1024 | 58% | 0.28 | 0.55 | 21% | 0% | 0.51 | 2.50 | baked | 219 | 423 | 840 | 0.59 |
| `candle` | fit 0.40 | 4500 | `m0 r0.9` | 1024 | 61% | 0.46 | 0.64 | 2.8% | 3.5% | 0.34 | 1.95 | baked | 817 | 1622 | 3246 | 2.28 |
| `card_table` | fit 0.46 | 4500 | `m0 r0.9` | 1024 | 59% | 0.26 | 0.66 | 14% | 0.5% | 0.46 | 1.68 | baked | 472 | 928 | 1845 | 1.30 |
| `chair_soft` | fit 0.48 | 4499 | `m0 r0.9` | 1024 | 58% | 0.44 | 0.39 | 2.8% | 0% | 0.49 | 1.71 | baked | 471 | 929 | 1858 | 1.30 |
| `chair_wood` | fit 0.64 | 9272 | `m0 r0.9` | 1024 | 59% | 0.38 | 0.87 | 0% | 0% | 0.27 | 1.06 | possible | 387 | 767 | 1534 | 1.08 |
| `chess_table` | fit 0.46 | 4500 | `m0 r0.9` | 1024 | 48% | 0.34 | 0.49 | 3.3% | 1.0% | 0.45 | 1.79 | baked | 389 | 751 | 1471 | 1.05 |
| `chest` | fit 0.46 | 4499 | `m0 r0.9` | 1024 | 60% | 0.34 | 0.16 | 9.6% | 2.9% | 0.65 | 4.57 | baked | 465 | 913 | 1822 | 1.28 |
| `chest_open` | 1.10 | 4499 | `m0 r0.9` | 1024 | 56% | 0.28 | 0.28 | 23% | 0.2% | 0.32 | 1.98 | baked | 163 | 313 | 624 | 0.44 |
| `chimecho_bell_stand` | 0.97 | 4500 | `m0 r0.9` | 1024 | 55% | 0.29 | 0.57 | 0.6% | 0.5% | 0.21 | 1.34 | possible | 306 | 595 | 1179 | 0.84 |
| `clay_planter` | 0.50 | 4499 | `m0 r0.9` | 1024 | 57% | 0.31 | 0.61 | 10% | 0% | 0.33 | 1.58 | baked | 376 | 719 | 1427 | 1.01 |
| `clay_vase` | 0.58 | 4500 | `m0 r0.9` | 1024 | 62% | 0.40 | 0.62 | 2.7% | 0% | 0.23 | 1.42 | possible | 494 | 985 | 1970 | 1.38 |
| `cottage_acorn_lamp` | fit 0.61 | 4500 | `m0 r0.9` | 1024 | 59% | 0.46 | 0.64 | 0.4% | 0.3% | -0.41 | 0.58 |  | 454 | 901 | 1803 | 1.26 |
| `cottage_birdhouse` | 0.65 | 4499 | `m0 r0.9` | 1024 | 57% | 0.39 | 0.52 | 3.1% | 0% | 0.57 | 1.89 | baked | 365 | 717 | 1433 | 1.01 |
| `cottage_fern` | 0.81 | 4499 | `m0 r0.9` | 1024 | 60% | 0.36 | 0.55 | 4.9% | 0.1% | -0.01 | 1.01 |  | 374 | 728 | 1447 | 1.02 |
| `cottage_honey_pot` | 0.50 | 4499 | `m0 r0.9` | 1024 | 61% | 0.51 | 0.72 | 0.3% | 0.0% | 0.70 | 2.25 | baked | 476 | 946 | 1888 | 1.33 |
| `cottage_log_stool` | 0.61 | 2798 | `m0 r0.9` | 1024 | 58% | 0.41 | 0.64 | 0.0% | 0% | 0.35 | 1.28 | possible | 426 | 836 | 1672 | 1.17 |
| `cottage_mushroom_stool` | 0.52 | 4499 | `m0 r0.9` | 1024 | 58% | 0.45 | 0.60 | 0.1% | 2.6% | 0.17 | 1.19 | possible | 424 | 839 | 1678 | 1.18 |
| `craft_barrel_of_wood` | 0.65 | 4500 | `m0 r0.9` | 1024 | 59% | 0.29 | 0.65 | 12% | 0.0% | 0.25 | 2.14 | possible | 336 | 662 | 1319 | 0.93 |
| `crafting_table` | 0.69 | 4870 | `m0 r0.9` | 1024 | 54% | 0.37 | 0.60 | 1.4% | 0.1% | 0.69 | 2.40 | baked | 342 | 664 | 1320 | 0.93 |
| `crate` | 0.75 | 4497 | `m0 r0.9` | 1024 | 54% | 0.30 | 0.70 | 12% | 0% | 0.54 | 2.34 | baked | 205 | 396 | 779 | 0.56 |
| `crop_reviver_bloom` | 0.55 | 4500 | `m0 r0.9` | 1024 | 60% | 0.51 | 0.53 | 0.0% | 0.4% | 0.42 | 1.52 | baked | 583 | 1144 | 2283 | 1.61 |
| `crop_reviver_bud` | 0.55 | 4500 | `m0 r0.9` | 1024 | 60% | 0.44 | 0.51 | 1.2% | 0.3% | 0.34 | 1.51 | baked | 558 | 1087 | 2170 | 1.53 |
| `crop_reviver_seed` | 0.50 | 4500 | `m0 r0.9` | 1024 | 57% | 0.20 | 0.64 | 37% | 0% | 0.74 | 3.10 | baked | 767 | 1526 | 3051 | 2.14 |
| `crop_reviver_sprout` | 0.50 | 4770 | `m0 r0.9` | 1024 | 64% | 0.35 | 0.45 | 18% | 0% | 0.67 | 2.56 | baked | 851 | 1691 | 3381 | 2.37 |
| `crystal_cluster` | 0.55 | 4500 | `m0 r0.9` | 1024 | 63% | 0.33 | 0.41 | 22% | 0.6% | 0.56 | 3.51 | baked | 402 | 799 | 1599 | 1.12 |
| `crystal_geode` | fit 0.31 | 4499 | `m0 r0.9` | 1024 | 63% | 0.32 | 0.21 | 25% | 0.0% | 0.52 | 3.14 | baked | 766 | 1498 | 3000 | 2.10 |
| `crystal_glow_shroom` | 0.48 | 4784 | `m0 r0.9` | 1024 | 64% | 0.58 | 0.50 | 3.9% | 6.2% | 0.58 | 1.72 | baked | 503 | 995 | 1986 | 1.40 |
| `crystal_lamp` | fit 0.32 | 4594 | `m0 r0.9` | 1024 | 61% | 0.66 | 0.55 | 0% | 2.1% | 0.58 | 1.80 | baked | 720 | 1422 | 2844 | 2.00 |
| `crystal_stool` | fit 0.46 | 4500 | `m0 r0.9` | 1024 | 64% | 0.54 | 0.61 | 0% | 0.1% | 0.12 | 1.09 |  | 507 | 1010 | 2021 | 1.42 |
| `crystal_vase` | fit 0.39 | 4499 | `m0 r0.9` | 1024 | 61% | 0.44 | 0.52 | 1.7% | 0.1% | 0.69 | 2.31 | baked | 645 | 1294 | 2589 | 1.82 |
| `desk_study` | fit 0.79 | 4500 | `m0 r0.9` | 1024 | 63% | 0.28 | 0.55 | 3.8% | 0.1% | 0.72 | 2.87 | baked | 327 | 643 | 1284 | 0.90 |
| `dining_table` | fit 0.77 | 4499 | `m0 r0.9` | 1024 | 51% | 0.34 | 0.66 | 0.5% | 1.9% | 0.67 | 2.76 | baked | 329 | 645 | 1281 | 0.91 |
| `dojo_dummy` | 0.66 | 4498 | `m0 r0.9` | 1024 | 49% | 0.57 | 0.59 | 1.1% | 0.1% | 0.34 | 1.38 | baked | 471 | 921 | 1800 | 1.29 |
| `doll_bulbasaur` | fit 0.46 | 4499 | `m0 r0.9` | 1024 | 60% | 0.47 | 0.46 | 3.2% | 0.4% | 0.35 | 1.48 | baked | 579 | 1154 | 2304 | 1.62 |
| `doll_charmander` | fit 0.46 | 4500 | `m0 r0.9` | 1024 | 62% | 0.48 | 0.76 | 7.5% | 0.0% | 0.34 | 1.42 | baked | 705 | 1399 | 2793 | 1.96 |
| `doll_eevee` | fit 0.50 | 4499 | `m0 r0.9` | 1024 | 62% | 0.44 | 0.59 | 6.4% | 0.4% | 0.41 | 1.82 | baked | 510 | 1012 | 2029 | 1.42 |
| `doll_jigglypuff` | fit 0.47 | 4499 | `m0 r0.9` | 1024 | 63% | 0.60 | 0.35 | 3.5% | 0.1% | 0.42 | 1.46 | baked | 496 | 988 | 1975 | 1.39 |
| `doll_mudkip` | fit 0.53 | 4499 | `m0 r0.9` | 1024 | 62% | 0.43 | 0.42 | 11% | 0.0% | 0.37 | 1.83 | baked | 520 | 1033 | 2066 | 1.45 |
| `doll_psyduck` | fit 0.46 | 4500 | `m0 r0.9` | 1024 | 64% | 0.59 | 0.62 | 4.7% | 0.3% | 0.41 | 1.42 | baked | 641 | 1270 | 2544 | 1.78 |
| `doll_squirtle` | fit 0.47 | 4497 | `m0 r0.9` | 1024 | 60% | 0.56 | 0.31 | 4.7% | 2.5% | 0.23 | 1.34 | possible | 539 | 1064 | 2133 | 1.49 |
| `doll_togepi` | fit 0.52 | 4500 | `m0 r0.9` | 1024 | 59% | 0.62 | 0.27 | 1.8% | 0.9% | 0.38 | 1.52 | baked | 414 | 828 | 1653 | 1.16 |
| `dresser` | fit 0.49 | 4500 | `m0 r0.9` | 1024 | 62% | 0.41 | 0.58 | 0.0% | 0.0% | 0.57 | 2.23 | baked | 375 | 746 | 1487 | 1.05 |
| `driftwood_table` | fit 0.92 | 4500 | `m0 r0.9` | 1024 | 60% | 0.32 | 0.35 | 29% | 0.4% | 0.78 | 3.82 | baked | 335 | 657 | 1304 | 0.92 |
| `explorer_campfire_set` | 1.31 | 4499 | `m0 r0.9` | 1024 | 61% | 0.32 | 0.50 | 1.6% | 0.1% | 0.38 | 1.67 | baked | 241 | 461 | 915 | 0.65 |
| `explorer_compass` | fit 0.59 | 4500 | `m0 r0.9` | 1024 | 61% | 0.52 | 0.55 | 0.0% | 0.3% | 0.20 | 1.24 | possible | 535 | 1063 | 2123 | 1.49 |
| `explorer_globe` | fit 0.58 | 4500 | `m0 r0.9` | 1024 | 63% | 0.31 | 0.37 | 3.5% | 1.0% | 0.42 | 1.84 | baked | 462 | 914 | 1822 | 1.28 |
| `explorer_scrolls` | fit 0.51 | 4500 | `m0 r0.9` | 1024 | 57% | 0.34 | 0.64 | 6.3% | 0.1% | 0.28 | 2.22 | possible | 316 | 609 | 1192 | 0.85 |
| `extra_armchair_leather` | fit 0.49 | 4663 | `m0 r0.9` | 1024 | 60% | 0.29 | 0.74 | 17% | 0% | 0.70 | 3.65 | baked | 429 | 851 | 1701 | 1.19 |
| `extra_bookcase_tall` | fit 0.54 | 4500 | `m0 r0.9` | 1024 | 59% | 0.24 | 0.35 | 8.4% | 0% | 0.06 | 1.10 |  | 347 | 688 | 1375 | 0.97 |
| `extra_crates` | 0.24 | 4497 | `m0 r0.9` | 1024 | 55% | 0.29 | 0.70 | 12% | 0% | 0.54 | 2.44 | baked | 649 | 1273 | 2477 | 1.79 |
| `extra_desk_writing` | fit 0.46 | 4642 | `m0 r0.9` | 1024 | 59% | 0.28 | 0.22 | 6.9% | 2.7% | 0.50 | 2.70 | baked | 440 | 871 | 1738 | 1.22 |
| `extra_dresser_small` | fit 0.47 | 4500 | `m0 r0.9` | 1024 | 60% | 0.25 | 0.25 | 16% | 0.0% | 0.64 | 2.88 | baked | 402 | 791 | 1573 | 1.11 |
| `extra_fireplace_small` | fit 0.46 | 4499 | `m0 r0.9` | 1024 | 61% | 0.32 | 0.31 | 0.1% | 0% | 0.23 | 1.39 | possible | 440 | 876 | 1749 | 1.23 |
| `extra_fireplace_tools` | fit 0.82 | 5016 | `m0 r0.9` | 1024 | 57% | 0.20 | 0.09 | 20% | 0.4% | 0.23 | 1.90 | possible | 483 | 951 | 1889 | 1.33 |
| `extra_globe_blue` | fit 0.59 | 4499 | `m0 r0.9` | 1024 | 64% | 0.42 | 0.39 | 0.4% | 0.1% | 0.42 | 1.57 | baked | 454 | 880 | 1746 | 1.24 |
| `extra_grandfather_clock` | fit 0.89 | 4500 | `m0 r0.9` | 1024 | 55% | 0.32 | 0.61 | 1.5% | 0.0% | 0.33 | 1.59 | baked | 321 | 632 | 1262 | 0.89 |
| `extra_grandfather_clock_2` | fit 0.72 | 4500 | `m0 r0.9` | 1024 | 56% | 0.30 | 0.53 | 0.4% | 2.3% | 0.25 | 1.43 | possible | 403 | 788 | 1567 | 1.11 |
| `extra_rug_rolled` | fit 0.46 | 4500 | `m0 r0.9` | 1024 | 62% | 0.32 | 0.64 | 13% | 0% | 0.43 | 1.68 | baked | 537 | 1070 | 2138 | 1.50 |
| `extra_side_table_lamp` | fit 0.69 | 4499 | `m0 r0.9` | 1024 | 61% | 0.40 | 0.52 | 2.1% | 1.3% | 0.40 | 1.84 | baked | 376 | 750 | 1495 | 1.05 |
| `extra_succulent` | 0.53 | 4500 | `m0 r0.9` | 1024 | 61% | 0.37 | 0.45 | 12% | 0% | 0.21 | 1.41 | possible | 390 | 756 | 1507 | 1.06 |
| `extra_teapot` | fit 0.31 | 4805 | `m0 r0.9` | 1024 | 63% | 0.48 | 0.24 | 2.9% | 1.9% | 0.48 | 1.71 | baked | 983 | 1941 | 3879 | 2.72 |
| `extra_wardrobe_small` | fit 0.52 | 4499 | `m0 r0.9` | 1024 | 60% | 0.27 | 0.44 | 2.8% | 0.0% | 0.30 | 1.51 | baked | 433 | 852 | 1699 | 1.20 |
| `fence` | 0.81 | 4500 | `m0 r0.9` | 1024 | 57% | 0.33 | 0.69 | 0.3% | 4.1% | 0.63 | 2.39 | baked | 543 | 1070 | 2136 | 1.50 |
| `festival_daruma` | fit 0.49 | 4917 | `m0 r0.9` | 1024 | 61% | 0.44 | 0.64 | 0.4% | 2.3% | 0.53 | 1.86 | baked | 455 | 906 | 1812 | 1.27 |
| `festival_drum` | 0.51 | 4500 | `m0 r0.9` | 1024 | 61% | 0.27 | 0.72 | 19% | 0.5% | 0.63 | 3.59 | baked | 400 | 775 | 1549 | 1.09 |
| `festival_koi_flag` | 0.50 | 4500 | `m0 r0.9` | 1024 | 54% | 0.43 | 0.36 | 2.8% | 0.1% | -0.06 | 0.92 |  | 598 | 1141 | 2259 | 1.60 |
| `festival_lantern_stand` | 0.67 | 4499 | `m0 r0.9` | 1024 | 59% | 0.35 | 0.53 | 0.2% | 0.1% | -0.00 | 0.95 |  | 531 | 1047 | 2086 | 1.47 |
| `fireplace` | fit 0.58 | 4499 | `m0 r0.9` | 1024 | 59% | 0.32 | 0.33 | 1.2% | 0.0% | 0.54 | 1.87 | baked | 329 | 640 | 1269 | 0.90 |
| `flower_bellflower_bloom` | 0.50 | 4498 | `m0 r0.92` (+1) | 1024 | 32% | 0.70 | 0.06 | 0% | 9.0% | 0.54 | 1.41 | baked | 673 | 1314 | 2611 | 1.84 |
| `flower_cosmos_bloom` | 0.50 | 4494 | `m0 r0.9` (+1) | 1024 | 28% | 0.32 | 0.40 | 1.9% | 0.0% | 0.38 | 1.95 | baked | 644 | 1225 | 2379 | 1.72 |
| `flower_daisy_bloom` | 0.50 | 4516 | `m0 r0.9` (+1) | 1024 | 41% | 0.27 | 0.47 | 2.4% | 0.0% | 0.31 | 1.47 | baked | 564 | 1022 | 2008 | 1.43 |
| `flower_gracidea_bloom` | 0.50 | 4798 | `m0 r0.9` (+1) | 1024 | 41% | 0.27 | 0.52 | 5.8% | 0.0% | 0.43 | 1.72 | baked | 445 | 856 | 1709 | 1.20 |
| `flower_hibiscus_bloom` | 0.50 | 4559 | `m0 r0.9` (+1) | 1024 | 33% | 0.32 | 0.43 | 0.0% | 0.0% | 0.44 | 1.58 | baked | 477 | 916 | 1821 | 1.29 |
| `flower_hyacinth_bloom` | 0.50 | 4498 | `m0 r0.92` (+1) | 1024 | 32% | 0.77 | 0.10 | 0% | 8.8% | 0.24 | 1.11 | possible | 489 | 898 | 1767 | 1.26 |
| `flower_lavender_bloom` | 0.50 | 4517 | `m0 r0.9` (+1) | 1024 | 36% | 0.30 | 0.17 | 3.0% | 0.1% | 0.15 | 1.25 | possible | 376 | 712 | 1346 | 1.00 |
| `flower_lily_bloom` | 0.50 | 4656 | `m0 r0.92` (+1) | 1024 | 26% | 0.73 | 0.05 | 0% | 21% | 0.73 | 1.54 | baked | 515 | 1000 | 1991 | 1.40 |
| `flower_lotus_bloom` | 0.50 | 4625 | `m0 r0.9` (+1) | 1024 | 38% | 0.32 | 0.37 | 32% | 0% | 0.78 | 3.18 | baked | 536 | 1059 | 2115 | 1.49 |
| `flower_mum_bloom` | 0.50 | 4695 | `m0 r0.9` (+1) | 1024 | 37% | 0.17 | 0.66 | 44% | 0.0% | 0.26 | 1.43 | possible | 305 | 553 | 1064 | 0.78 |
| `flower_orchid_bloom` | 0.50 | 4529 | `m0 r0.9` (+1) | 1024 | 37% | 0.24 | 0.49 | 20% | 0% | 0.54 | 1.90 | baked | 571 | 1118 | 2230 | 1.57 |
| `flower_pansy_bloom` | 0.50 | 4509 | `m0 r0.9` (+1) | 1024 | 40% | 0.23 | 0.51 | 7.1% | 0.0% | 0.25 | 1.45 | possible | 390 | 725 | 1433 | 1.02 |
| `flower_poppy_bloom` | 0.50 | 4562 | `m0 r0.92` (+1) | 1024 | 35% | 0.74 | 0.07 | 0% | 7.1% | 0.25 | 1.12 | possible | 578 | 1126 | 2245 | 1.58 |
| `flower_rose_bloom` | 0.50 | 4541 | `m0 r0.9` (+1) | 1024 | 36% | 0.26 | 0.37 | 17% | 0.0% | 0.49 | 1.61 | baked | 510 | 997 | 1985 | 1.40 |
| `flower_seed` | 0.50 | 4500 | `m0 r0.9` | 1024 | 57% | 0.20 | 0.64 | 37% | 0% | 0.74 | 3.10 | baked | 767 | 1526 | 3051 | 2.14 |
| `flower_sprout` | 0.50 | 4770 | `m0 r0.9` | 1024 | 64% | 0.35 | 0.45 | 18% | 0% | 0.67 | 2.56 | baked | 851 | 1691 | 3381 | 2.37 |
| `flower_sunflower_bloom` | 0.50 | 4496 | `m0 r0.9` (+1) | 1024 | 34% | 0.31 | 0.48 | 8.6% | 0% | 0.48 | 1.82 | baked | 443 | 872 | 1738 | 1.22 |
| `flower_tulip_bloom` | 0.50 | 4906 | `m0 r0.9` (+1) | 1024 | 48% | 0.24 | 0.48 | 16% | 0% | 0.26 | 3.00 | possible | 446 | 873 | 1732 | 1.23 |
| `flower_windflower_bloom` | 0.50 | 4707 | `m0 r0.92` (+1) | 1024 | 27% | 0.70 | 0.07 | 0.0% | 11% | 0.73 | 1.45 | baked | 614 | 1199 | 2387 | 1.68 |
| `flowerpot_pink` | 0.55 | 4500 | `m0 r0.9` | 1024 | 55% | 0.30 | 0.65 | 7.8% | 0% | 0.14 | 1.22 |  | 337 | 619 | 1221 | 0.87 |
| `flowerpot_white` | 0.55 | 4500 | `m0 r0.9` | 1024 | 55% | 0.34 | 0.61 | 7.9% | 4.9% | 0.12 | 1.24 |  | 337 | 619 | 1221 | 0.87 |
| `fountain_stone` | 1.16 | 4499 | `m0 r0.9` | 1024 | 61% | 0.57 | 0.21 | 0.3% | 1.4% | 0.59 | 1.62 | baked | 196 | 381 | 761 | 0.53 |
| `garden_beehive` | 0.58 | 4500 | `m0 r0.9` | 1024 | 58% | 0.36 | 0.67 | 1.9% | 0% | 0.53 | 2.00 | baked | 334 | 660 | 1313 | 0.93 |
| `garden_bird_bath` | 0.50 | 4498 | `m0 r0.9` | 1024 | 61% | 0.45 | 0.23 | 0% | 0% | 0.68 | 1.76 | baked | 447 | 884 | 1766 | 1.24 |
| `garden_lantern_post` | 0.71 | 4659 | `m0 r0.9` | 1024 | 59% | 0.21 | 0.17 | 29% | 1.0% | 0.04 | 1.48 |  | 645 | 1236 | 2470 | 1.73 |
| `garden_scarecrow` | 0.52 | 4500 | `m0 r0.9` | 1024 | 53% | 0.43 | 0.60 | 2.4% | 0.0% | 0.29 | 1.39 | possible | 605 | 1153 | 2254 | 1.62 |
| `garden_sunflower` | 0.69 | 4500 | `m0 r0.9` | 1024 | 61% | 0.43 | 0.70 | 1.4% | 0% | 0.30 | 1.53 | possible | 496 | 969 | 1931 | 1.36 |
| `garden_wheelbarrow` | 0.62 | 4499 | `m0 r0.9` | 1024 | 59% | 0.34 | 0.52 | 5.8% | 0% | 0.12 | 1.21 |  | 470 | 916 | 1815 | 1.29 |
| `glass_lamp` | fit 0.71 | 4500 | `m0 r0.9` | 1024 | 61% | 0.61 | 0.25 | 0.0% | 5.9% | 0.13 | 1.14 |  | 326 | 644 | 1286 | 0.90 |
| `guild_lantern` | 1.09 | 4499 | `m0 r0.9` | 1024 | 61% | 0.52 | 0.56 | 0.0% | 0.5% | 0.37 | 1.51 | baked | 337 | 664 | 1322 | 0.93 |
| `gummi_jar_shelf` | fit 0.92 | 4500 | `m0 r0.9` | 1024 | 47% | 0.46 | 0.46 | 1.0% | 1.6% | 0.17 | 1.37 | possible | 174 | 344 | 672 | 0.48 |
| `gummi_table` | fit 0.54 | 4499 | `m0 r0.9` | 1024 | 54% | 0.36 | 0.61 | 2.1% | 0% | 0.44 | 1.74 | baked | 344 | 670 | 1330 | 0.94 |
| `hammock` | 1.34 | 4970 | `m0 r0.9` | 1024 | 54% | 0.43 | 0.44 | 1.6% | 0.0% | 0.43 | 1.51 | baked | 315 | 596 | 1182 | 0.84 |
| `hedge` | 0.70 | 4500 | `m0 r0.9` | 1024 | 51% | 0.29 | 0.65 | 1.0% | 0.0% | 0.36 | 1.69 | baked | 236 | 434 | 825 | 0.61 |
| `hot_spring` | 0.92 | 4500 | `m0 r0.9` | 1024 | 60% | 0.47 | 0.17 | 2.7% | 0% | 0.28 | 1.33 | possible | 301 | 593 | 1186 | 0.83 |
| `house_dome` | 2.98 | 4500 | `m0 r0.9` | 1024 | 63% | 0.43 | 0.52 | 8.4% | 0.5% | 0.56 | 3.29 | baked | 76 | 146 | 292 | 0.21 |
| `house_h1s01` | 3.00 | 15000 | `m0 r0.9` | 1024 | 63% | 0.57 | 0.37 | 0.0% | 0.2% | 0.25 | 1.18 | possible | 78 | 155 | 309 | 0.22 |
| `house_h1s02` | 3.00 | 15000 | `m0 r0.9` | 1024 | 66% | 0.47 | 0.65 | 1.9% | 0% | 0.14 | 1.06 |  | 80 | 159 | 318 | 0.22 |
| `house_h1s03` | 3.00 | 15000 | `m0 r0.9` | 1024 | 64% | 0.61 | 0.44 | 0.2% | 0% | 0.13 | 1.03 |  | 77 | 154 | 309 | 0.22 |
| `house_h1s04` | 3.00 | 15000 | `m0 r0.9` | 1024 | 69% | 0.61 | 0.52 | 0.6% | 0% | 0.33 | 1.24 | possible | 77 | 154 | 307 | 0.22 |
| `house_h1s05` | 3.00 | 15000 | `m0 r0.9` | 1024 | 65% | 0.50 | 0.50 | 1.0% | 0% | -0.07 | 0.88 |  | 76 | 152 | 304 | 0.21 |
| `house_h1s06` | 3.00 | 14999 | `m0 r0.9` | 1024 | 64% | 0.41 | 0.53 | 3.2% | 0% | -0.03 | 0.85 |  | 75 | 149 | 298 | 0.21 |
| `house_h1s07` | 3.00 | 15000 | `m0 r0.9` | 1024 | 67% | 0.54 | 0.44 | 0.1% | 0.0% | 0.19 | 1.12 | possible | 79 | 157 | 315 | 0.22 |
| `house_h1s08` | 3.00 | 15000 | `m0 r0.9` | 1024 | 66% | 0.46 | 0.59 | 0.7% | 0% | 0.40 | 1.30 | baked | 76 | 152 | 304 | 0.21 |
| `house_h1s09` | 3.00 | 14999 | `m0 r0.9` | 1024 | 64% | 0.53 | 0.66 | 0.4% | 0.0% | 0.41 | 1.36 | baked | 76 | 152 | 303 | 0.21 |
| `house_h1s10` | 3.00 | 14999 | `m0 r0.9` | 1024 | 66% | 0.52 | 0.32 | 0.9% | 0% | 0.15 | 1.05 | possible | 76 | 153 | 306 | 0.21 |
| `house_h1s11` | 3.00 | 15000 | `m0 r0.9` | 1024 | 67% | 0.43 | 0.55 | 2.3% | 0% | -0.13 | 0.89 |  | 78 | 156 | 312 | 0.22 |
| `house_h1s12` | 3.00 | 14999 | `m0 r0.9` | 1024 | 66% | 0.46 | 0.60 | 0.8% | 0% | 0.18 | 1.07 | possible | 79 | 157 | 314 | 0.22 |
| `house_h1s13` | 3.00 | 15000 | `m0 r0.9` | 1024 | 67% | 0.48 | 0.39 | 2.8% | 0% | -0.42 | 0.50 |  | 78 | 156 | 312 | 0.22 |
| `house_h1s14` | 3.00 | 15000 | `m0 r0.9` | 1024 | 64% | 0.46 | 0.41 | 0.5% | 0% | -0.48 | 0.54 |  | 79 | 157 | 313 | 0.22 |
| `house_h1s15` | 3.00 | 15000 | `m0 r0.9` | 1024 | 66% | 0.50 | 0.37 | 1.6% | 0% | -0.25 | 0.73 |  | 77 | 153 | 305 | 0.21 |
| `house_h1s16` | 3.00 | 15000 | `m0 r0.9` | 1024 | 66% | 0.59 | 0.40 | 0.1% | 0% | -0.04 | 0.98 |  | 80 | 160 | 320 | 0.22 |
| `house_house` | 3.00 | 14999 | `m0 r0.9` | 1024 | 65% | 0.61 | 0.73 | 0.0% | 0% | -0.37 | 0.80 |  | 81 | 161 | 321 | 0.23 |
| `house_hut` | 2.83 | 4500 | `m0 r0.9` | 1024 | 51% | 0.26 | 0.61 | 20% | 0.0% | 0.61 | 2.86 | baked | 69 | 131 | 254 | 0.18 |
| `house_normal` | 1.69 | 4498 | `m0 r0.9` | 1024 | 62% | 0.37 | 0.69 | 12% | 0% | 0.48 | 2.17 | baked | 127 | 245 | 489 | 0.34 |
| `house_tent` | 2.48 | 4500 | `m0 r0.9` | 1024 | 57% | 0.39 | 0.64 | 25% | 0.0% | 0.00 | 1.14 |  | 78 | 154 | 307 | 0.22 |
| `house_tent_bulbasaur` | 2.40 | 14999 | `m0 r0.9` | 1024 | 67% | 0.47 | 0.39 | 0.0% | 0% | 0.64 | 1.70 | baked | 99 | 198 | 396 | 0.28 |
| `house_tent_charmander` | 2.40 | 15000 | `m0 r0.9` | 1024 | 67% | 0.48 | 0.63 | 0.4% | 0% | 0.58 | 1.64 | baked | 124 | 247 | 495 | 0.35 |
| `house_tent_chikorita` | 2.40 | 15000 | `m0 r0.9` | 1024 | 64% | 0.55 | 0.40 | 0.7% | 0.0% | 0.36 | 1.46 | baked | 98 | 196 | 390 | 0.27 |
| `house_tent_chimchar` | 2.40 | 15000 | `m0 r0.9` | 1024 | 68% | 0.43 | 0.71 | 0.0% | 0% | 0.30 | 1.42 | possible | 109 | 217 | 435 | 0.31 |
| `house_tent_cyndaquil` | 2.40 | 15000 | `m0 r0.9` | 1024 | 63% | 0.35 | 0.57 | 4.9% | 0% | 0.13 | 0.96 |  | 98 | 195 | 390 | 0.27 |
| `house_tent_mudkip` | 2.40 | 15000 | `m0 r0.9` | 1024 | 65% | 0.64 | 0.54 | 0.0% | 0.0% | -0.08 | 0.83 |  | 106 | 212 | 423 | 0.30 |
| `house_tent_phanpy` | 2.40 | 14999 | `m0 r0.9` | 1024 | 65% | 0.53 | 0.33 | 0.0% | 0% | 0.38 | 1.38 | baked | 97 | 193 | 387 | 0.27 |
| `house_tent_pikachu` | 2.40 | 15000 | `m0 r0.9` | 1024 | 64% | 0.45 | 0.56 | 0.3% | 0% | 0.47 | 1.82 | baked | 99 | 197 | 394 | 0.28 |
| `house_tent_piplup` | 2.40 | 15000 | `m0 r0.9` | 1024 | 67% | 0.60 | 0.39 | 0.3% | 0.0% | -0.22 | 0.87 |  | 99 | 198 | 395 | 0.28 |
| `house_tent_riolu` | 2.40 | 14999 | `m0 r0.9` | 1024 | 66% | 0.28 | 0.42 | 0.9% | 0% | 0.56 | 1.70 | baked | 112 | 223 | 446 | 0.31 |
| `house_tent_shinx` | 2.40 | 15000 | `m0 r0.9` | 1024 | 63% | 0.42 | 0.46 | 1.9% | 0% | 0.61 | 2.07 | baked | 106 | 211 | 422 | 0.30 |
| `house_tent_squirtle` | 2.40 | 15000 | `m0 r0.9` | 1024 | 64% | 0.50 | 0.41 | 0.1% | 0% | -0.20 | 0.82 |  | 89 | 177 | 354 | 0.25 |
| `house_tent_torchic` | 2.40 | 14999 | `m0 r0.9` | 1024 | 63% | 0.41 | 0.72 | 0.5% | 0% | 0.41 | 1.63 | baked | 96 | 192 | 384 | 0.27 |
| `house_tent_totodile` | 2.40 | 15000 | `m0 r0.9` | 1024 | 64% | 0.43 | 0.56 | 0.2% | 0.0% | 0.44 | 1.69 | baked | 101 | 201 | 401 | 0.28 |
| `house_tent_treecko` | 2.40 | 14999 | `m0 r0.9` | 1024 | 71% | 0.26 | 0.55 | 16% | 0% | 0.07 | 1.00 |  | 102 | 204 | 407 | 0.29 |
| `house_tent_turtwig` | 2.40 | 15000 | `m0 r0.9` | 1024 | 67% | 0.51 | 0.54 | 2.0% | 0% | 0.69 | 2.14 | baked | 105 | 210 | 420 | 0.29 |
| `iron_lantern` | 0.69 | 4695 | `m0 r0.9` | 1024 | 51% | 0.30 | 0.39 | 4.9% | 4.1% | 0.09 | 1.14 |  | 466 | 888 | 1762 | 1.25 |
| `kangaskhan_rock` | 1.09 | 4500 | `m0 r0.9` | 1024 | 62% | 0.29 | 0.44 | 22% | 0% | 0.69 | 3.52 | baked | 197 | 391 | 781 | 0.55 |
| `kecleon_wares_crate` | 0.62 | 4499 | `m0 r0.9` | 1024 | 58% | 0.38 | 0.44 | 3.0% | 0.0% | 0.56 | 2.07 | baked | 292 | 561 | 1117 | 0.79 |
| `kitchen_counter` | fit 0.79 | 4771 | `m0 r0.9` | 1024 | 57% | 0.38 | 0.54 | 0.4% | 0.1% | 0.66 | 2.04 | baked | 295 | 579 | 1151 | 0.81 |
| `kitchen_fridge` | fit 1.07 | 4500 | `m0 r0.9` | 1024 | 62% | 0.75 | 0.08 | 1.7% | 18% | 0.65 | 3.42 | baked | 279 | 554 | 1108 | 0.78 |
| `kitchen_microwave` | fit 0.51 | 4499 | `m0 r0.9` | 1024 | 59% | 0.49 | 0.36 | 4.1% | 6.1% | 0.47 | 2.26 | baked | 357 | 709 | 1410 | 0.99 |
| `kitchen_stove_small` | fit 0.59 | 4742 | `m0 r0.9` | 1024 | 55% | 0.20 | 0.13 | 23% | 0% | 0.62 | 2.97 | baked | 395 | 784 | 1564 | 1.10 |
| `kotatsu` | fit 0.46 | 4499 | `m0 r0.9` | 1024 | 58% | 0.31 | 0.64 | 22% | 0% | 0.66 | 3.25 | baked | 521 | 1031 | 2044 | 1.45 |
| `lake_bait_bucket` | 0.35 | 4499 | `m0 r0.9` | 1024 | 63% | 0.26 | 0.15 | 2.6% | 0.0% | 0.08 | 1.26 |  | 721 | 1427 | 2854 | 2.67 |
| `lake_driftwood` | 2.00 | 4500 | `m0 r0.9` | 1024 | 61% | 0.51 | 0.69 | 0.0% | 0.0% | 0.80 | 2.42 | baked | 201 | 397 | 792 | 0.74 |
| `lake_jetty` | 7.50 | 4499 | `m0 r0.9` | 1024 | 57% | 0.36 | 0.61 | 1.8% | 0% | 0.43 | 1.49 | baked | 56 | 110 | 218 | 0.21 |
| `lake_lily_pads` | 1.20 | 4500 | `m0 r0.9` | 1024 | 59% | 0.39 | 0.47 | 0.2% | 0% | 0.76 | 1.86 | baked | 281 | 552 | 1101 | 1.03 |
| `lake_mooring_post` | 0.90 | 4498 | `m0 r0.9` | 1024 | 57% | 0.30 | 0.59 | 8.0% | 0% | 0.41 | 1.93 | baked | 228 | 439 | 869 | 0.82 |
| `lake_pebbles` | 0.80 | 4748 | `m0 r0.9` | 1024 | 63% | 0.35 | 0.08 | 9.2% | 0.0% | 0.63 | 2.34 | baked | 349 | 689 | 1377 | 1.29 |
| `lake_reeds_a` | 1.80 | 4476 | `m0 r0.9` | 1024 | 54% | 0.29 | 0.44 | 18% | 0.0% | 0.46 | 2.04 | baked | 151 | 270 | 534 | 0.50 |
| `lake_reeds_b` | 1.40 | 4751 | `m0 r0.9` | 1024 | 57% | 0.27 | 0.72 | 4.9% | 0.0% | 0.37 | 1.67 | baked | 201 | 383 | 759 | 0.72 |
| `lake_signboard` | 1.40 | 4496 | `m0 r0.9` | 1024 | 61% | 0.38 | 0.59 | 1.7% | 0% | 0.74 | 2.75 | baked | 223 | 444 | 886 | 0.83 |
| `lake_tackle_box` | 0.45 | 4498 | `m0 r0.9` | 1024 | 58% | 0.33 | 0.38 | 12% | 0.7% | 0.29 | 1.88 | possible | 417 | 811 | 1609 | 1.52 |
| `lamp` | fit 0.63 | 4500 | `m0 r0.9` | 1024 | 58% | 0.67 | 0.58 | 0% | 0% | 0.36 | 1.17 | possible | 379 | 753 | 1505 | 1.06 |
| `lantern_paper` | 0.89 | 4499 | `m0 r0.9` | 1024 | 64% | 0.36 | 0.77 | 0.0% | 0% | 0.00 | 1.00 |  | 389 | 774 | 1546 | 1.09 |
| `lantern_stone` | 0.86 | 4500 | `m0 r0.9` | 1024 | 62% | 0.41 | 0.17 | 8.4% | 0.7% | 0.51 | 1.99 | baked | 317 | 631 | 1260 | 0.89 |
| `logs_large` | 1.12 | 4499 | `m0 r0.9` | 1024 | 45% | 0.32 | 0.72 | 12% | 0% | 0.47 | 2.81 | baked | 175 | 335 | 663 | 0.47 |
| `logs_small` | 0.67 | 4532 | `m0 r0.9` | 1024 | 56% | 0.32 | 0.67 | 8.5% | 0% | 0.39 | 2.04 | baked | 355 | 686 | 1365 | 0.96 |
| `logs_stacked` | 1.66 | 4500 | `m0 r0.9` | 1024 | 55% | 0.33 | 0.77 | 6.8% | 0% | 0.47 | 2.05 | baked | 109 | 213 | 422 | 0.30 |
| `loom` | fit 1.08 | 4999 | `m0 r0.9` | 1024 | 41% | 0.40 | 0.46 | 0.0% | 1.8% | 0.30 | 1.53 | possible | 165 | 320 | 630 | 0.45 |
| `mailbox` | 0.86 | 4500 | `m0 r0.9` | 1024 | 62% | 0.59 | 0.35 | 0.3% | 1.7% | 0.50 | 1.82 | baked | 424 | 842 | 1680 | 1.18 |
| `market_stall` | 1.06 | 4500 | `m0 r0.9` | 1024 | 56% | 0.30 | 0.70 | 2.5% | 0% | 0.61 | 2.13 | baked | 168 | 325 | 645 | 0.46 |
| `mission_board` | 1.83 | 4497 | `m0 r0.9` | 1024 | 57% | 0.44 | 0.55 | 0.3% | 0.2% | 0.38 | 1.57 | baked | 146 | 287 | 568 | 0.40 |
| `music_drum` | fit 0.69 | 4499 | `m0 r0.9` | 1024 | 56% | 0.39 | 0.30 | 7.5% | 1.3% | 0.42 | 1.92 | baked | 417 | 811 | 1615 | 1.14 |
| `music_gramophone` | fit 0.55 | 4500 | `m0 r0.9` | 1024 | 58% | 0.33 | 0.55 | 1.3% | 0.1% | 0.36 | 1.71 | baked | 477 | 929 | 1850 | 1.30 |
| `music_guitar` | fit 0.94 | 4500 | `m0 r0.9` | 1024 | 56% | 0.43 | 0.29 | 2.1% | 0.1% | 0.06 | 1.00 |  | 464 | 917 | 1822 | 1.29 |
| `music_harp` | fit 0.55 | 4864 | `m0 r0.9` | 1024 | 57% | 0.56 | 0.63 | 0.1% | 0.6% | 0.66 | 2.13 | baked | 565 | 1088 | 2166 | 1.53 |
| `music_stand` | fit 0.64 | 4499 | `m0 r0.9` | 1024 | 63% | 0.40 | 0.09 | 2.5% | 1.0% | 0.33 | 1.71 | baked | 578 | 1133 | 2248 | 1.59 |
| `music_violin` | fit 0.86 | 4627 | `m0 r0.9` | 1024 | 54% | 0.32 | 0.50 | 4.5% | 0.0% | 0.15 | 1.19 |  | 447 | 870 | 1732 | 1.22 |
| `outlaw_board` | 1.24 | 4500 | `m0 r0.9` | 1024 | 57% | 0.26 | 0.41 | 16% | 0.3% | 0.49 | 2.52 | baked | 181 | 345 | 687 | 0.48 |
| `patchwork_quilt_bed` | fit 0.59 | 5158 | `m0 r0.9` | 1024 | 58% | 0.36 | 0.51 | 1.4% | 0.0% | 0.71 | 2.98 | baked | 403 | 803 | 1593 | 1.13 |
| `pelipper_post_box` | 0.74 | 4500 | `m0 r0.9` | 1024 | 63% | 0.60 | 0.42 | 11% | 12% | 0.41 | 1.65 | baked | 433 | 858 | 1714 | 1.20 |
| `piano_upright` | fit 0.86 | 4499 | `m0 r0.9` | 1024 | 56% | 0.26 | 0.50 | 3.4% | 1.0% | 0.31 | 1.75 | baked | 222 | 433 | 863 | 0.61 |
| `pickup_plant_fiber` | 0.40 | 4500 | `m0 r0.9` | 1024 | 53% | 0.27 | 0.59 | 19% | 0% | 0.18 | 1.34 | possible | 619 | 1104 | 2177 | 1.55 |
| `pickup_twigs` | 0.40 | 4499 | `m0 r0.9` | 1024 | 53% | 0.22 | 0.63 | 23% | 0.0% | 0.34 | 1.66 | baked | 688 | 1259 | 2502 | 1.77 |
| `pickup_wood` | 0.60 | 2937 | `m0 r0.9` | 1024 | 54% | 0.33 | 0.73 | 2.9% | 0.0% | 0.06 | 1.04 |  | 467 | 905 | 1810 | 1.27 |
| `plank_shelf` | fit 0.77 | 4498 | `m0 r0.9` | 1024 | 53% | 0.34 | 0.58 | 3.2% | 0.0% | 0.32 | 1.49 | baked | 273 | 539 | 1064 | 0.76 |
| `plank_table` | 1.02 | 4500 | `m0 r0.9` | 1024 | 52% | 0.40 | 0.13 | 0.0% | 0% | 0.73 | 2.01 | baked | 214 | 423 | 835 | 0.59 |
| `plant_leafy` | 0.62 | 4500 | `m0 r0.9` | 1024 | 62% | 0.38 | 0.82 | 0.3% | 0% | 0.18 | 1.14 | possible | 374 | 734 | 1468 | 1.03 |
| `plant_tall` | 0.60 | 4725 | `m0 r0.9` | 1024 | 56% | 0.37 | 0.58 | 3.2% | 0.0% | 0.41 | 1.70 | baked | 422 | 787 | 1553 | 1.11 |
| `pokeball_bin` | fit 0.53 | 4500 | `m0 r0.9` | 1024 | 62% | 0.44 | 0.11 | 1.9% | 0.7% | 0.61 | 3.29 | baked | 424 | 841 | 1681 | 1.18 |
| `pokeball_lamp` | fit 0.50 | 4499 | `m0 r0.9` | 1024 | 61% | 0.46 | 0.50 | 0.8% | 0.2% | -0.52 | 0.60 |  | 484 | 958 | 1911 | 1.34 |
| `pokeball_shelf` | fit 0.56 | 4500 | `m0 r0.9` | 1024 | 59% | 0.25 | 0.57 | 3.7% | 0.0% | 0.30 | 1.44 | possible | 359 | 713 | 1419 | 1.00 |
| `pokeball_stool` | fit 0.46 | 4500 | `m0 r0.9` | 1024 | 65% | 0.51 | 0.19 | 0.2% | 2.9% | 0.37 | 1.37 | baked | 486 | 966 | 1931 | 1.36 |
| `pool_table` | fit 0.70 | 4827 | `m0 r0.9` | 1024 | 57% | 0.28 | 0.49 | 8.0% | 0.2% | 0.74 | 3.15 | baked | 386 | 754 | 1502 | 1.06 |
| `pot` | 0.41 | 4499 | `m0 r0.9` | 1024 | 63% | 0.45 | 0.72 | 5.8% | 0.0% | 0.36 | 1.77 | baked | 548 | 1089 | 2177 | 1.53 |
| `potters_wheel` | 0.75 | 4500 | `m0 r0.9` | 1024 | 64% | 0.31 | 0.62 | 21% | 0% | 0.38 | 1.97 | baked | 267 | 527 | 1052 | 0.74 |
| `punching_bag` | fit 0.86 | 4500 | `m0 r0.9` | 1024 | 66% | 0.29 | 0.67 | 5.2% | 0.4% | 0.47 | 2.17 | baked | 428 | 847 | 1693 | 1.19 |
| `rustic_stool` | 0.46 | 4816 | `m0 r0.9` | 1024 | 60% | 0.29 | 0.57 | 9.7% | 0% | 0.81 | 4.00 | baked | 420 | 830 | 1652 | 1.17 |
| `scenery_boulder` | 1.70 | 2886 | `m0 r0.9` | 1024 | 63% | 0.45 | 0.07 | 1.6% | 0% | -0.17 | 0.95 |  | 146 | 290 | 580 | 0.41 |
| `scenery_bush_leafy` | 1.20 | 2921 | `m0 r0.9` | 1024 | 53% | 0.31 | 0.66 | 3.1% | 0% | -0.09 | 0.92 |  | 166 | 306 | 611 | 0.43 |
| `scenery_bush_round` | 1.10 | 2797 | `m0 r0.9` | 1024 | 62% | 0.35 | 0.62 | 11% | 0% | 0.23 | 1.41 | possible | 197 | 386 | 772 | 0.54 |
| `scenery_canyon_shrub` | 1.00 | 4500 | `m0 r0.9` | 1024 | 56% | 0.42 | 0.76 | 2.9% | 0% | -0.05 | 0.96 |  | 226 | 428 | 836 | 0.60 |
| `scenery_cave_boulder` | 1.50 | 4500 | `m0 r0.9` | 1024 | 68% | 0.41 | 0.25 | 21% | 0% | 0.72 | 3.30 | baked | 167 | 334 | 668 | 0.47 |
| `scenery_cave_mouth` | 6.00 | 4500 | `m0 r0.9` | 1024 | 66% | 0.51 | 0.14 | 0.0% | 0% | 0.57 | 1.32 | baked | 45 | 89 | 178 | 0.13 |
| `scenery_cliff_rocks` | 1.50 | 4500 | `m0 r0.9` | 1024 | 66% | 0.43 | 0.19 | 0.0% | 0% | 0.43 | 1.26 | possible | 204 | 400 | 797 | 0.56 |
| `scenery_conifer_a` | 3.60 | 4858 | `m0 r0.9` | 1024 | 56% | 0.26 | 0.67 | 11% | 0% | 0.34 | 1.36 | baked | 79 | 158 | 316 | 0.22 |
| `scenery_conifer_c` | 3.00 | 4714 | `m0 r0.9` | 1024 | 59% | 0.22 | 0.86 | 21% | 0% | 0.12 | 1.10 |  | 73 | 140 | 281 | 0.20 |
| `scenery_dead_tree` | 2.00 | 4499 | `m0 r0.9` | 1024 | 61% | 0.32 | 0.37 | 5.8% | 0% | 0.15 | 1.15 |  | 215 | 415 | 823 | 0.58 |
| `scenery_fern` | 0.80 | 1474 | `m0 r0.9` | 1024 | 57% | 0.32 | 0.76 | 0.0% | 0% | -0.10 | 0.96 |  | 505 | 1004 | 2008 | 1.41 |
| `scenery_flower_bush` | 1.00 | 2796 | `m0 r0.9` | 1024 | 57% | 0.39 | 0.49 | 0.0% | 0% | -0.38 | 0.91 |  | 220 | 417 | 834 | 0.59 |
| `scenery_garden_boulder` | 1.50 | 4500 | `m0 r0.9` | 1024 | 69% | 0.39 | 0.08 | 2.2% | 0% | 0.48 | 1.31 | baked | 163 | 320 | 638 | 0.45 |
| `scenery_gracidea_stump` | 3.00 | 4500 | `m0 r0.9` | 1024 | 60% | 0.48 | 0.70 | 0% | 0.2% | 0.47 | 1.44 | baked | 90 | 172 | 340 | 0.24 |
| `scenery_grass_clump` | 0.55 | 1414 | `m0 r0.9` | 1024 | 54% | 0.33 | 0.74 | 2.5% | 0% | -0.05 | 1.02 |  | 556 | 1110 | 2220 | 1.56 |
| `scenery_ice_arch` | 4.00 | 4498 | `m0 r0.9` | 1024 | 67% | 0.62 | 0.42 | 0% | 6.0% | 0.44 | 1.46 | baked | 70 | 137 | 273 | 0.19 |
| `scenery_ice_pillar` | 2.50 | 4500 | `m0 r0.9` | 1024 | 65% | 0.75 | 0.34 | 0% | 0.1% | -0.06 | 0.98 |  | 119 | 236 | 472 | 0.33 |
| `scenery_log_fallen` | 2.20 | 2937 | `m0 r0.9` | 1024 | 54% | 0.33 | 0.73 | 2.9% | 0.0% | 0.06 | 1.04 |  | 127 | 247 | 494 | 0.35 |
| `scenery_mesa_wall` | 4.00 | 4500 | `m0 r0.9` | 1024 | 65% | 0.55 | 0.64 | 0.0% | 0% | 0.73 | 1.26 | possible | 60 | 117 | 233 | 0.16 |
| `scenery_mushroom_cluster` | 0.50 | 1432 | `m0 r0.9` | 1024 | 60% | 0.40 | 0.66 | 0.1% | 0% | -0.38 | 0.61 |  | 461 | 921 | 1843 | 1.29 |
| `scenery_pine_small` | 2.00 | 2870 | `m0 r0.9` | 1024 | 60% | 0.35 | 0.73 | 11% | 0% | 0.11 | 1.12 |  | 226 | 448 | 896 | 0.63 |
| `scenery_plank_bridge` | 3.50 | 4500 | `m0 r0.9` | 1024 | 63% | 0.50 | 0.75 | 0.1% | 0% | 0.23 | 1.18 | possible | 97 | 186 | 369 | 0.26 |
| `scenery_rail_fence` | 2.00 | 4500 | `m0 r0.9` | 1024 | 68% | 0.50 | 0.67 | 1.7% | 0% | 0.38 | 1.39 | baked | 196 | 384 | 766 | 0.54 |
| `scenery_red_rocks` | 1.20 | 4498 | `m0 r0.9` | 1024 | 66% | 0.44 | 0.79 | 0.1% | 0% | 0.30 | 1.18 | possible | 224 | 439 | 874 | 0.62 |
| `scenery_rock_mossy_a` | 0.90 | 2896 | `m0 r0.9` | 1024 | 60% | 0.44 | 0.16 | 1.2% | 0% | -0.21 | 0.88 |  | 252 | 503 | 1006 | 0.71 |
| `scenery_rock_mossy_b` | 1.30 | 2886 | `m0 r0.9` | 1024 | 58% | 0.58 | 0.28 | 0.1% | 0.0% | -0.27 | 0.86 |  | 243 | 480 | 959 | 0.67 |
| `scenery_snow_rock` | 1.20 | 4498 | `m0 r0.9` | 1024 | 68% | 0.62 | 0.08 | 1.2% | 4.8% | 0.59 | 1.60 | baked | 222 | 443 | 885 | 0.62 |
| `scenery_snowflake_dais` | 3.00 | 4498 | `m0 r0.9` | 1024 | 64% | 0.56 | 0.23 | 0% | 0.0% | 0.33 | 1.14 | possible | 102 | 199 | 396 | 0.28 |
| `scenery_spring_boulder` | 2.00 | 4499 | `m0 r0.9` | 1024 | 67% | 0.50 | 0.23 | 3.0% | 0% | 0.01 | 0.99 |  | 119 | 236 | 470 | 0.33 |
| `scenery_spring_crystal` | 1.50 | 4498 | `m0 r0.9` | 1024 | 62% | 0.43 | 0.39 | 2.5% | 0% | 0.25 | 1.54 | possible | 157 | 297 | 590 | 0.42 |
| `scenery_spring_ledge` | 6.00 | 4496 | `m0 r0.9` | 1024 | 65% | 0.48 | 0.19 | 0.1% | 0% | 0.16 | 1.17 | possible | 40 | 79 | 158 | 0.11 |
| `scenery_stump_small` | 0.75 | 2798 | `m0 r0.9` | 1024 | 58% | 0.41 | 0.64 | 0.0% | 0% | 0.35 | 1.28 | possible | 346 | 680 | 1360 | 0.95 |
| `scenery_torch_post` | 1.50 | 2870 | `m0 r0.9` | 1024 | 59% | 0.37 | 0.77 | 2.9% | 0% | -0.05 | 0.85 |  | 356 | 699 | 1397 | 0.98 |
| `sewing_machine` | fit 0.68 | 4500 | `m0 r0.9` | 1024 | 59% | 0.29 | 0.40 | 7.6% | 0.2% | 0.63 | 2.51 | baked | 388 | 760 | 1508 | 1.07 |
| `sign` | 0.85 | 4500 | `m0 r0.9` | 1024 | 57% | 0.55 | 0.81 | 0.3% | 0% | 0.40 | 1.32 | baked | 329 | 650 | 1296 | 0.91 |
| `sign_crossroads` | 1.75 | 4500 | `m0 r0.9` | 1024 | 49% | 0.43 | 0.69 | 0.0% | 0% | -0.04 | 0.99 |  | 159 | 305 | 605 | 0.43 |
| `snorlax_beanbag` | fit 0.55 | 4878 | `m0 r0.9` | 1024 | 62% | 0.45 | 0.37 | 3.0% | 0.1% | 0.50 | 2.14 | baked | 435 | 866 | 1731 | 1.22 |
| `sofa_cozy` | fit 0.86 | 4500 | `m0 r0.9` | 1024 | 63% | 0.24 | 0.74 | 17% | 0% | 0.79 | 3.69 | baked | 297 | 592 | 1180 | 0.83 |
| `spinda_juice_bar` | 0.88 | 4500 | `m0 r0.9` | 1024 | 62% | 0.35 | 0.57 | 20% | 0.0% | 0.68 | 4.36 | baked | 246 | 478 | 954 | 0.67 |
| `spinning_wheel` | fit 0.46 | 4500 | `m0 r0.9` | 1024 | 55% | 0.31 | 0.46 | 4.7% | 0.1% | 0.28 | 1.67 | possible | 598 | 1097 | 2185 | 1.54 |
| `spooky_candelabra` | fit 0.58 | 4500 | `m0 r0.9` | 1024 | 63% | 0.31 | 0.20 | 9.2% | 0.0% | 0.14 | 1.48 |  | 627 | 1239 | 2471 | 1.74 |
| `spooky_cauldron` | 0.50 | 4500 | `m0 r0.9` | 1024 | 61% | 0.28 | 0.35 | 15% | 0.4% | 0.48 | 2.30 | baked | 430 | 846 | 1690 | 1.19 |
| `spooky_crystal_ball` | fit 0.59 | 4500 | `m0 r0.9` | 1024 | 65% | 0.60 | 0.30 | 2.6% | 6.5% | 0.47 | 1.77 | baked | 406 | 808 | 1615 | 1.13 |
| `spooky_ghost_lamp` | fit 0.86 | 4500 | `m0 r0.9` | 1024 | 63% | 0.37 | 0.34 | 9.5% | 0.3% | 0.18 | 1.41 | possible | 442 | 880 | 1759 | 1.23 |
| `spooky_gravestone` | 0.48 | 4496 | `m0 r0.9` | 1024 | 60% | 0.30 | 0.16 | 26% | 0.1% | 0.58 | 3.80 | baked | 456 | 894 | 1776 | 1.25 |
| `spooky_pumpkin` | 0.50 | 4500 | `m0 r0.9` | 1024 | 65% | 0.45 | 0.83 | 0.2% | 1.2% | 0.44 | 1.59 | baked | 468 | 928 | 1855 | 1.30 |
| `statue_chatot` | 0.72 | 4499 | `m0 r0.9` | 1024 | 62% | 0.32 | 0.18 | 3.2% | 0.0% | 0.26 | 1.44 | possible | 485 | 952 | 1900 | 1.34 |
| `statue_chikorita` | 0.66 | 5083 | `m0 r0.9` | 1024 | 62% | 0.41 | 0.19 | 9.0% | 0.5% | 0.63 | 2.78 | baked | 438 | 869 | 1738 | 1.22 |
| `statue_cyndaquil` | 0.73 | 4500 | `m0 r0.9` | 1024 | 63% | 0.37 | 0.33 | 2.2% | 0% | 0.59 | 2.37 | baked | 385 | 762 | 1521 | 1.07 |
| `statue_dungeon` | 0.89 | 4500 | `m0 r0.9` | 1024 | 61% | 0.36 | 0.16 | 5.2% | 0.0% | 0.48 | 1.92 | baked | 272 | 532 | 1061 | 0.75 |
| `statue_eevee` | 0.63 | 4500 | `m0 r0.9` | 1024 | 61% | 0.34 | 0.18 | 6.5% | 0.1% | 0.46 | 2.26 | baked | 397 | 781 | 1560 | 1.10 |
| `statue_friend` | 0.66 | 4499 | `m0 r0.9` | 1024 | 62% | 0.51 | 0.12 | 1.6% | 1.5% | 0.60 | 2.27 | baked | 373 | 738 | 1475 | 1.04 |
| `statue_groudon` | 0.64 | 4500 | `m0 r0.9` | 1024 | 61% | 0.18 | 0.65 | 37% | 0% | 0.32 | 1.69 | baked | 315 | 593 | 1177 | 0.83 |
| `statue_guild` | 0.84 | 4500 | `m0 r0.9` | 1024 | 61% | 0.49 | 0.08 | 1.4% | 0.3% | 0.47 | 1.67 | baked | 363 | 711 | 1418 | 1.00 |
| `statue_jirachi` | 0.92 | 4499 | `m0 r0.9` | 1024 | 60% | 0.41 | 0.15 | 8.7% | 2.0% | 0.65 | 2.97 | baked | 253 | 496 | 993 | 0.70 |
| `statue_lugia` | 0.75 | 4500 | `m0 r0.9` | 1024 | 61% | 0.50 | 0.08 | 6.7% | 2.8% | 0.66 | 2.35 | baked | 310 | 598 | 1191 | 0.84 |
| `statue_manaphy` | 0.63 | 4500 | `m0 r0.9` | 1024 | 63% | 0.41 | 0.08 | 2.5% | 0.0% | 0.49 | 1.90 | baked | 377 | 748 | 1499 | 1.05 |
| `statue_pikachu` | 0.66 | 4500 | `m0 r0.9` | 1024 | 62% | 0.40 | 0.12 | 1.5% | 0.0% | 0.55 | 2.05 | baked | 431 | 853 | 1707 | 1.20 |
| `statue_piplup` | 0.54 | 5114 | `m0 r0.9` | 1024 | 63% | 0.38 | 0.32 | 22% | 2.1% | 0.47 | 2.54 | baked | 460 | 909 | 1817 | 1.28 |
| `statue_riolu` | 0.66 | 4499 | `m0 r0.9` | 1024 | 61% | 0.32 | 0.14 | 5.9% | 0.1% | 0.53 | 2.06 | baked | 406 | 808 | 1614 | 1.13 |
| `statue_totodile` | 0.71 | 4500 | `m0 r0.9` | 1024 | 60% | 0.32 | 0.19 | 8.4% | 0.2% | 0.55 | 2.53 | baked | 367 | 723 | 1444 | 1.02 |
| `statue_wigglytuff` | 0.72 | 4498 | `m0 r0.9` | 1024 | 61% | 0.40 | 0.14 | 3.1% | 0.0% | 0.45 | 1.90 | baked | 366 | 720 | 1437 | 1.01 |
| `storage_box` | fit 1.00 | 4870 | `m0 r0.9` | 1024 | 63% | 0.33 | 0.55 | 2.4% | 0.2% | 0.31 | 1.76 | baked | 219 | 429 | 855 | 0.60 |
| `stove` | fit 0.60 | 4500 | `m0 r0.9` | 1024 | 57% | 0.20 | 0.20 | 27% | 0% | 0.52 | 2.18 | baked | 374 | 735 | 1470 | 1.03 |
| `stump_chair` | 0.44 | 4499 | `m0 r0.9` | 1024 | 64% | 0.39 | 0.52 | 20% | 14% | 0.84 | 49.01 | baked | 516 | 1020 | 2039 | 1.43 |
| `stump_chair_indoors` | fit 0.46 | 4499 | `m0 r0.9` | 1024 | 64% | 0.37 | 0.81 | 20% | 0% | 0.85 | 16.93 | baked | 493 | 976 | 1951 | 1.37 |
| `stump_table` | 1.50 | 14999 | `m0 r0.9` | 1024 | 60% | 0.44 | 0.82 | 0% | 0% | 0.81 | 1.61 | baked | 181 | 362 | 725 | 0.51 |
| `stump_table_indoors` | fit 1.04 | 14999 | `m0 r0.9` | 1024 | 60% | 0.44 | 0.82 | 0% | 0% | 0.81 | 1.61 | baked | 261 | 522 | 1044 | 0.73 |
| `sudowoodo_stand` | 1.60 | 4500 | `m1 r1 +MR+N (map: m0.01 r0.89, 0% metal)` | 1024 | 61% | 0.46 | 0.60 | 0.4% | 0.0% | 0.70 | 2.50 | baked | 241 | 444 | 878 | 0.62 |
| `table` | fit 0.92 | 11406 | `m0 r0.9` | 1024 | 54% | 0.33 | 0.93 | 0% | 0% | 0.56 | 1.11 | possible | 217 | 429 | 859 | 0.60 |
| `teaset` | fit 0.31 | 4500 | `m0 r0.9` | 1024 | 62% | 0.40 | 0.61 | 5.9% | 0.1% | 0.55 | 2.53 | baked | 729 | 1441 | 2876 | 2.02 |
| `tech_console` | fit 0.31 | 4499 | `m0 r0.9` | 1024 | 61% | 0.40 | 0.21 | 1.5% | 0.8% | 0.76 | 3.83 | baked | 993 | 1955 | 3890 | 2.74 |
| `tech_lava_lamp` | fit 0.86 | 4500 | `m0 r0.9` | 1024 | 65% | 0.55 | 0.42 | 0.1% | 1.5% | 0.27 | 1.37 | possible | 457 | 910 | 1820 | 1.28 |
| `tech_pc` | fit 0.49 | 4498 | `m0 r0.9` | 1024 | 61% | 0.44 | 0.31 | 3.9% | 4.3% | 0.53 | 3.06 | baked | 381 | 745 | 1485 | 1.05 |
| `tech_radio` | fit 0.31 | 5380 | `m0 r0.9` | 1024 | 49% | 0.28 | 0.58 | 14% | 0.1% | 0.42 | 1.75 | baked | 732 | 1465 | 2775 | 2.06 |
| `tech_speaker` | fit 0.82 | 4500 | `m0 r0.9` | 1024 | 61% | 0.30 | 0.45 | 5.3% | 0% | 0.56 | 2.39 | baked | 307 | 608 | 1207 | 0.85 |
| `tech_tv` | fit 0.56 | 4500 | `m0 r0.9` | 1024 | 62% | 0.24 | 0.43 | 14% | 0.1% | 0.37 | 2.80 | baked | 396 | 784 | 1566 | 1.10 |
| `tent` | 2.48 | 4500 | `m0 r0.9` | 1024 | 57% | 0.39 | 0.64 | 25% | 0.0% | 0.00 | 1.14 |  | 78 | 154 | 307 | 0.22 |
| `tent_bulbasaur` | 2.00 | 14999 | `m0 r0.9` | 1024 | 67% | 0.47 | 0.39 | 0.0% | 0% | 0.64 | 1.70 | baked | 119 | 238 | 476 | 0.33 |
| `tent_camping` | 0.95 | 4500 | `m0 r0.9` | 1024 | 61% | 0.29 | 0.25 | 14% | 0% | 0.58 | 2.33 | baked | 308 | 610 | 1217 | 0.86 |
| `tent_charmander` | 2.00 | 15000 | `m0 r0.9` | 1024 | 67% | 0.48 | 0.63 | 0.4% | 0% | 0.58 | 1.64 | baked | 148 | 297 | 594 | 0.42 |
| `tent_chikorita` | 2.00 | 15000 | `m0 r0.9` | 1024 | 64% | 0.55 | 0.40 | 0.7% | 0.0% | 0.36 | 1.46 | baked | 118 | 235 | 469 | 0.33 |
| `tent_chimchar` | 2.00 | 15000 | `m0 r0.9` | 1024 | 68% | 0.43 | 0.71 | 0.0% | 0% | 0.30 | 1.42 | possible | 131 | 261 | 522 | 0.37 |
| `tent_cyndaquil` | 2.00 | 15000 | `m0 r0.9` | 1024 | 63% | 0.35 | 0.57 | 4.9% | 0% | 0.13 | 0.96 |  | 117 | 234 | 468 | 0.33 |
| `tent_mudkip` | 2.00 | 15000 | `m0 r0.9` | 1024 | 65% | 0.64 | 0.54 | 0.0% | 0.0% | -0.08 | 0.83 |  | 127 | 254 | 508 | 0.36 |
| `tent_phanpy` | 2.00 | 14999 | `m0 r0.9` | 1024 | 65% | 0.53 | 0.33 | 0.0% | 0% | 0.38 | 1.38 | baked | 116 | 232 | 464 | 0.33 |
| `tent_pikachu` | 2.00 | 15000 | `m0 r0.9` | 1024 | 64% | 0.45 | 0.56 | 0.3% | 0% | 0.47 | 1.82 | baked | 118 | 236 | 473 | 0.33 |
| `tent_piplup` | 2.00 | 15000 | `m0 r0.9` | 1024 | 67% | 0.60 | 0.39 | 0.3% | 0.0% | -0.22 | 0.87 |  | 119 | 237 | 475 | 0.33 |
| `tent_plain` | 2.56 | 4622 | `m0 r0.9` | 1024 | 59% | 0.50 | 0.41 | 0.5% | 0.0% | 0.77 | 3.00 | baked | 100 | 198 | 396 | 0.28 |
| `tent_riolu` | 2.00 | 14999 | `m0 r0.9` | 1024 | 66% | 0.28 | 0.42 | 0.9% | 0% | 0.56 | 1.70 | baked | 134 | 268 | 535 | 0.38 |
| `tent_shinx` | 2.00 | 15000 | `m0 r0.9` | 1024 | 63% | 0.42 | 0.46 | 1.9% | 0% | 0.61 | 2.07 | baked | 127 | 253 | 506 | 0.35 |
| `tent_squirtle` | 2.00 | 15000 | `m0 r0.9` | 1024 | 64% | 0.50 | 0.41 | 0.1% | 0% | -0.20 | 0.82 |  | 107 | 213 | 425 | 0.30 |
| `tent_torchic` | 2.00 | 14999 | `m0 r0.9` | 1024 | 63% | 0.41 | 0.72 | 0.5% | 0% | 0.41 | 1.63 | baked | 116 | 231 | 461 | 0.32 |
| `tent_totodile` | 2.00 | 15000 | `m0 r0.9` | 1024 | 64% | 0.43 | 0.56 | 0.2% | 0.0% | 0.44 | 1.69 | baked | 121 | 241 | 481 | 0.34 |
| `tent_treecko` | 2.00 | 14999 | `m0 r0.9` | 1024 | 71% | 0.26 | 0.55 | 16% | 0% | 0.07 | 1.00 |  | 122 | 244 | 489 | 0.34 |
| `tent_turtwig` | 2.00 | 15000 | `m0 r0.9` | 1024 | 67% | 0.51 | 0.54 | 2.0% | 0% | 0.69 | 2.14 | baked | 126 | 252 | 504 | 0.35 |
| `toys_ball_pit` | fit 0.46 | 4536 | `m0 r0.9` | 1024 | 61% | 0.29 | 0.73 | 22% | 0% | 0.57 | 2.56 | baked | 434 | 848 | 1693 | 1.19 |
| `toys_blocks` | fit 0.46 | 4498 | `m0 r0.9` | 1024 | 63% | 0.41 | 0.68 | 0.8% | 0.0% | 0.41 | 1.82 | baked | 513 | 1016 | 2023 | 1.43 |
| `toys_kite` | 0.63 | 4692 | `m0 r0.9` | 1024 | 58% | 0.38 | 0.42 | 11% | 0.0% | 0.15 | 1.27 |  | 577 | 1107 | 2205 | 1.55 |
| `toys_plush` | fit 0.46 | 4500 | `m0 r0.9` | 1024 | 62% | 0.61 | 0.68 | 4.0% | 0% | 0.25 | 1.21 | possible | 580 | 1157 | 2311 | 1.62 |
| `toys_rocking_horse` | fit 0.46 | 4499 | `m0 r0.9` | 1024 | 60% | 0.33 | 0.50 | 5.5% | 0% | 0.11 | 1.10 |  | 647 | 1277 | 2549 | 1.79 |
| `toys_train` | fit 0.51 | 4500 | `m0 r0.9` | 1024 | 55% | 0.29 | 0.44 | 15% | 0.0% | 0.51 | 2.26 | baked | 396 | 768 | 1517 | 1.08 |
| `treasure_chest_deluxe` | fit 0.46 | 4500 | `m0 r0.9` | 1024 | 58% | 0.40 | 0.67 | 2.5% | 1.2% | 0.43 | 2.34 | baked | 430 | 846 | 1687 | 1.19 |
| `tree_town` | 2.22 | 5240 | `m0 r0.9` | 1024 | 31% | 0.30 | 0.72 | 4.3% | 0% | 0.32 | 1.46 | baked | 80 | 161 | 294 | 0.23 |
| `trophy_bronze` | fit 0.48 | 4520 | `m0 r0.9` | 1024 | 62% | 0.42 | 0.46 | 6.6% | 0.2% | 0.45 | 1.74 | baked | 495 | 984 | 1965 | 1.38 |
| `trophy_diamond` | fit 0.48 | 4520 | `m0 r0.9` | 1024 | 62% | 0.69 | 0.21 | 6.6% | 0.2% | 0.34 | 1.72 | baked | 495 | 984 | 1965 | 1.38 |
| `trophy_gold` | fit 0.48 | 4520 | `m0 r0.9` | 1024 | 62% | 0.53 | 0.54 | 6.6% | 0.3% | 0.39 | 1.76 | baked | 495 | 984 | 1965 | 1.38 |
| `trophy_master` | fit 0.59 | 4499 | `m0 r0.9` | 1024 | 63% | 0.40 | 0.46 | 0.4% | 0.4% | 0.07 | 1.29 |  | 524 | 1042 | 2084 | 1.46 |
| `trophy_shelf` | fit 0.92 | 4498 | `m0 r0.9` | 1024 | 58% | 0.37 | 0.69 | 0.4% | 0.0% | 0.60 | 1.92 | baked | 291 | 566 | 1123 | 0.79 |
| `trophy_silver` | fit 0.48 | 4520 | `m0 r0.9` | 1024 | 62% | 0.71 | 0.08 | 6.6% | 11% | 0.33 | 1.72 | baked | 495 | 984 | 1965 | 1.38 |
| `trunk_large` | 1.01 | 4499 | `m0 r0.9` | 1024 | 64% | 0.39 | 0.52 | 20% | 14% | 0.84 | 49.01 | baked | 225 | 444 | 889 | 0.62 |
| `trunk_small` | 0.63 | 4499 | `m0 r0.9` | 1024 | 64% | 0.39 | 0.52 | 20% | 14% | 0.84 | 49.01 | baked | 360 | 712 | 1424 | 1.00 |
| `vase` | fit 0.55 | 4500 | `m0 r0.9` | 1024 | 62% | 0.55 | 0.32 | 0.0% | 3.2% | 0.21 | 1.24 | possible | 599 | 1178 | 2346 | 1.65 |
| `wardrobe_closet` | fit 0.87 | 4500 | `m0 r0.9` | 1024 | 53% | 0.40 | 0.56 | 0.8% | 0% | 0.49 | 2.14 | baked | 256 | 494 | 982 | 0.69 |
| `well` | 1.15 | 15000 | `m0 r0.9` | 1024 | 59% | 0.34 | 0.49 | 0.1% | 0% | 0.24 | 1.14 | possible | 169 | 334 | 667 | 0.47 |
| `winter_candy_cane` | 0.63 | 4500 | `m0 r0.9` | 1024 | 62% | 0.63 | 0.39 | 0.0% | 13% | 0.25 | 1.44 | possible | 692 | 1372 | 2742 | 1.93 |
| `winter_cocoa` | fit 0.46 | 4500 | `m0 r0.9` | 1024 | 60% | 0.38 | 0.57 | 8.7% | 1.7% | 0.31 | 1.73 | baked | 464 | 915 | 1830 | 1.28 |
| `winter_pine` | 0.67 | 4500 | `m0 r0.9` | 1024 | 60% | 0.47 | 0.28 | 10% | 8.7% | 0.57 | 2.92 | baked | 408 | 793 | 1580 | 1.11 |
| `winter_present` | fit 0.54 | 4666 | `m0 r0.9` | 1024 | 58% | 0.32 | 0.65 | 15% | 0% | 0.55 | 3.09 | baked | 364 | 720 | 1436 | 1.01 |
| `winter_snowman` | 0.48 | 4500 | `m0 r0.9` | 1024 | 62% | 0.63 | 0.32 | 0.1% | 5.0% | 0.33 | 1.59 | baked | 596 | 1182 | 2363 | 1.66 |
| `wonder_tile_plinth` | 0.92 | 4500 | `m0 r0.9` | 1024 | 62% | 0.46 | 0.19 | 1.2% | 0.0% | 0.72 | 3.23 | baked | 219 | 436 | 872 | 0.61 |
| `woven_basket` | 0.50 | 4829 | `m0 r0.9` | 1024 | 63% | 0.50 | 0.66 | 0.1% | 0% | 0.58 | 1.68 | baked | 463 | 899 | 1783 | 1.26 |

<!-- measure:model-materials:end -->
