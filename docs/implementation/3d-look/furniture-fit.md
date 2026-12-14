# 3D furniture: fit audit (pivot, footprint fill, height)

Part of #4859, after the bounds (#4869) and the one fit rule (#4870). Every
furniture row that stands a shipped model, 247 of them, stood at rot 0 by
`furniture3dFit` from its measured box (`FURNITURE_MODEL_BOUNDS`, read off
the CDN by `pnpm run measure:furniture-models`) in a room away from its
walls. The yard stands a fitted model on the same spot plan, so this is both
views. The audit is `src/testing/furniture-3d-fit-audit.ts`. Its spec,
`src/app/features/home/lib/furniture-3d-fit-audit.spec.ts`, holds every row
to the thresholds below, checks each row's numbers against the room's own
`home3dStandModel`, and fails while the generated section at the end of this
file is not what `pnpm run audit:furniture-fit -- --write` writes. No CDN is
read: the boxes are the committed table. Everything above the generated
section is the reading, written by hand.

## The thresholds

- **Fill:** at least 0.9 of the footprint on its long axis, and at least 0.6
  on its short axis. A piece whose fit row stands it against the back wall
  (`anchor: 'back'`) is let off the short axis when that axis is its depth.
  For a square footprint the long axis is the one the model fills more. A
  surface piece (a vase on a table) is an ornament, not a floor piece, and
  is held to its height band only.
- **Height:** inside its band in `FURNITURE_3D_HEIGHTS.bands`, in table tops
  (the crate-high `tableTopCells`, so every piece is read against the same
  table, as the owner asked on 2026-11-20). `top`: a piece held to a top,
  0.4 of a table top up to its own top. `stool`: 0.5 to 1, under the table
  it is pulled up to. `seat`: 0.5 to 1.5, a seat and its back. `surface`:
  no taller than the table under it. `piece`: anything else on one or two
  cells, up to 2.5 tops, which is 1.21 of the leader's sprite. A tall table,
  a flat row's model and a piece of four cells or more that no top holds are
  left to their picture's height (`picture`).
- **Exceptions:** a row that misses a threshold carries an `exception` on its
  `FURNITURE_3D_FIT_ROWS` row, a reason in words. The spec fails a miss
  without one, and an exception that excuses no miss.

## What the owner named

- **`campfire`, off its pivot.** Its file is centered on its pivot (0, 0, 0
  to a thousandth). What stood it off-center was the yard's old stand at the
  registry size. Since #4870 the yard fits it like the room: centered on its
  cell, 0.99 of it. The spec stands it in the yard with its mesh moved 0.3
  off the pivot, and the box still lands on the cell's middle. The one file
  that really is off its pivot is `extra_crates` (its box's center is 0.039
  across and 0.433 up), and the fit centers it the same way.
- **`rustic_stool`, oversized.** It stood 1.15 table tops, taller than the
  table it goes with. `heightCells: 0.85` holds it to a table top. Two other
  stools did the same and take the same row: `pokeball_stool`,
  `cottage_mushroom_stool`.
- **`chair_wood`, `table`, `lamp`, oversized.** Each filled its whole
  footprint at its picture's height: the chair at 0.78 of the leader, the
  lamp a barrel-wide 0.77, and the table a 1 × 1 slab. Now the chair and
  the lamp stand 1.1 cells (0.63 of the leader) and the table at 0.85 of its
  fit. Each has `stretch: 1`, so it keeps its proportions rather than being
  pulled back out to its cell. Each is smaller than its cell on purpose, so
  each carries an exception for the fill.
- **`kitchen_fridge`, oversized.** It stood 1.32 of the leader, its full
  37 px picture, the picture's top face included. `heightCells: 1.75` holds
  it to the leader's own height, at its proportions (fill 0.75, excepted).
- **`patchwork_quilt_bed` and `kotatsu`, tiny.** Neither the table press nor
  `heightAllowance` shrank them: the kotatsu stood 0.17, under its 0.425
  top, and both pictures are tall turnaround frames that never bind. Each is
  a near-square model (1.29 : 1 and 1 : 1) on a two-cell footprint, so the
  depth held it to half its width. `stretch: 1.5` and `stretch: 2` pull them
  out along the width: a 2 : 1 bed is a bed's shape, and a long kotatsu is a
  real one. The kotatsu's 2 is past the 1.5 used everywhere else, so it is
  on the re-export list too.

## The rest of the audit

- **Fixed by data, beyond the named:** the vases (`vase`, `bouquet_vase`)
  stood taller than their table; `arcade_cabinet` and `loom` stood 2.7 tops
  (1.3 of the leader) and are held to 2 and 2.1 cells. The bed, the storage
  box, the pool table, the crafting table, the wardrobe and the outlaw board
  were a little short of a long footprint and are stretched to it (1.15 to
  1.5). The stump tables were pressed to a table top and shrunk to 0.75 of
  their 3 × 3. A 1.6 stretch on both axes fills it, which is a scale in plan
  and leaves the top round. Six wall pieces (`bookshelf`, the tall bookcase,
  the small fireplace and its tools, the first grandfather clock, the Poké
  Ball shelf) are shallow by design and now say so with `anchor: 'back'`.
- **Thin by nature** (17 rows: signs, boards, flags, the fence panel, the
  bell, the kite, the spinning wheel) fill their width and leave their depth
  open, which is their shape. **Thin uprights** (8: the torches, the lantern
  posts, the lava lamp, the guitar, the surfboard, the sunflower, the second
  clock) are held by their picture's height and are narrower than their cell
  because the thing is.
- **Figures are never stretched:** `statue_friend`, `statue_lugia`,
  `statue_dungeon` and `snorlax_beanbag` keep their proportions on a
  two-cell footprint. Four more (`doll_bulbasaur`, `statue_cyndaquil`,
  `statue_totodile`, `pelipper_post_box`) are deeper than they are wide,
  0.58 across. That is right for a body that runs towards the room, but it
  is also what a model facing +x looks like. **Check them in the model
  viewer:** if one stands side-on, a `yaw` of -π/2 on its row cures it, as
  it did the room's Tripo pieces.
- **Big outdoor pieces keep their own shape:** the tents (the plain one,
  `tent` and eight starter tents), `house_normal` and `chest_open` fill 0.68
  to 0.87 of a 4 × 3 or 3 × 2 footprint. A stretch would widen a Squirtle's
  face, so they are excepted and not stretched.
- `plant_tall` stands in the middle of its 1 × 2 footprint. The footprint is
  two deep for the 2D picture's height, not the plant's, so this is a
  footprint question and not a model one.

## For re-export

Data cannot fix these. Each is listed with what the new file should be:

| model | what is wrong | the export it needs |
|---|---|---|
| `stove`, `dresser`, `market_stall` | a near-square box on a 2 × 1 footprint (0.56 to 0.63 of its width) | two cells wide, one deep |
| `chess_table`, `card_table`, `gummi_table`, `plank_table` | a square table on 2 × 1; the chessboard would show a stretch | a 2 : 1 top |
| `campfire_set`, `explorer_campfire_set`, `fountain_stone`, `hot_spring` | a round set on 2 × 1: rounded ends that cannot run the width | an oval, two cells wide |
| `spinda_juice_bar` | a counter 1.27 : 1 on 2 × 1 (0.69 of its width) | two cells wide |
| `fireplace` | a tall chimney breast for a 16 px hearth picture, held to 0.6 of its width | as low and wide as its picture |
| `kotatsu` | square, stretched 2 by data | a 2 : 1 kotatsu, then its `stretch` comes out |

No measured file shows a baked tilt: every box but the crates' is centered on
its pivot, and a tilt would show as a box taller and deeper than the shape.
The audit reads boxes and not meshes, so a tilt inside a square box is beyond
what it can see. The four deep figures above are the ones to look at first.

## How it is measured (and what it does not see)

- A row's box is the union of its three tiers (`FURNITURE_MODEL_BOUNDS`),
  turned by its row's `yaw`. Its spot is `furniture3dSpotPlan` and its
  picture's height `home3dPiece`'s, as `home3dModelSpot` reads them. The
  spec stands each box through `home3dStandModel` and gets the same size to
  a millionth.
- Rot 0 only. A quarter turn swaps the axes and fits the same, and a free
  heading never stretches.
- A box is not a silhouette: a round table fills its box and not its
  footprint's corners, and a chair's legs fill the box their seat spans.
  "Fill" is the box's.
- `fence` stands at its own size in the room and the yard alike
  (`ownSize`, its posts a cell apart; `furniture3dOwnSize`, since the scale
  standard of #4859). Until then the room fitted it to its cell, at 0.62 of
  the yard's height.

<!-- audit:furniture-fit:begin -->

Generated by `pnpm run audit:furniture-fit -- --write` from `FURNITURE_MODEL_BOUNDS` (measured 2026-11-25) and the fit rule; do not edit this section by hand. 297 furniture rows stand a shipped, measured model; 221 meet every threshold and 76 carry an exception. Thresholds: long-axis fill at least 0.9, short-axis fill at least 0.6 (or a back-wall piece whose short axis is its depth), the height inside its band (in table tops, `FURNITURE_3D_HEIGHTS.bands`). A surface piece is held to its band only.

### Exceptions, by reason

| reason | rows |
|---|---|
| a flat or one-sided thing (a sign, a flag, a panel, a frame): it fills its width, and the open cell in front of and behind it is its shape | `sign`, `fence`, `mission_board`, `sign_crossroads`, `bell`, `explorer_compass`, `festival_koi_flag`, `garden_scarecrow`, `garden_wheelbarrow`, `music_stand`, `spooky_candelabra`, `toys_kite`, `toys_rocking_horse`, `winter_candy_cane`, `spinning_wheel`, `trophy_master`, `chimecho_bell_stand`, `brook_tub_screen` |
| a big outdoor piece (a tent, a house, a landmark) that keeps its own shape: its door and its face would read stretched | `tent`, `chest_open`, `tent_plain`, `house_normal`, `tent_bulbasaur`, `tent_chikorita`, `tent_cyndaquil`, `tent_piplup`, `tent_shinx`, `tent_squirtle`, `tent_totodile`, `tent_turtwig` |
| a tuft of grass in the middle of its cell (the weeds stand the landscape's grass clump): its open ground round it is the weed patch's look | `weeds`, `weeds_clover` |
| a Pokémon's shape, never stretched: it keeps its own proportions, a near-square figure on a two-cell footprint | `statue_dungeon`, `statue_friend`, `snorlax_beanbag`, `statue_lugia` |
| held smaller than its cell (owner 2026-11-24: "oversized"): the height cap shrinks it whole and it keeps its proportions | `table`, `chair_wood`, `lamp`, `kitchen_fridge`, `hearth_chair`, `burrow_chair` |
| a potted plant on a footprint two cells deep (the 2D picture's height, not the plant's): it stands in the middle of the two | `plant_tall` |
| a near-square model on a two-cell footprint, which a stretch over 1.5 would distort: listed for a re-export two cells wide | `stove`, `chess_table`, `card_table`, `gummi_table`, `campfire_set`, `dresser`, `fountain_stone`, `hot_spring`, `market_stall`, `plank_table`, `spinda_juice_bar`, `explorer_campfire_set` |
| its picture is a low hearth and its model a tall chimney breast, so the picture's height holds it to 0.6 of its width: listed for a re-export as low and wide as the picture | `fireplace` |
| a thin upright (a post, a torch, a tall lamp, a clock): its picture's height holds it, and the thing itself is narrower than its cell | `beach_surfboard`, `beach_tiki_torch`, `extra_grandfather_clock_2`, `garden_lantern_post`, `garden_sunflower`, `music_guitar`, `tech_lava_lamp`, `guild_lantern`, `hearth_hanging_lamp`, `brook_water_heater`, `brook_sconce`, `chart_ship_lantern`, `burrow_wall_sconce`, `ember_floor_lamp`, `ember_sconce` |
| deeper than it is wide (its body runs along the depth, towards the room): if the model viewer shows it side-on, a `yaw` cures it instead | `doll_bulbasaur`, `statue_cyndaquil`, `statue_totodile`, `pelipper_post_box` |
| a wall piece that rises to the ceiling (a chimney breast over its fireplace): it hangs on the face at its picture's height, taller than a standing piece may be | `ember_chimney_breast` |

### Fixed by data

33 rows carry a fit row that moves them (`scale`, `heightCells`, `stretch` or `anchor`):

| furniture | fit row | stands |
|---|---|---|
| `stump_table` | stretch 1.6 | 1.485 × 1.484 × 0.425 (0.49 of the leader) |
| `stump_table_indoors` | stretch 1.6 | 1.485 × 1.484 × 0.425 (0.49 of the leader) |
| `storage_box` | stretch 1.15 | 0.941 × 0.752 × 0.700 (0.80 of the leader) |
| `bed` | stretch 1.35 | 0.990 × 1.485 × 0.629 (0.72 of the leader) |
| `table` | scale 0.85, stretch 1 | 0.780 × 0.756 × 0.361 (0.41 of the leader) |
| `chair_wood` | heightCells 1.1, stretch 1 | 0.385 × 0.398 × 0.550 (0.63 of the leader) |
| `bookshelf` | anchor back | 0.495 × 0.272 × 0.778 (0.89 of the leader) |
| `lamp` | heightCells 1.1, stretch 1 | 0.402 × 0.400 × 0.550 (0.63 of the leader) |
| `vase` | heightCells 0.85 | 0.264 × 0.237 × 0.425 (0.49 of the leader) |
| `arcade_cabinet` | heightCells 2 | 0.482 × 0.449 × 1.000 (1.14 of the leader) |
| `kotatsu` | stretch 2 | 0.982 × 0.495 × 0.174 (0.20 of the leader) |
| `wardrobe_closet` | stretch 1.5 | 0.990 × 0.495 × 0.930 (1.06 of the leader) |
| `cottage_mushroom_stool` | heightCells 0.85 | 0.450 × 0.457 × 0.425 (0.49 of the leader) |
| `extra_bookcase_tall` | anchor back | 0.495 × 0.168 × 0.580 (0.66 of the leader) |
| `extra_fireplace_small` | anchor back | 0.495 × 0.267 × 0.421 (0.48 of the leader) |
| `extra_fireplace_tools` | anchor back | 0.495 × 0.231 × 0.862 (0.99 of the leader) |
| `extra_grandfather_clock` | anchor back | 0.495 × 0.290 × 0.934 (1.07 of the leader) |
| `extra_grandfather_clock_2` | anchor back | 0.411 × 0.256 × 0.719 (0.82 of the leader) |
| `pokeball_shelf` | anchor back | 0.495 × 0.236 × 0.605 (0.69 of the leader) |
| `pokeball_stool` | heightCells 0.85 | 0.469 × 0.437 × 0.425 (0.49 of the leader) |
| `kitchen_fridge` | heightCells 1.75, stretch 1 | 0.376 × 0.373 × 0.875 (1.00 of the leader) |
| `pool_table` | stretch 1.35 | 0.990 × 0.495 × 0.260 (0.30 of the leader) |
| `crafting_table` | stretch 1.3 | 0.990 × 0.495 × 0.425 (0.49 of the leader) |
| `loom` | heightCells 2.1 | 0.933 × 0.490 × 1.050 (1.20 of the leader) |
| `rustic_stool` | heightCells 0.85 | 0.475 × 0.337 × 0.425 (0.49 of the leader) |
| `patchwork_quilt_bed` | stretch 1.5 | 0.957 × 0.495 × 0.351 (0.40 of the leader) |
| `outlaw_board` | stretch 1.5 | 1.370 × 0.495 × 0.864 (0.99 of the leader) |
| `bouquet_vase` | heightCells 0.85 | 0.310 × 0.279 × 0.425 (0.49 of the leader) |
| `hearth_chair` | heightCells 1.1, stretch 1 | 0.322 × 0.344 × 0.550 (0.63 of the leader) |
| `brook_water_heater` | heightCells 1.9 | 0.362 × 0.439 × 0.950 (1.09 of the leader) |
| `brook_linen_cupboard` | heightCells 1.9 | 0.456 × 0.426 × 0.950 (1.09 of the leader) |
| `burrow_chair` | heightCells 1.1, stretch 1 | 0.351 × 0.279 × 0.550 (0.63 of the leader) |
| `ember_floor_lamp` | heightCells 1.9 | 0.359 × 0.357 × 0.950 (1.09 of the leader) |

### Re-export list

Exceptions that name a re-export: `stove`, `chess_table`, `card_table`, `gummi_table`, `campfire_set`, `dresser`, `fireplace`, `fountain_stone`, `hot_spring`, `market_stall`, `plank_table`, `spinda_juice_bar`, `explorer_campfire_set`.
Stretched by data more than 1.5 on one axis over the other, which a re-export would retire: `kotatsu` (2.00).
Files whose box is off their pivot (the fit centers them all the same): `extra_crates` (0.039, 0.433, 0.001), `hearth_chimney_hood` (0.000, 0.497, 0.000), `hearth_sink` (0.000, 0.440, 0.000), `hearth_counter_drawers` (0.000, 0.449, 0.000), `hearth_counter_corner` (0.000, 0.455, 0.000), `hearth_work_table` (0.000, 0.313, 0.000), `hearth_cupboard` (0.000, 0.500, 0.000), `hearth_wall_cabinet` (0.000, 0.262, 0.000), `hearth_spice_shelf` (0.000, 0.471, 0.000), `hearth_pot_rack` (0.000, 0.227, 0.000), `hearth_chair` (0.000, 0.500, 0.000), `hearth_hanging_lamp` (0.000, 0.500, 0.000), `hearth_cutting_board` (0.000, 0.154, 0.000), `hearth_crock_set` (0.000, 0.354, 0.000), `brook_tub_screen` (0.000, 0.378, 0.000), `brook_water_heater` (0.000, 0.500, 0.000), `brook_stone_stool` (0.000, 0.410, 0.000), `brook_linen_cupboard` (0.000, 0.500, 0.000), `brook_bench` (0.000, 0.203, 0.000), `brook_wall_shelf` (0.000, 0.206, 0.000), `brook_sconce` (0.000, 0.500, 0.000), `brook_soap_dish` (0.000, 0.174, 0.000), `chart_captain_chair` (0.000, 0.500, 0.000), `chart_map_table` (0.000, 0.225, 0.000), `chart_map_chest` (0.000, 0.283, 0.000), `chart_bookcase_corner` (0.000, 0.560, 0.000), `chart_ship_lantern` (0.000, 0.500, 0.000), `chart_spyglass` (0.000, 0.268, 0.000), `chart_inkstand` (0.000, 0.299, 0.000), `burrow_nightstand` (0.000, 0.467, 0.000), `burrow_bed_bench` (0.000, 0.229, 0.000), `burrow_headboard_shelf` (0.000, 0.201, 0.000), `burrow_peg_rail` (0.000, 0.199, 0.000), `burrow_chair` (0.000, 0.500, 0.000), `burrow_floor_cushion` (0.000, 0.134, 0.000), `burrow_wall_sconce` (0.000, 0.500, 0.000), `burrow_bedside_clock` (0.000, 0.500, 0.000), `burrow_book_stack` (0.000, 0.190, 0.000), `ember_chimney_breast` (0.000, 0.500, 0.000), `ember_log_hoop` (0.000, 0.500, 0.000), `ember_side_table` (0.000, 0.443, 0.000), `ember_floor_cushion` (0.000, 0.125, 0.000), `ember_piano_bench` (0.000, 0.225, 0.000), `ember_floor_lamp` (0.000, 0.500, 0.000), `ember_sconce` (0.000, 0.500, 0.000), `ember_photo_frames` (0.000, 0.419, 0.000).

### Every row

At rot 0 in a room, away from its walls (the yard stands a fitted model on the same plan). `pivot`: the file's box center off its pivot, file units. `fill`: the stood model over its footprint, x across and z deep. `h/pic`: its height over its 2D picture's; `h/L`: over the leader's sprite (`FURNITURE_3D_HEIGHTS.leaderSpriteWorld`); `tops`: in table tops. `held by`: what kept it under the footprint's own fit, and its stretch. A miss with an exception is in italics.

| furniture | model | cells | pivot | fill x / z | stood w × d × h | h/pic | h/L | tops | band | held by | misses |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `chest` |  | 1×1 | 0 | 0.99 / 0.74 | 0.495 × 0.370 × 0.415 | 0.83 | 0.47 | 0.98 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `sign` |  | 1×1 | 0 | 0.99 / 0.31 | 0.495 × 0.157 × 0.561 | 1.12 | 0.64 | 1.32 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `pot` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.515 | 1.03 | 0.59 | 1.21 | piece 0.00–2.50 | stretch 1.06 / 1.00 |  |
| `tent` |  | 3×2 | 0 | 0.73 / 0.99 | 1.089 × 0.990 × 0.814 | 0.81 | 0.93 | 1.91 | picture | stretch 1.10 / 1.00 | *long-fill* |
| `fence` |  | 1×1 | 0 | 1.62 / 0.26 | 0.810 × 0.131 × 0.343 | 0.69 | 0.39 | 0.81 | piece 0.00–2.50 | — | *short-fill* |
| `campfire` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.165 | 0.33 | 0.19 | 0.39 | piece 0.00–2.50 | — |  |
| `weeds` | `scenery_grass_clump` | 1×1 | 0 | 0.31 / 0.48 | 0.153 × 0.241 × 0.287 | 1.15 | 0.33 | 0.68 | picture | picture ×0.44; stretch 1.10 / 1.10 | *long-fill, short-fill* |
| `weeds_clover` | `scenery_grass_clump` | 1×1 | 0 | 0.31 / 0.48 | 0.153 × 0.241 × 0.287 | 1.15 | 0.33 | 0.68 | picture | picture ×0.44; stretch 1.10 / 1.10 | *long-fill, short-fill* |
| `flowerpot_pink` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.532 | 1.06 | 0.61 | 1.25 | piece 0.00–2.50 | stretch 1.03 / 1.00 |  |
| `flowerpot_white` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.532 | 1.06 | 0.61 | 1.25 | piece 0.00–2.50 | stretch 1.03 / 1.00 |  |
| `hedge` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.481 | 0.96 | 0.55 | 1.13 | piece 0.00–2.50 | stretch 1.00 / 1.03 |  |
| `stump_chair` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.335 | 0.67 | 0.38 | 0.79 | seat 0.50–1.50 | stretch 1.01 / 1.00 |  |
| `stump_chair_indoors` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.335 | 0.67 | 0.38 | 0.79 | seat 0.50–1.50 | stretch 1.01 / 1.00 |  |
| `stump_table` |  | 3×3 | 0 | 0.99 / 0.99 | 1.485 × 1.484 × 0.425 | 0.16 | 0.49 | 1.00 | top 0.40–1.00 | top: press 0.70, ×0.69; stretch 1.46 / 1.60 |  |
| `stump_table_indoors` |  | 3×3 | 0 | 0.99 / 0.99 | 1.485 × 1.484 × 0.425 | 0.18 | 0.49 | 1.00 | top 0.40–1.00 | top: press 0.70, ×0.69; stretch 1.46 / 1.60 |  |
| `logs_small` |  | 1×1 | 0 | 0.71 / 0.99 | 0.354 × 0.495 × 0.284 | 0.57 | 0.32 | 0.67 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `logs_large` |  | 2×2 | 0 | 0.99 / 0.85 | 0.990 × 0.845 × 1.150 | 1.15 | 1.31 | 2.71 | picture | picture ×0.95; stretch 1.06 / 1.10 |  |
| `logs_stacked` |  | 3×3 | 0 | 0.98 / 0.99 | 1.477 × 1.485 × 1.138 | 0.76 | 1.30 | 2.68 | picture | stretch 1.10 / 1.00 |  |
| `trunk_small` |  | 2×2 | 0 | 0.99 / 0.99 | 0.990 × 0.990 × 0.669 | 0.67 | 0.76 | 1.57 | picture | stretch 1.01 / 1.00 |  |
| `trunk_large` |  | 2×2 | 0 | 0.99 / 0.99 | 0.990 × 0.990 × 0.669 | 0.67 | 0.76 | 1.57 | picture | stretch 1.01 / 1.00 |  |
| `tree_town` |  | 4×3 | 0 | 0.99 / 0.99 | 1.980 × 1.485 × 1.651 | 1.10 | 1.89 | 3.89 | picture | stretch 1.00 / 1.07 |  |
| `berry_basket_blue` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.248 | 0.50 | 0.28 | 0.58 | piece 0.00–2.50 | — |  |
| `berry_basket_red` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.248 | 0.50 | 0.28 | 0.58 | piece 0.00–2.50 | — |  |
| `block_blank` |  | 1×1 | 0 | 0.99 / 0.83 | 0.495 × 0.413 × 0.411 | 0.82 | 0.47 | 0.97 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `block_guild` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.497 | 0.99 | 0.57 | 1.17 | piece 0.00–2.50 | stretch 1.00 / 1.01 |  |
| `block_vault` |  | 1×1 | 0 | 0.99 / 0.94 | 0.495 × 0.469 × 0.490 | 0.98 | 0.56 | 1.15 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `chest_open` |  | 4×3 | 0 | 0.68 / 0.99 | 1.364 × 1.485 × 1.654 | 0.83 | 1.89 | 3.89 | picture | stretch 1.10 / 1.00 | *long-fill* |
| `storage_box` |  | 2×2 | 0 | 0.94 / 0.75 | 0.941 × 0.752 × 0.700 | 0.70 | 0.80 | 1.65 | top 0.40–1.65 | picture ×0.95; top: press 0.70, ×0.87; stretch 1.15 / 1.15 |  |
| `mission_board` |  | 4×3 | 0 | 0.99 / 0.55 | 1.980 × 0.828 × 1.592 | 0.80 | 1.82 | 3.75 | picture | stretch 1.00 / 1.10 | *short-fill* |
| `sign_crossroads` |  | 4×3 | 0 | 0.75 / 0.58 | 1.495 × 0.877 × 1.725 | 1.15 | 1.97 | 4.06 | picture | picture ×0.69; stretch 1.10 / 1.10 | *long-fill, short-fill* |
| `tent_plain` |  | 4×3 | 0 | 0.80 / 0.99 | 1.597 × 1.485 × 1.500 | 1.00 | 1.71 | 3.53 | picture | stretch 1.10 / 1.00 | *long-fill* |
| `house_normal` |  | 4×3 | 0 | 0.87 / 0.99 | 1.749 × 1.485 × 1.593 | 0.80 | 1.82 | 3.75 | picture | stretch 1.10 / 1.00 | *long-fill* |
| `statue_guild` |  | 2×1 | 0 | 0.98 / 0.99 | 0.983 × 0.495 × 0.708 | 0.71 | 0.81 | 1.67 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `statue_dungeon` |  | 2×1 | 0 | 0.80 / 0.99 | 0.799 × 0.495 × 0.728 | 0.73 | 0.83 | 1.71 | piece 0.00–2.50 | stretch 1.10 / 1.00 | *long-fill* |
| `statue_friend` |  | 2×1 | 0 | 0.56 / 0.99 | 0.562 × 0.495 × 0.533 | 0.53 | 0.61 | 1.26 | piece 0.00–2.50 | stretch 1.10 / 1.00 | *long-fill* |
| `bed` |  | 2×3 | 0 | 0.99 / 0.99 | 0.990 × 1.485 × 0.629 | 0.41 | 0.72 | 1.48 | picture | stretch 1.00 / 1.34 |  |
| `table` |  | 2×2 | 0 | 0.78 / 0.76 | 0.780 × 0.756 × 0.361 | 0.36 | 0.41 | 0.85 | top 0.40–1.00 | top: press 0.70, ×0.93; row scale ×0.85 | *long-fill* |
| `chair_wood` |  | 1×1 | 0 | 0.77 / 0.80 | 0.385 × 0.398 × 0.550 | 0.49 | 0.63 | 1.29 | seat 0.50–1.50 | row height ×0.80 | *long-fill* |
| `chair_soft` |  | 1×1 | 0 | 0.99 / 0.76 | 0.495 × 0.378 × 0.516 | 0.70 | 0.59 | 1.21 | seat 0.50–1.50 | stretch 1.00 / 1.10 |  |
| `bookshelf` |  | 1×1 | 0 | 0.99 / 0.54 | 0.495 × 0.272 × 0.778 | 0.75 | 0.89 | 1.83 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `lamp` |  | 1×1 | 0 | 0.80 / 0.80 | 0.402 × 0.400 × 0.550 | 0.88 | 0.63 | 1.29 | piece 0.00–2.50 | row height ×0.81 | *long-fill* |
| `plant_leafy` |  | 1×1 | 0 | 0.95 / 0.99 | 0.476 × 0.495 × 0.554 | 0.89 | 0.63 | 1.30 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `plant_tall` |  | 1×2 | 0 | 0.99 / 0.50 | 0.495 × 0.503 × 0.591 | 0.86 | 0.68 | 1.39 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *long-fill* |
| `crate` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.430 | 0.86 | 0.49 | 1.01 | piece 0.00–2.50 | — |  |
| `barrel` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.453 | 0.91 | 0.52 | 1.06 | piece 0.00–2.50 | — |  |
| `cushion` | `ember_floor_cushion` | 1×1 | 0.000, 0.125, 0.000 | 0.99 / 0.99 | 0.495 × 0.495 × 0.124 | 0.99 | 0.14 | 0.29 | picture | stretch 1.00 / 1.02 |  |
| `stove` |  | 2×1 | 0 | 0.56 / 0.99 | 0.561 × 0.495 × 0.638 | 0.64 | 0.73 | 1.50 | piece 0.00–2.50 | stretch 1.10 / 1.00 | *long-fill* |
| `bench` |  | 2×1 | 0 | 0.93 / 0.99 | 0.932 × 0.495 × 0.492 | 0.36 | 0.56 | 1.16 | seat 0.50–1.50 | stretch 1.10 / 1.00 |  |
| `mailbox` |  | 1×1 | 0 | 0.99 / 0.88 | 0.495 × 0.438 × 0.719 | 1.15 | 0.82 | 1.69 | piece 0.00–2.50 | picture ×0.96; stretch 1.04 / 1.10 |  |
| `well` |  | 2×2 | 0 | 0.99 / 0.99 | 0.990 × 0.990 × 1.022 | 1.02 | 1.17 | 2.41 | picture | stretch 1.04 / 1.00 |  |
| `vase` |  | 1×1 | 0 | (surface) 0.84 / 0.76 | 0.264 × 0.237 × 0.425 | 0.68 | 0.49 | 1.00 | surface 0.00–1.00 | row height ×0.77; stretch 1.10 / 1.10 |  |
| `teaset` |  | 1×1 | 0 | (surface) 0.99 / 0.99 | 0.310 × 0.310 × 0.195 | 0.39 | 0.22 | 0.46 | surface 0.00–1.00 | — |  |
| `candle` |  | 1×1 | 0 | (surface) 0.99 / 0.81 | 0.310 × 0.252 × 0.404 | 0.72 | 0.46 | 0.95 | surface 0.00–1.00 | stretch 1.00 / 1.10 |  |
| `punching_bag` |  | 1×1 | 0 | 0.99 / 0.94 | 0.495 × 0.471 × 0.862 | 1.15 | 0.99 | 2.03 | piece 0.00–2.50 | picture ×0.94; stretch 1.06 / 1.10 |  |
| `trophy_shelf` |  | 2×1 | 0 | 0.99 / 0.99 | 0.990 × 0.495 × 0.661 | 1.06 | 0.76 | 1.56 | piece 0.00–2.50 | stretch 1.00 / 1.06 |  |
| `chess_table` |  | 2×1 | 0 | 0.55 / 0.99 | 0.550 × 0.495 × 0.425 | 0.49 | 0.49 | 1.00 | top 0.40–1.00 | top: press 0.89, ×1.00; stretch 1.10 / 1.00 | *long-fill* |
| `card_table` |  | 2×1 | 0 | 0.55 / 0.99 | 0.546 × 0.495 × 0.283 | 0.36 | 0.32 | 0.67 | top 0.40–1.00 | stretch 1.10 / 1.00 | *long-fill* |
| `gummi_table` |  | 2×1 | 0 | 0.63 / 0.99 | 0.633 × 0.495 × 0.425 | 0.47 | 0.49 | 1.00 | top 0.40–1.00 | top: press 0.74, ×1.00; stretch 1.10 / 1.00 | *long-fill* |
| `aquarium` |  | 2×1 | 0 | 0.98 / 0.99 | 0.976 × 0.495 × 0.804 | 0.92 | 0.92 | 1.89 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `driftwood_table` |  | 2×2 | 0 | 0.99 / 0.63 | 0.990 × 0.629 × 0.273 | 0.19 | 0.31 | 0.64 | top 0.40–1.00 | stretch 1.00 / 1.10 |  |
| `bell` |  | 1×1 | 0 | 0.99 / 0.44 | 0.495 × 0.222 × 0.628 | 0.63 | 0.72 | 1.48 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `lantern_paper` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.757 | 1.10 | 0.87 | 1.78 | piece 0.00–2.50 | stretch 1.00 / 1.04 |  |
| `lantern_stone` |  | 1×1 | 0 | 0.91 / 0.88 | 0.454 × 0.438 × 0.719 | 1.15 | 0.82 | 1.69 | piece 0.00–2.50 | picture ×0.83; stretch 1.10 / 1.10 |  |
| `arcade_cabinet` |  | 1×1 | 0 | 0.96 / 0.90 | 0.482 × 0.449 × 1.000 | 0.94 | 1.14 | 2.35 | piece 0.00–2.50 | row height ×0.88; stretch 1.10 / 1.10 |  |
| `bathtub` |  | 2×1 | 0 | 0.92 / 0.99 | 0.920 × 0.495 × 0.492 | 0.40 | 0.56 | 1.16 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `bed_double` |  | 2×2 | 0 | 0.77 / 0.99 | 0.773 × 0.990 × 0.575 | 0.36 | 0.66 | 1.35 | top 0.40–1.35 | top: press 0.71, ×1.00; stretch 1.10 / 1.00 |  |
| `bookcase_wide` |  | 2×1 | 0 | 0.99 / 0.78 | 0.990 × 0.390 × 0.899 | 1.11 | 1.03 | 2.12 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `bunk_bed` |  | 2×2 | 0 | 0.99 / 0.87 | 0.990 × 0.871 × 1.225 | 0.74 | 1.40 | 2.88 | picture | stretch 1.00 / 1.10 |  |
| `campfire_set` |  | 2×1 | 0 | 0.57 / 0.99 | 0.567 × 0.495 × 0.220 | 0.32 | 0.25 | 0.52 | piece 0.00–2.50 | stretch 1.10 / 1.00 | *long-fill* |
| `desk_study` |  | 2×1 | 0 | 0.94 / 0.99 | 0.936 × 0.495 × 0.500 | 0.67 | 0.57 | 1.18 | top 0.40–1.18 | top: press 0.77, ×1.00; stretch 1.10 / 1.00 |  |
| `dining_table` |  | 2×1 | 0 | 0.91 / 0.99 | 0.911 × 0.495 × 0.399 | 0.67 | 0.46 | 0.94 | top 0.40–1.00 | stretch 1.10 / 1.00 |  |
| `dresser` |  | 2×1 | 0 | 0.57 / 0.99 | 0.574 × 0.495 × 0.455 | 0.58 | 0.52 | 1.07 | piece 0.00–2.50 | stretch 1.10 / 1.00 | *long-fill* |
| `fireplace` |  | 2×1 | 0 | 0.61 / 0.80 | 0.608 × 0.398 × 0.575 | 1.15 | 0.66 | 1.35 | piece 0.00–2.50 | picture ×0.73; stretch 1.10 / 1.10 | *long-fill* |
| `fountain_stone` |  | 2×1 | 0 | 0.55 / 0.99 | 0.546 × 0.495 × 0.335 | 0.45 | 0.38 | 0.79 | piece 0.00–2.50 | stretch 1.10 / 1.00 | *long-fill* |
| `hammock` |  | 2×1 | 0 | 0.99 / 0.71 | 0.990 × 0.355 × 0.600 | 0.45 | 0.69 | 1.41 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `hot_spring` |  | 2×1 | 0 | 0.55 / 0.99 | 0.553 × 0.495 × 0.098 | 0.12 | 0.11 | 0.23 | piece 0.00–2.50 | stretch 1.10 / 1.00 | *long-fill* |
| `kitchen_counter` |  | 2×1 | 0 | 0.93 / 0.99 | 0.932 × 0.495 × 0.500 | 0.76 | 0.57 | 1.18 | top 0.40–1.18 | top: press 0.74, ×1.00; stretch 1.10 / 1.00 |  |
| `kotatsu` |  | 2×1 | 0 | 0.98 / 0.99 | 0.982 × 0.495 × 0.174 | 0.13 | 0.20 | 0.41 | top 0.40–1.00 | stretch 2.00 / 1.00 |  |
| `market_stall` |  | 2×1 | 0 | 0.63 / 0.99 | 0.634 × 0.495 × 0.596 | 0.73 | 0.68 | 1.40 | piece 0.00–2.50 | stretch 1.10 / 1.00 | *long-fill* |
| `piano_upright` |  | 2×1 | 0 | 0.99 / 0.99 | 0.990 × 0.495 × 0.915 | 1.05 | 1.05 | 2.15 | piece 0.00–2.50 | stretch 1.08 / 1.00 |  |
| `sofa_cozy` |  | 2×1 | 0 | 0.99 / 0.99 | 0.990 × 0.495 × 0.623 | 0.50 | 0.71 | 1.47 | seat 0.50–1.50 | stretch 1.07 / 1.00 |  |
| `tent_camping` |  | 2×2 | 0 | 0.99 / 0.84 | 0.990 × 0.841 × 1.053 | 0.96 | 1.20 | 2.48 | picture | stretch 1.00 / 1.10 |  |
| `wardrobe_closet` |  | 2×1 | 0 | 0.99 / 0.99 | 0.990 × 0.495 × 0.930 | 0.74 | 1.06 | 2.19 | piece 0.00–2.50 | stretch 1.48 / 1.00 |  |
| `beach_ball` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.496 | 0.99 | 0.57 | 1.17 | piece 0.00–2.50 | — |  |
| `beach_sandcastle` |  | 1×1 | 0 | 0.99 / 0.78 | 0.495 × 0.392 × 0.581 | 0.93 | 0.66 | 1.37 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `beach_shell_lamp` |  | 1×1 | 0 | 0.99 / 0.77 | 0.495 × 0.385 × 0.745 | 0.99 | 0.85 | 1.75 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `beach_surfboard` |  | 1×1 | 0 | 0.88 / 0.38 | 0.441 × 0.190 × 1.006 | 1.15 | 1.15 | 2.37 | piece 0.00–2.50 | picture ×0.81; stretch 1.10 / 1.10 | *long-fill, short-fill* |
| `beach_tiki_torch` |  | 1×1 | 0 | 0.64 / 0.64 | 0.319 × 0.319 × 1.006 | 1.15 | 1.15 | 2.37 | piece 0.00–2.50 | picture ×0.59; stretch 1.10 / 1.10 | *long-fill* |
| `cafe_bread_basket` |  | 1×1 | 0 | (surface) 0.99 / 0.99 | 0.310 × 0.310 × 0.273 | 0.55 | 0.31 | 0.64 | surface 0.00–1.00 | stretch 1.00 / 1.05 |  |
| `cafe_cake_stand` |  | 1×1 | 0 | (surface) 0.99 / 0.99 | 0.310 × 0.310 × 0.369 | 0.59 | 0.42 | 0.87 | surface 0.00–1.00 | stretch 1.00 / 1.06 |  |
| `cafe_coffee_machine` |  | 1×1 | 0 | (surface) 0.99 / 0.88 | 0.310 × 0.274 × 0.394 | 0.53 | 0.45 | 0.93 | surface 0.00–1.00 | stretch 1.00 / 1.10 |  |
| `cafe_cup_stack` |  | 1×1 | 0 | (surface) 0.85 / 0.99 | 0.265 × 0.310 × 0.221 | 0.44 | 0.25 | 0.52 | surface 0.00–1.00 | stretch 1.10 / 1.00 |  |
| `cafe_herb_pot` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.646 | 0.86 | 0.74 | 1.52 | piece 0.00–2.50 | stretch 1.00 / 1.06 |  |
| `cafe_menu_board` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.493 × 0.839 | 0.99 | 0.96 | 1.97 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `cottage_acorn_lamp` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.650 | 1.04 | 0.74 | 1.53 | piece 0.00–2.50 | — |  |
| `cottage_birdhouse` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.660 | 0.88 | 0.75 | 1.55 | piece 0.00–2.50 | — |  |
| `cottage_fern` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.713 | 0.82 | 0.82 | 1.68 | piece 0.00–2.50 | stretch 1.00 / 1.05 |  |
| `cottage_honey_pot` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.495 | 0.79 | 0.57 | 1.16 | piece 0.00–2.50 | stretch 1.00 / 1.06 |  |
| `cottage_log_stool` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.267 | 0.39 | 0.31 | 0.63 | stool 0.50–1.00 | stretch 1.02 / 1.00 |  |
| `cottage_mushroom_stool` |  | 1×1 | 0 | 0.90 / 0.91 | 0.450 × 0.457 × 0.425 | 0.68 | 0.49 | 1.00 | stool 0.50–1.00 | row height ×0.84; stretch 1.10 / 1.10 |  |
| `craft_barrel_of_wood` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.719 | 0.96 | 0.82 | 1.69 | piece 0.00–2.50 | — |  |
| `crystal_cluster` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.540 | 0.79 | 0.62 | 1.27 | piece 0.00–2.50 | stretch 1.00 / 1.06 |  |
| `crystal_geode` |  | 1×1 | 0 | (surface) 0.99 / 0.60 | 0.310 × 0.189 × 0.262 | 0.60 | 0.30 | 0.62 | surface 0.00–1.00 | stretch 1.00 / 1.10 |  |
| `crystal_glow_shroom` |  | 1×1 | 0 | 0.99 / 0.96 | 0.495 × 0.479 × 0.512 | 0.91 | 0.59 | 1.21 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `crystal_lamp` |  | 1×1 | 0 | (surface) 0.99 / 0.97 | 0.310 × 0.305 × 0.317 | 0.63 | 0.36 | 0.75 | surface 0.00–1.00 | stretch 1.00 / 1.10 |  |
| `crystal_stool` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.411 | 0.66 | 0.47 | 0.97 | stool 0.50–1.00 | — |  |
| `crystal_vase` |  | 1×1 | 0 | (surface) 0.99 / 0.99 | 0.310 × 0.310 × 0.386 | 0.62 | 0.44 | 0.91 | surface 0.00–1.00 | — |  |
| `explorer_compass` |  | 1×1 | 0 | 0.99 / 0.30 | 0.495 × 0.151 × 0.630 | 0.84 | 0.72 | 1.48 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `explorer_globe` |  | 1×1 | 0 | 0.99 / 0.97 | 0.495 × 0.484 × 0.623 | 0.91 | 0.71 | 1.47 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `explorer_scrolls` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.551 | 0.88 | 0.63 | 1.30 | piece 0.00–2.50 | stretch 1.00 / 1.03 |  |
| `extra_armchair_leather` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.524 | 0.62 | 0.60 | 1.23 | seat 0.50–1.50 | stretch 1.00 / 1.09 |  |
| `extra_bookcase_tall` |  | 1×1 | 0 | 0.99 / 0.34 | 0.495 × 0.168 × 0.580 | 0.93 | 0.66 | 1.36 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `extra_crates` |  | 1×1 | 0.039, 0.433, 0.001 | 0.99 / 0.63 | 0.495 × 0.316 × 0.405 | 0.81 | 0.46 | 0.95 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `extra_desk_writing` |  | 1×1 | 0 | 0.99 / 0.79 | 0.495 × 0.395 × 0.492 | 0.87 | 0.56 | 1.16 | top 0.40–1.18 | stretch 1.00 / 1.10 |  |
| `extra_dresser_small` |  | 1×1 | 0 | 0.99 / 0.82 | 0.495 × 0.410 × 0.508 | 0.90 | 0.58 | 1.20 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `extra_fireplace_small` |  | 1×1 | 0 | 0.99 / 0.53 | 0.495 × 0.267 × 0.421 | 0.75 | 0.48 | 0.99 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `extra_fireplace_tools` |  | 1×1 | 0 | 0.99 / 0.46 | 0.495 × 0.231 × 0.862 | 1.15 | 0.99 | 2.03 | piece 0.00–2.50 | picture ×0.98; stretch 1.02 / 1.10 |  |
| `extra_globe_blue` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.636 | 0.93 | 0.73 | 1.50 | piece 0.00–2.50 | stretch 1.00 / 1.07 |  |
| `extra_grandfather_clock` |  | 1×1 | 0 | 0.99 / 0.58 | 0.495 × 0.290 × 0.934 | 1.15 | 1.07 | 2.20 | piece 0.00–2.50 | picture ×0.98; stretch 1.02 / 1.10 |  |
| `extra_grandfather_clock_2` |  | 1×1 | 0 | 0.82 / 0.51 | 0.411 × 0.256 × 0.719 | 1.15 | 0.82 | 1.69 | piece 0.00–2.50 | picture ×0.76; stretch 1.10 / 1.10 | *long-fill* |
| `extra_rug_rolled` |  | 1×1 | 0 | 0.99 / 0.89 | 0.495 × 0.445 × 0.402 | 0.80 | 0.46 | 0.95 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `extra_side_table_lamp` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.737 | 0.98 | 0.84 | 1.73 | piece 0.00–2.50 | stretch 1.04 / 1.00 |  |
| `extra_succulent` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.570 | 0.91 | 0.65 | 1.34 | piece 0.00–2.50 | stretch 1.00 / 1.04 |  |
| `extra_teapot` |  | 1×1 | 0 | (surface) 0.99 / 0.70 | 0.310 × 0.220 × 0.259 | 0.59 | 0.30 | 0.61 | surface 0.00–1.00 | stretch 1.00 / 1.10 |  |
| `extra_wardrobe_small` |  | 1×1 | 0 | 0.99 / 0.65 | 0.495 × 0.326 × 0.561 | 0.90 | 0.64 | 1.32 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `festival_daruma` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.523 | 0.93 | 0.60 | 1.23 | piece 0.00–2.50 | — |  |
| `festival_drum` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.384 | 0.61 | 0.44 | 0.90 | piece 0.00–2.50 | stretch 1.01 / 1.00 |  |
| `festival_koi_flag` |  | 1×1 | 0 | 0.99 / 0.42 | 0.495 × 0.208 × 0.532 | 0.95 | 0.61 | 1.25 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `festival_lantern_stand` |  | 1×1 | 0 | 0.99 / 0.70 | 0.495 × 0.351 × 0.764 | 1.02 | 0.87 | 1.80 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `garden_beehive` |  | 1×1 | 0 | 0.99 / 0.92 | 0.495 × 0.459 × 0.601 | 0.96 | 0.69 | 1.41 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `garden_bird_bath` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.458 | 0.73 | 0.52 | 1.08 | piece 0.00–2.50 | — |  |
| `garden_lantern_post` |  | 1×1 | 0 | 0.70 / 0.71 | 0.352 × 0.356 × 0.934 | 1.15 | 1.07 | 2.20 | piece 0.00–2.50 | picture ×0.65; stretch 1.10 / 1.10 | *long-fill* |
| `garden_scarecrow` |  | 1×1 | 0 | 0.99 / 0.52 | 0.495 × 0.259 × 0.519 | 0.83 | 0.59 | 1.22 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `garden_sunflower` |  | 1×1 | 0 | 0.83 / 0.80 | 0.414 × 0.400 × 0.862 | 1.15 | 0.99 | 2.03 | piece 0.00–2.50 | picture ×0.76; stretch 1.10 / 1.10 | *long-fill* |
| `garden_wheelbarrow` |  | 1×1 | 0 | 0.99 / 0.58 | 0.495 × 0.292 × 0.387 | 0.65 | 0.44 | 0.91 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `music_drum` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.743 | 0.99 | 0.85 | 1.75 | piece 0.00–2.50 | stretch 1.00 / 1.02 |  |
| `music_gramophone` |  | 1×1 | 0 | 0.99 / 0.96 | 0.495 × 0.478 × 0.585 | 0.94 | 0.67 | 1.38 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `music_guitar` |  | 1×1 | 0 | 0.81 / 0.60 | 0.403 × 0.298 × 0.934 | 1.15 | 1.07 | 2.20 | piece 0.00–2.50 | picture ×0.74; stretch 1.10 / 1.10 | *long-fill, short-fill* |
| `music_harp` |  | 1×1 | 0 | 0.99 / 0.83 | 0.495 × 0.415 × 0.586 | 0.78 | 0.67 | 1.38 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `music_stand` |  | 1×1 | 0 | 0.99 / 0.50 | 0.495 × 0.251 × 0.684 | 0.99 | 0.78 | 1.61 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `music_violin` |  | 1×1 | 0 | 0.99 / 0.71 | 0.495 × 0.353 × 0.862 | 1.15 | 0.99 | 2.03 | piece 0.00–2.50 | picture ×0.91; stretch 1.10 / 1.10 |  |
| `pokeball_bin` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.566 | 0.82 | 0.65 | 1.33 | piece 0.00–2.50 | stretch 1.01 / 1.00 |  |
| `pokeball_cushion` | `burrow_floor_cushion` | 1×1 | 0.000, 0.134, 0.000 | 0.99 / 0.99 | 0.495 × 0.495 × 0.132 | 1.06 | 0.15 | 0.31 | picture | — |  |
| `pokeball_lamp` |  | 1×1 | 0 | 0.98 / 0.99 | 0.490 × 0.495 × 0.542 | 0.79 | 0.62 | 1.27 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `pokeball_shelf` |  | 1×1 | 0 | 0.99 / 0.47 | 0.495 × 0.236 × 0.605 | 0.84 | 0.69 | 1.42 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `pokeball_stool` |  | 1×1 | 0 | 0.94 / 0.87 | 0.469 × 0.437 × 0.425 | 0.76 | 0.49 | 1.00 | stool 0.50–1.00 | row height ×0.86; stretch 1.10 / 1.10 |  |
| `spooky_candelabra` |  | 1×1 | 0 | 0.99 / 0.54 | 0.495 × 0.272 × 0.625 | 0.91 | 0.71 | 1.47 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `spooky_cauldron` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.437 | 0.78 | 0.50 | 1.03 | piece 0.00–2.50 | stretch 1.00 / 1.08 |  |
| `spooky_crystal_ball` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.636 | 1.02 | 0.73 | 1.50 | piece 0.00–2.50 | — |  |
| `spooky_ghost_lamp` |  | 1×1 | 0 | 0.99 / 0.69 | 0.495 × 0.345 × 0.862 | 1.15 | 0.99 | 2.03 | piece 0.00–2.50 | picture ×0.91; stretch 1.10 / 1.10 |  |
| `spooky_gravestone` |  | 1×1 | 0 | 0.99 / 0.80 | 0.495 × 0.399 × 0.496 | 0.88 | 0.57 | 1.17 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `spooky_pumpkin` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.431 | 0.86 | 0.49 | 1.01 | piece 0.00–2.50 | — |  |
| `tech_console` |  | 1×1 | 0 | (surface) 0.74 / 0.99 | 0.233 × 0.310 × 0.129 | 0.26 | 0.15 | 0.30 | surface 0.00–1.00 | stretch 1.10 / 1.00 |  |
| `tech_lava_lamp` |  | 1×1 | 0 | 0.70 / 0.76 | 0.351 × 0.380 × 0.862 | 1.15 | 0.99 | 2.03 | piece 0.00–2.50 | picture ×0.70; stretch 1.10 / 1.10 | *long-fill* |
| `tech_pc` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.529 | 0.94 | 0.60 | 1.24 | piece 0.00–2.50 | stretch 1.00 / 1.08 |  |
| `tech_radio` |  | 1×1 | 0 | (surface) 0.99 / 0.36 | 0.310 × 0.114 × 0.280 | 0.53 | 0.32 | 0.66 | surface 0.00–1.00 | stretch 1.00 / 1.10 |  |
| `tech_speaker` |  | 1×1 | 0 | 0.99 / 0.85 | 0.495 × 0.423 × 0.862 | 1.15 | 0.99 | 2.03 | piece 0.00–2.50 | picture ×0.98; stretch 1.02 / 1.10 |  |
| `tech_tv` |  | 1×1 | 0 | 0.99 / 0.73 | 0.495 × 0.365 × 0.604 | 0.88 | 0.69 | 1.42 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `toys_ball_pit` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.201 | 0.34 | 0.23 | 0.47 | piece 0.00–2.50 | — |  |
| `toys_blocks` |  | 1×1 | 0 | 0.99 / 0.88 | 0.495 × 0.442 × 0.438 | 0.70 | 0.50 | 1.03 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `toys_kite` |  | 1×1 | 0 | 0.99 / 0.38 | 0.495 × 0.188 × 0.646 | 0.94 | 0.74 | 1.52 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `toys_plush` |  | 1×1 | 0 | 0.99 / 0.79 | 0.495 × 0.395 × 0.493 | 0.99 | 0.56 | 1.16 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `toys_rocking_horse` |  | 1×1 | 0 | 0.99 / 0.42 | 0.495 × 0.210 × 0.446 | 0.46 | 0.51 | 1.05 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `toys_train` |  | 1×1 | 0 | 0.73 / 0.99 | 0.366 × 0.495 × 0.548 | 0.73 | 0.63 | 1.29 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `winter_candy_cane` |  | 1×1 | 0 | 0.99 / 0.35 | 0.495 × 0.174 × 0.791 | 1.15 | 0.90 | 1.86 | piece 0.00–2.50 | picture ×0.93; stretch 1.07 / 1.10 | *short-fill* |
| `winter_cocoa` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.485 | 0.86 | 0.55 | 1.14 | piece 0.00–2.50 | stretch 1.00 / 1.01 |  |
| `winter_pine` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.724 | 0.96 | 0.83 | 1.70 | piece 0.00–2.50 | stretch 1.00 / 1.05 |  |
| `winter_present` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.493 × 0.581 | 1.03 | 0.66 | 1.37 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `winter_snowman` |  | 1×1 | 0 | 0.99 / 0.88 | 0.495 × 0.438 × 0.455 | 0.91 | 0.52 | 1.07 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `doll_bulbasaur` |  | 1×1 | 0 | 0.99 / 0.59 | 0.495 × 0.295 × 0.385 | 0.68 | 0.44 | 0.91 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `doll_charmander` |  | 1×1 | 0 | 0.63 / 0.99 | 0.314 × 0.495 × 0.378 | 0.61 | 0.43 | 0.89 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `doll_squirtle` |  | 1×1 | 0 | 0.99 / 0.95 | 0.495 × 0.476 × 0.508 | 0.90 | 0.58 | 1.20 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `doll_eevee` |  | 1×1 | 0 | 0.95 / 0.99 | 0.474 × 0.495 × 0.531 | 0.85 | 0.61 | 1.25 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `doll_jigglypuff` |  | 1×1 | 0 | 0.99 / 0.92 | 0.495 × 0.458 × 0.502 | 0.89 | 0.57 | 1.18 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `doll_togepi` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.564 | 1.00 | 0.64 | 1.33 | piece 0.00–2.50 | stretch 1.01 / 1.00 |  |
| `doll_psyduck` |  | 1×1 | 0 | 0.72 / 0.99 | 0.362 × 0.495 × 0.445 | 0.65 | 0.51 | 1.05 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `doll_mudkip` |  | 1×1 | 0 | 0.98 / 0.99 | 0.491 × 0.495 × 0.565 | 1.00 | 0.65 | 1.33 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `bath_sink` |  | 1×1 | 0 | 0.99 / 0.94 | 0.495 × 0.471 × 0.589 | 0.94 | 0.67 | 1.39 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `bath_rubber_duck` |  | 1×1 | 0 | 0.99 / 0.82 | 0.495 × 0.412 × 0.408 | 0.82 | 0.47 | 0.96 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `bath_toilet` |  | 1×1 | 0 | 0.65 / 0.99 | 0.325 × 0.495 × 0.493 | 0.44 | 0.56 | 1.16 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `kitchen_stove_small` |  | 1×1 | 0 | 0.90 / 0.99 | 0.452 × 0.495 × 0.640 | 0.93 | 0.73 | 1.50 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `kitchen_microwave` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.545 | 0.87 | 0.62 | 1.28 | piece 0.00–2.50 | stretch 1.00 / 1.01 |  |
| `kitchen_fridge` |  | 1×1 | 0 | 0.75 / 0.75 | 0.376 × 0.373 × 0.875 | 0.76 | 1.00 | 2.06 | piece 0.00–2.50 | row height ×0.76 | *long-fill* |
| `snorlax_beanbag` |  | 2×1 | 0 | 0.65 / 0.99 | 0.651 × 0.495 × 0.592 | 0.41 | 0.68 | 1.39 | seat 0.50–1.50 | stretch 1.10 / 1.00 | *long-fill* |
| `pool_table` |  | 2×1 | 0 | 0.99 / 0.99 | 0.990 × 0.495 × 0.260 | 0.42 | 0.30 | 0.61 | top 0.40–1.00 | stretch 1.32 / 1.00 |  |
| `bed_canopy` |  | 2×2 | 0 | 0.73 / 0.99 | 0.725 × 0.990 × 1.173 | 0.59 | 1.34 | 2.76 | picture | stretch 1.10 / 1.00 |  |
| `crafting_table` |  | 2×1 | 0 | 0.99 / 0.99 | 0.990 × 0.495 × 0.425 | 0.76 | 0.49 | 1.00 | top 0.40–1.00 | top: press 0.72, ×1.00; stretch 1.26 / 1.00 |  |
| `anvil` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.429 | 0.64 | 0.49 | 1.01 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `spinning_wheel` |  | 1×1 | 0 | 0.99 / 0.29 | 0.495 × 0.143 × 0.495 | 0.81 | 0.57 | 1.16 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `loom` |  | 2×1 | 0 | 0.93 / 0.98 | 0.933 × 0.490 × 1.050 | 0.62 | 1.20 | 2.47 | piece 0.00–2.50 | row height ×0.90; stretch 1.10 / 1.10 |  |
| `sewing_machine` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.701 | 1.15 | 0.80 | 1.65 | piece 0.00–2.50 | picture ×0.96; stretch 1.05 / 1.04 |  |
| `potters_wheel` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.375 | 0.45 | 0.43 | 0.88 | piece 0.00–2.50 | — |  |
| `rustic_stool` |  | 1×1 | 0 | 0.95 / 0.67 | 0.475 × 0.337 × 0.425 | 0.76 | 0.49 | 1.00 | stool 0.50–1.00 | row height ×0.87; stretch 1.10 / 1.10 |  |
| `plank_shelf` |  | 1×1 | 0 | 0.99 / 0.79 | 0.495 × 0.395 × 0.828 | 1.10 | 0.95 | 1.95 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `plank_table` |  | 2×1 | 0 | 0.53 / 0.99 | 0.533 × 0.495 × 0.241 | 0.30 | 0.27 | 0.57 | top 0.40–1.00 | stretch 1.10 / 1.00 | *long-fill* |
| `woven_basket` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.446 | 0.89 | 0.51 | 1.05 | piece 0.00–2.50 | — |  |
| `iron_lantern` |  | 1×1 | 0 | 0.99 / 0.65 | 0.495 × 0.325 × 0.755 | 1.01 | 0.86 | 1.78 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `glass_lamp` |  | 1×1 | 0 | 0.99 / 0.96 | 0.495 × 0.479 × 0.719 | 1.15 | 0.82 | 1.69 | piece 0.00–2.50 | picture ×0.95; stretch 1.05 / 1.10 |  |
| `clay_vase` |  | 1×1 | 0 | 0.99 / 0.96 | 0.495 × 0.481 × 0.705 | 1.13 | 0.81 | 1.66 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `clay_planter` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.586 | 1.04 | 0.67 | 1.38 | piece 0.00–2.50 | — |  |
| `yarn_cushion` | `ember_floor_cushion` | 1×1 | 0.000, 0.125, 0.000 | 0.99 / 0.99 | 0.495 × 0.495 × 0.124 | 0.99 | 0.14 | 0.29 | picture | stretch 1.00 / 1.02 |  |
| `patchwork_quilt_bed` |  | 2×1 | 0 | 0.96 / 0.99 | 0.957 × 0.495 × 0.351 | 0.21 | 0.40 | 0.83 | piece 0.00–2.50 | stretch 1.50 / 1.00 |  |
| `statue_wigglytuff` |  | 1×1 | 0 | 0.99 / 0.98 | 0.495 × 0.488 × 0.673 | 0.80 | 0.77 | 1.58 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `statue_chatot` |  | 1×1 | 0 | 0.61 / 0.99 | 0.304 × 0.495 × 0.680 | 0.87 | 0.78 | 1.60 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `statue_pikachu` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.743 | 1.03 | 0.85 | 1.75 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `statue_piplup` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.565 | 0.90 | 0.65 | 1.33 | piece 0.00–2.50 | stretch 1.00 / 1.09 |  |
| `statue_riolu` |  | 1×1 | 0 | 0.88 / 0.99 | 0.442 × 0.495 × 0.620 | 0.86 | 0.71 | 1.46 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `statue_chikorita` |  | 1×1 | 0 | 0.93 / 0.99 | 0.467 × 0.495 × 0.693 | 0.96 | 0.79 | 1.63 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `statue_cyndaquil` |  | 1×1 | 0 | 0.99 / 0.59 | 0.495 × 0.296 × 0.411 | 0.63 | 0.47 | 0.97 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `statue_totodile` |  | 1×1 | 0 | 0.99 / 0.59 | 0.495 × 0.293 × 0.460 | 0.64 | 0.53 | 1.08 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `statue_eevee` |  | 1×1 | 0 | 0.81 / 0.99 | 0.406 × 0.495 × 0.530 | 0.77 | 0.61 | 1.25 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `statue_lugia` |  | 2×1 | 0 | 0.47 / 0.99 | 0.472 × 0.495 × 0.432 | 0.53 | 0.49 | 1.02 | piece 0.00–2.50 | stretch 1.10 / 1.00 | *long-fill* |
| `statue_jirachi` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.511 | 0.78 | 0.58 | 1.20 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `statue_manaphy` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.701 | 1.02 | 0.80 | 1.65 | piece 0.00–2.50 | stretch 1.00 / 1.07 |  |
| `statue_groudon` |  | 1×1 | 0 | 0.96 / 0.99 | 0.481 × 0.495 × 0.492 | 0.72 | 0.56 | 1.16 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `kangaskhan_rock` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.542 | 0.75 | 0.62 | 1.27 | piece 0.00–2.50 | stretch 1.00 / 1.08 |  |
| `wonder_tile_plinth` |  | 1×1 | 0 | 0.99 / 0.82 | 0.495 × 0.408 × 0.525 | 0.76 | 0.60 | 1.24 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `trophy_bronze` |  | 1×1 | 0 | 0.99 / 0.66 | 0.495 × 0.331 × 0.516 | 0.72 | 0.59 | 1.21 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `trophy_silver` |  | 1×1 | 0 | 0.99 / 0.66 | 0.495 × 0.331 × 0.516 | 0.72 | 0.59 | 1.21 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `trophy_gold` |  | 1×1 | 0 | 0.99 / 0.66 | 0.495 × 0.331 × 0.516 | 0.72 | 0.59 | 1.21 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `trophy_diamond` |  | 1×1 | 0 | 0.99 / 0.66 | 0.495 × 0.331 × 0.516 | 0.75 | 0.59 | 1.21 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `trophy_master` |  | 1×1 | 0 | 0.99 / 0.58 | 0.495 × 0.292 × 0.635 | 0.78 | 0.73 | 1.49 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `guild_lantern` |  | 1×1 | 0 | 0.84 / 0.81 | 0.419 × 0.403 × 0.898 | 1.15 | 1.03 | 2.11 | piece 0.00–2.50 | picture ×0.77; stretch 1.10 / 1.10 | *long-fill* |
| `treasure_chest_deluxe` |  | 1×1 | 0 | 0.99 / 0.80 | 0.495 × 0.402 × 0.414 | 0.66 | 0.47 | 0.97 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `kecleon_wares_crate` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.390 | 0.57 | 0.45 | 0.92 | piece 0.00–2.50 | stretch 1.00 / 1.09 |  |
| `chimecho_bell_stand` |  | 1×1 | 0 | 0.99 / 0.44 | 0.495 × 0.222 × 0.695 | 0.93 | 0.79 | 1.64 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `outlaw_board` |  | 3×1 | 0 | 0.91 / 0.99 | 1.370 × 0.495 × 0.864 | 0.67 | 0.99 | 2.03 | piece 0.00–2.50 | stretch 1.50 / 1.00 |  |
| `apple_display` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.628 | 0.91 | 0.72 | 1.48 | piece 0.00–2.50 | stretch 1.01 / 1.00 |  |
| `gummi_jar_shelf` |  | 2×1 | 0 | 0.99 / 0.83 | 0.990 × 0.414 × 0.861 | 1.15 | 0.98 | 2.03 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `spinda_juice_bar` |  | 2×1 | 0 | 0.69 / 0.99 | 0.688 × 0.495 × 0.574 | 0.63 | 0.66 | 1.35 | picture | stretch 1.10 / 1.00 | *long-fill* |
| `dojo_dummy` |  | 1×1 | 0 | 0.99 / 0.77 | 0.495 × 0.385 × 0.616 | 0.86 | 0.70 | 1.45 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `pelipper_post_box` |  | 1×1 | 0 | 0.99 / 0.58 | 0.495 × 0.289 × 0.404 | 0.62 | 0.46 | 0.95 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `explorer_campfire_set` |  | 2×1 | 0 | 0.61 / 0.99 | 0.610 × 0.495 × 0.448 | 0.55 | 0.51 | 1.06 | piece 0.00–2.50 | stretch 1.10 / 1.00 | *long-fill* |
| `tent_bulbasaur` |  | 4×3 | 0 | 0.82 / 0.99 | 1.635 × 1.485 × 1.368 | 0.68 | 1.56 | 3.22 | picture | stretch 1.10 / 1.00 | *long-fill* |
| `tent_charmander` |  | 4×3 | 0 | 0.94 / 0.99 | 1.880 × 1.485 × 1.929 | 0.96 | 2.20 | 4.54 | picture | stretch 1.10 / 1.00 |  |
| `tent_chikorita` |  | 4×3 | 0 | 0.87 / 0.99 | 1.741 × 1.485 × 1.422 | 0.71 | 1.62 | 3.35 | picture | stretch 1.10 / 1.00 | *long-fill* |
| `tent_chimchar` |  | 4×3 | 0 | 0.92 / 0.99 | 1.841 × 1.485 × 1.711 | 0.86 | 1.96 | 4.03 | picture | stretch 1.10 / 1.00 |  |
| `tent_cyndaquil` |  | 4×3 | 0 | 0.85 / 0.99 | 1.702 × 1.485 × 1.650 | 0.82 | 1.89 | 3.88 | picture | stretch 1.10 / 1.00 | *long-fill* |
| `tent_mudkip` |  | 4×3 | 0 | 0.91 / 0.99 | 1.813 × 1.485 × 1.628 | 0.81 | 1.86 | 3.83 | picture | stretch 1.10 / 1.00 |  |
| `tent_phanpy` |  | 4×3 | 0 | 0.95 / 0.99 | 1.891 × 1.485 × 1.361 | 0.68 | 1.56 | 3.20 | picture | stretch 1.10 / 1.00 |  |
| `tent_pikachu` |  | 4×3 | 0 | 0.91 / 0.99 | 1.827 × 1.485 × 1.598 | 0.80 | 1.83 | 3.76 | picture | stretch 1.10 / 1.00 |  |
| `tent_piplup` |  | 4×3 | 0 | 0.84 / 0.99 | 1.674 × 1.485 × 1.497 | 0.75 | 1.71 | 3.52 | picture | stretch 1.10 / 1.00 | *long-fill* |
| `tent_riolu` |  | 4×3 | 0 | 0.99 / 0.99 | 1.980 × 1.485 × 2.086 | 1.04 | 2.38 | 4.91 | picture | stretch 1.01 / 1.00 |  |
| `tent_shinx` |  | 4×3 | 0 | 0.86 / 0.99 | 1.716 × 1.485 × 1.526 | 0.76 | 1.74 | 3.59 | picture | stretch 1.10 / 1.00 | *long-fill* |
| `tent_squirtle` |  | 4×3 | 0 | 0.81 / 0.99 | 1.625 × 1.485 × 1.488 | 0.74 | 1.70 | 3.50 | picture | stretch 1.10 / 1.00 | *long-fill* |
| `tent_torchic` |  | 4×3 | 0 | 0.99 / 0.99 | 1.980 × 1.485 × 1.620 | 0.81 | 1.85 | 3.81 | picture | stretch 1.10 / 1.00 |  |
| `tent_totodile` |  | 4×3 | 0 | 0.82 / 0.99 | 1.650 × 1.485 × 1.500 | 0.75 | 1.71 | 3.53 | picture | stretch 1.10 / 1.00 | *long-fill* |
| `tent_treecko` |  | 4×3 | 0 | 0.99 / 0.99 | 1.980 × 1.485 × 1.919 | 0.96 | 2.19 | 4.51 | picture | stretch 1.04 / 1.00 |  |
| `tent_turtwig` |  | 4×3 | 0 | 0.82 / 0.99 | 1.633 × 1.485 × 1.304 | 0.65 | 1.49 | 3.07 | picture | stretch 1.10 / 1.00 | *long-fill* |
| `cafe_juice_press` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.748 | 0.75 | 0.85 | 1.76 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `bouquet_vase` |  | 1×1 | 0 | (surface) 0.99 / 0.89 | 0.310 × 0.279 × 0.425 | 0.85 | 0.49 | 1.00 | surface 0.00–1.00 | row height ×1.00; stretch 1.00 / 1.10 |  |
| `bouquet_wrapped` |  | 1×1 | 0 | (surface) 0.99 / 0.93 | 0.310 × 0.292 × 0.409 | 0.82 | 0.47 | 0.96 | surface 0.00–1.00 | stretch 1.00 / 1.10 |  |
| `hearth_chimney_hood` |  | 2×1 | 0.000, 0.497, 0.000 | 1.00 / 0.99 | 1.000 × 0.248 × 0.995 | 0.94 | 1.14 | 2.34 | piece 0.00–2.50 | — |  |
| `hearth_sink` |  | 2×1 | 0.000, 0.440, 0.000 | 0.99 / 0.99 | 0.990 × 0.495 × 0.637 | 0.85 | 0.73 | 1.50 | piece 0.00–2.50 | stretch 1.06 / 1.00 |  |
| `hearth_counter_drawers` |  | 1×1 | 0.000, 0.449, 0.000 | 0.99 / 0.94 | 0.495 × 0.468 × 0.445 | 0.68 | 0.51 | 1.05 | top 0.40–1.18 | stretch 1.00 / 1.10 |  |
| `hearth_counter_corner` |  | 1×1 | 0.000, 0.455, 0.000 | 0.99 / 0.98 | 0.495 × 0.488 × 0.450 | 0.69 | 0.51 | 1.06 | top 0.40–1.18 | stretch 1.00 / 1.10 |  |
| `hearth_work_table` |  | 2×1 | 0.000, 0.313, 0.000 | 0.99 / 0.99 | 0.990 × 0.495 × 0.476 | 0.73 | 0.54 | 1.12 | top 0.40–1.18 | stretch 1.08 / 1.00 |  |
| `hearth_cupboard` |  | 1×1 | 0.000, 0.500, 0.000 | 0.99 / 0.61 | 0.495 × 0.307 × 0.884 | 0.83 | 1.01 | 2.08 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `hearth_wall_cabinet` |  | 2×1 | 0.000, 0.262, 0.000 | 0.95 / 0.95 | 0.954 × 0.237 × 0.500 | 1.00 | 0.57 | 1.18 | piece 0.00–2.50 | — |  |
| `hearth_spice_shelf` |  | 1×1 | 0.000, 0.471, 0.000 | 0.93 / 0.61 | 0.464 × 0.152 × 0.438 | 1.00 | 0.50 | 1.03 | piece 0.00–2.50 | — |  |
| `hearth_pot_rack` |  | 2×1 | 0.000, 0.227, 0.000 | 0.96 / 0.75 | 0.964 × 0.187 × 0.438 | 1.00 | 0.50 | 1.03 | piece 0.00–2.50 | — |  |
| `hearth_chair` |  | 1×1 | 0.000, 0.500, 0.000 | 0.64 / 0.69 | 0.322 × 0.344 × 0.550 | 0.80 | 0.63 | 1.29 | seat 0.50–1.50 | row height ×0.70 | *long-fill* |
| `hearth_hanging_lamp` |  | 1×1 | 0.000, 0.500, 0.000 | 0.50 / 1.00 | 0.248 × 0.250 × 0.558 | 0.99 | 0.64 | 1.31 | piece 0.00–2.50 | — | *long-fill* |
| `hearth_cutting_board` |  | 1×1 | 0.000, 0.154, 0.000 | (surface) 0.99 / 0.68 | 0.310 × 0.211 × 0.095 | 0.38 | 0.11 | 0.22 | surface 0.00–1.00 | stretch 1.00 / 1.10 |  |
| `hearth_crock_set` |  | 1×1 | 0.000, 0.354, 0.000 | (surface) 0.99 / 0.96 | 0.310 × 0.301 × 0.220 | 0.59 | 0.25 | 0.52 | surface 0.00–1.00 | stretch 1.00 / 1.10 |  |
| `brook_tub_screen` |  | 2×1 | 0.000, 0.378, 0.000 | 0.99 / 0.49 | 0.990 × 0.244 × 0.747 | 0.92 | 0.85 | 1.76 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `brook_water_heater` |  | 1×1 | 0.000, 0.500, 0.000 | 0.72 / 0.88 | 0.362 × 0.439 × 0.950 | 1.01 | 1.09 | 2.24 | piece 0.00–2.50 | picture ×0.91; row height ×0.88; stretch 1.10 / 1.10 | *long-fill* |
| `brook_stone_stool` |  | 1×1 | 0.000, 0.410, 0.000 | 0.99 / 0.99 | 0.495 × 0.495 × 0.406 | 1.08 | 0.46 | 0.96 | stool 0.50–1.00 | — |  |
| `brook_linen_cupboard` |  | 1×1 | 0.000, 0.500, 0.000 | 0.91 / 0.85 | 0.456 × 0.426 × 0.950 | 1.01 | 1.09 | 2.24 | piece 0.00–2.50 | picture ×0.95; row height ×0.88; stretch 1.10 / 1.10 |  |
| `brook_bench` |  | 2×1 | 0.000, 0.203, 0.000 | 0.99 / 0.95 | 0.990 × 0.473 × 0.401 | 0.92 | 0.46 | 0.94 | seat 0.50–1.50 | stretch 1.00 / 1.10 |  |
| `brook_wall_shelf` |  | 2×1 | 0.000, 0.206, 0.000 | 0.91 / 0.84 | 0.908 × 0.209 × 0.375 | 1.00 | 0.43 | 0.88 | piece 0.00–2.50 | — |  |
| `brook_sconce` |  | 1×1 | 0.000, 0.500, 0.000 | 0.58 / 0.79 | 0.291 × 0.197 × 0.500 | 1.00 | 0.57 | 1.18 | piece 0.00–2.50 | — | *long-fill* |
| `brook_soap_dish` |  | 1×1 | 0.000, 0.174, 0.000 | (surface) 0.99 / 0.79 | 0.310 × 0.248 × 0.108 | 0.43 | 0.12 | 0.25 | surface 0.00–1.00 | stretch 1.00 / 1.10 |  |
| `chart_captain_chair` |  | 1×1 | 0.000, 0.500, 0.000 | 0.99 / 0.87 | 0.495 × 0.436 × 0.524 | 0.84 | 0.60 | 1.23 | seat 0.50–1.50 | stretch 1.00 / 1.10 |  |
| `chart_map_table` |  | 2×2 | 0.000, 0.225, 0.000 | 0.99 / 0.99 | 0.990 × 0.990 × 0.425 | 0.62 | 0.49 | 1.00 | top 0.40–1.00 | top: press 0.95, ×1.00 |  |
| `chart_map_chest` |  | 2×1 | 0.000, 0.283, 0.000 | 0.99 / 0.99 | 0.990 × 0.495 × 0.545 | 0.97 | 0.62 | 1.28 | piece 0.00–2.50 | stretch 1.03 / 1.00 |  |
| `chart_bookcase_corner` |  | 1×1 | 0.000, 0.560, 0.000 | 0.99 / 0.99 | 0.495 × 0.495 × 0.777 | 0.96 | 0.89 | 1.83 | piece 0.00–2.50 | stretch 1.00 / 1.01 |  |
| `chart_ship_lantern` |  | 1×1 | 0.000, 0.500, 0.000 | 0.69 / 0.91 | 0.346 × 0.228 × 0.563 | 1.00 | 0.64 | 1.32 | piece 0.00–2.50 | — | *long-fill* |
| `chart_spyglass` |  | 1×1 | 0.000, 0.268, 0.000 | (surface) 0.99 / 0.40 | 0.310 × 0.125 × 0.166 | 0.53 | 0.19 | 0.39 | surface 0.00–1.00 | stretch 1.00 / 1.10 |  |
| `chart_inkstand` |  | 1×1 | 0.000, 0.299, 0.000 | (surface) 0.99 / 0.92 | 0.310 × 0.288 × 0.186 | 0.59 | 0.21 | 0.44 | surface 0.00–1.00 | stretch 1.00 / 1.10 |  |
| `burrow_nightstand` |  | 1×1 | 0.000, 0.467, 0.000 | 0.99 / 0.99 | 0.495 × 0.495 × 0.438 | 0.78 | 0.50 | 1.03 | top 0.40–1.03 | top: press 0.95, ×1.00; stretch 1.00 / 1.10 |  |
| `burrow_bed_bench` |  | 2×1 | 0.000, 0.229, 0.000 | 0.99 / 0.99 | 0.990 × 0.495 × 0.453 | 1.04 | 0.52 | 1.07 | seat 0.50–1.50 | stretch 1.00 / 1.10 |  |
| `burrow_headboard_shelf` |  | 2×1 | 0.000, 0.201, 0.000 | 0.94 / 0.69 | 0.935 × 0.172 × 0.375 | 1.00 | 0.43 | 0.88 | piece 0.00–2.50 | — |  |
| `burrow_peg_rail` |  | 2×1 | 0.000, 0.199, 0.000 | 0.94 / 0.57 | 0.942 × 0.143 × 0.375 | 1.00 | 0.43 | 0.88 | piece 0.00–2.50 | — |  |
| `burrow_chair` |  | 1×1 | 0.000, 0.500, 0.000 | 0.70 / 0.56 | 0.351 × 0.279 × 0.550 | 0.80 | 0.63 | 1.29 | seat 0.50–1.50 | row height ×0.71 | *long-fill, short-fill* |
| `burrow_floor_cushion` |  | 1×1 | 0.000, 0.134, 0.000 | 0.99 / 0.99 | 0.495 × 0.495 × 0.132 | 1.06 | 0.15 | 0.31 | picture | — |  |
| `burrow_wall_sconce` |  | 1×1 | 0.000, 0.500, 0.000 | 0.53 / 0.79 | 0.265 × 0.198 × 0.500 | 1.00 | 0.57 | 1.18 | piece 0.00–2.50 | — | *long-fill* |
| `burrow_bedside_clock` |  | 1×1 | 0.000, 0.500, 0.000 | (surface) 0.99 / 0.44 | 0.310 × 0.139 × 0.359 | 1.15 | 0.41 | 0.85 | surface 0.00–1.00 | picture ×1.00; stretch 1.00 / 1.10 |  |
| `burrow_book_stack` |  | 1×1 | 0.000, 0.190, 0.000 | (surface) 0.64 / 0.99 | 0.201 × 0.310 × 0.118 | 0.38 | 0.13 | 0.28 | surface 0.00–1.00 | stretch 1.10 / 1.00 |  |
| `ember_chimney_breast` |  | 2×1 | 0.000, 0.500, 0.000 | 1.00 / 0.84 | 1.000 × 0.209 × 1.247 | 1.00 | 1.43 | 2.93 | piece 0.00–2.50 | — | *height-high* |
| `ember_log_hoop` |  | 1×1 | 0.000, 0.500, 0.000 | 0.99 / 0.74 | 0.495 × 0.371 × 0.529 | 0.94 | 0.60 | 1.24 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `ember_side_table` |  | 1×1 | 0.000, 0.443, 0.000 | 0.99 / 0.99 | 0.495 × 0.495 × 0.425 | 0.97 | 0.49 | 1.00 | top 0.40–1.00 | top: press 0.97, ×1.00 |  |
| `ember_floor_cushion` |  | 1×1 | 0.000, 0.125, 0.000 | 0.99 / 0.99 | 0.495 × 0.495 × 0.124 | 0.99 | 0.14 | 0.29 | picture | stretch 1.00 / 1.02 |  |
| `ember_piano_bench` |  | 2×1 | 0.000, 0.225, 0.000 | 0.99 / 0.99 | 0.990 × 0.495 × 0.362 | 0.97 | 0.41 | 0.85 | seat 0.50–1.50 | stretch 1.09 / 1.00 |  |
| `ember_floor_lamp` |  | 1×1 | 0.000, 0.500, 0.000 | 0.72 / 0.71 | 0.359 × 0.357 × 0.950 | 1.01 | 1.09 | 2.24 | piece 0.00–2.50 | picture ×0.75; row height ×0.88; stretch 1.10 / 1.10 | *long-fill* |
| `ember_sconce` |  | 1×1 | 0.000, 0.500, 0.000 | 0.83 / 0.82 | 0.414 × 0.206 × 0.500 | 1.00 | 0.57 | 1.18 | piece 0.00–2.50 | — | *long-fill* |
| `ember_photo_frames` |  | 1×1 | 0.000, 0.419, 0.000 | (surface) 0.99 / 0.41 | 0.310 × 0.128 × 0.260 | 0.83 | 0.30 | 0.61 | surface 0.00–1.00 | stretch 1.00 / 1.10 |  |

<!-- audit:furniture-fit:end -->
