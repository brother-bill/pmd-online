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

Generated by `pnpm run audit:furniture-fit -- --write` from `FURNITURE_MODEL_BOUNDS` (measured 2026-11-25) and the fit rule; do not edit this section by hand. 25 furniture rows stand a shipped, measured model; 17 meet every threshold and 8 carry an exception. Thresholds: long-axis fill at least 0.9, short-axis fill at least 0.6 (or a back-wall piece whose short axis is its depth), the height inside its band (in table tops, `FURNITURE_3D_HEIGHTS.bands`). A surface piece is held to its band only.

### Exceptions, by reason

| reason | rows |
|---|---|
| a flat or one-sided thing (a sign, a flag, a panel, a frame): it fills its width, and the open cell in front of and behind it is its shape | `sign`, `fence` |
| a big outdoor piece (a tent, a house, a landmark) that keeps its own shape: its door and its face would read stretched | `tent` |
| a tuft of grass in the middle of its cell (the weeds stand the landscape's grass clump): its open ground round it is the weed patch's look | `weeds`, `weeds_clover` |
| held smaller than its cell (owner 2026-11-24: "oversized"): the height cap shrinks it whole and it keeps its proportions | `table`, `chair_wood`, `lamp` |

### Fixed by data

7 rows carry a fit row that moves them (`scale`, `heightCells`, `stretch` or `anchor`):

| furniture | fit row | stands |
|---|---|---|
| `bed` | stretch 1.35 | 0.990 × 1.485 × 0.629 (0.72 of the leader) |
| `table` | scale 0.85, stretch 1 | 0.780 × 0.756 × 0.361 (0.41 of the leader) |
| `chair_wood` | heightCells 1.1, stretch 1 | 0.385 × 0.398 × 0.550 (0.63 of the leader) |
| `bookshelf` | anchor back | 0.495 × 0.272 × 0.778 (0.89 of the leader) |
| `lamp` | heightCells 1.1, stretch 1 | 0.402 × 0.400 × 0.550 (0.63 of the leader) |
| `vase` | heightCells 0.85 | 0.264 × 0.237 × 0.425 (0.49 of the leader) |
| `crafting_table` | stretch 1.3 | 0.990 × 0.495 × 0.425 (0.49 of the leader) |

### Re-export list

Exceptions that name a re-export: none.
Stretched by data more than 1.5 on one axis over the other, which a re-export would retire: none.
Files whose box is off their pivot (the fit centers them all the same): none.

### Every row

At rot 0 in a room, away from its walls (the yard stands a fitted model on the same plan). `pivot`: the file's box center off its pivot, file units. `fill`: the stood model over its footprint, x across and z deep. `h/pic`: its height over its 2D picture's; `h/L`: over the leader's sprite (`FURNITURE_3D_HEIGHTS.leaderSpriteWorld`); `tops`: in table tops. `held by`: what kept it under the footprint's own fit, and its stretch. A miss with an exception is in italics.

| furniture | model | cells | pivot | fill x / z | stood w × d × h | h/pic | h/L | tops | band | held by | misses |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `sign` |  | 1×1 | 0 | 0.99 / 0.31 | 0.495 × 0.157 × 0.561 | 1.12 | 0.64 | 1.32 | piece 0.00–2.50 | stretch 1.00 / 1.10 | *short-fill* |
| `pot` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.515 | 1.03 | 0.59 | 1.21 | piece 0.00–2.50 | stretch 1.06 / 1.00 |  |
| `tent` |  | 3×2 | 0 | 0.73 / 0.99 | 1.089 × 0.990 × 0.814 | 0.81 | 0.93 | 1.91 | picture | stretch 1.10 / 1.00 | *long-fill* |
| `fence` |  | 1×1 | 0 | 1.62 / 0.26 | 0.810 × 0.131 × 0.343 | 0.69 | 0.39 | 0.81 | piece 0.00–2.50 | — | *short-fill* |
| `campfire` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.165 | 0.33 | 0.19 | 0.39 | piece 0.00–2.50 | — |  |
| `weeds` | `scenery_grass_clump` | 1×1 | 0 | 0.31 / 0.48 | 0.153 × 0.241 × 0.287 | 1.15 | 0.33 | 0.68 | picture | picture ×0.44; stretch 1.10 / 1.10 | *long-fill, short-fill* |
| `weeds_clover` | `scenery_grass_clump` | 1×1 | 0 | 0.31 / 0.48 | 0.153 × 0.241 × 0.287 | 1.15 | 0.33 | 0.68 | picture | picture ×0.44; stretch 1.10 / 1.10 | *long-fill, short-fill* |
| `flowerpot_pink` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.532 | 1.06 | 0.61 | 1.25 | piece 0.00–2.50 | stretch 1.03 / 1.00 |  |
| `flowerpot_white` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.532 | 1.06 | 0.61 | 1.25 | piece 0.00–2.50 | stretch 1.03 / 1.00 |  |
| `bed` |  | 2×3 | 0 | 0.99 / 0.99 | 0.990 × 1.485 × 0.629 | 0.41 | 0.72 | 1.48 | picture | stretch 1.00 / 1.34 |  |
| `table` |  | 2×2 | 0 | 0.78 / 0.76 | 0.780 × 0.756 × 0.361 | 0.36 | 0.41 | 0.85 | top 0.40–1.00 | top: press 0.70, ×0.93; row scale ×0.85 | *long-fill* |
| `chair_wood` |  | 1×1 | 0 | 0.77 / 0.80 | 0.385 × 0.398 × 0.550 | 0.49 | 0.63 | 1.29 | seat 0.50–1.50 | row height ×0.80 | *long-fill* |
| `bookshelf` |  | 1×1 | 0 | 0.99 / 0.54 | 0.495 × 0.272 × 0.778 | 0.75 | 0.89 | 1.83 | piece 0.00–2.50 | stretch 1.00 / 1.10 |  |
| `lamp` |  | 1×1 | 0 | 0.80 / 0.80 | 0.402 × 0.400 × 0.550 | 0.88 | 0.63 | 1.29 | piece 0.00–2.50 | row height ×0.81 | *long-fill* |
| `plant_leafy` |  | 1×1 | 0 | 0.95 / 0.99 | 0.476 × 0.495 × 0.554 | 0.89 | 0.63 | 1.30 | piece 0.00–2.50 | stretch 1.10 / 1.00 |  |
| `crate` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.430 | 0.86 | 0.49 | 1.01 | piece 0.00–2.50 | — |  |
| `barrel` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.453 | 0.91 | 0.52 | 1.06 | piece 0.00–2.50 | — |  |
| `bench` |  | 2×1 | 0 | 0.93 / 0.99 | 0.932 × 0.495 × 0.492 | 0.36 | 0.56 | 1.16 | seat 0.50–1.50 | stretch 1.10 / 1.00 |  |
| `mailbox` |  | 1×1 | 0 | 0.99 / 0.88 | 0.495 × 0.438 × 0.719 | 1.15 | 0.82 | 1.69 | piece 0.00–2.50 | picture ×0.96; stretch 1.04 / 1.10 |  |
| `vase` |  | 1×1 | 0 | (surface) 0.84 / 0.76 | 0.264 × 0.237 × 0.425 | 0.68 | 0.49 | 1.00 | surface 0.00–1.00 | row height ×0.77; stretch 1.10 / 1.10 |  |
| `teaset` |  | 1×1 | 0 | (surface) 0.99 / 0.99 | 0.310 × 0.310 × 0.195 | 0.39 | 0.22 | 0.46 | surface 0.00–1.00 | — |  |
| `candle` |  | 1×1 | 0 | (surface) 0.99 / 0.81 | 0.310 × 0.252 × 0.404 | 0.72 | 0.46 | 0.95 | surface 0.00–1.00 | stretch 1.00 / 1.10 |  |
| `lantern_paper` |  | 1×1 | 0 | 0.99 / 0.99 | 0.495 × 0.495 × 0.757 | 1.10 | 0.87 | 1.78 | piece 0.00–2.50 | stretch 1.00 / 1.04 |  |
| `lantern_stone` |  | 1×1 | 0 | 0.91 / 0.88 | 0.454 × 0.438 × 0.719 | 1.15 | 0.82 | 1.69 | piece 0.00–2.50 | picture ×0.83; stretch 1.10 / 1.10 |  |
| `crafting_table` |  | 2×1 | 0 | 0.99 / 0.99 | 0.990 × 0.495 × 0.425 | 0.76 | 0.49 | 1.00 | top 0.40–1.00 | top: press 0.72, ×1.00; stretch 1.26 / 1.00 |  |

<!-- audit:furniture-fit:end -->
