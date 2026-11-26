# Furniture in the stage perspective — audit and redraw batch (2026-10)

Owner, 2026-10-13: "the driftwood table, crate, and likely other furniture
items, don't match the new perspective all that well anymore. The
perspective itself is a good angle that I like, but now the art needs to be
updated."

The perspective is the Paper Mario stage camera (doc 56 §4,
`home-3d-stage.config.ts`): yaw 0 with ±0.35 rad looks in the editor, and
two pitches, **Stage** (1.0 rad from straight down, the walk mode's only
pitch and the editor's default) and **Plan** (0.6 rad, the editor's second
stop). This doc is step 1 (the audit) and step 2 (the batch,
[`perspective-redraw-2026-10-batch.json`](perspective-redraw-2026-10-batch.json))
of the ticket. Step 3, publishing and wiring the picks, waits on the
operator's PixelLab run.

## 1. How it was looked at

Every standing row was placed alone in the tier-2 house (one 12×8 room) of a
built e2e app. It was then shot in the real 3D editor at both pitches, with
the real CDN textures. Surface items were shot standing on a `table`. That
is 183 `object` rows and 13 `surface` rows, 196 in all. The 61 decals were
not captured: a rug or a wall piece is flat in both projections. Neither were
the two yard-only rows.

- Script: [`scripts/capture-home-3d-perspective.cjs`](../../scripts/capture-home-3d-perspective.cjs)
  (resumable, one crop per piece and pitch, plus the contact sheets).
- Source: `6b333e6f`, e2e build, Chromium with SwiftShader, DPR 2, reduced
  motion (so a stop snaps).
- Evidence: [`perspective-redraw-2026-10/`](perspective-redraw-2026-10/).
  - `sheet-01.jpg`…`sheet-09.jpg`: every piece in the audit JSON's order,
    with its 2D sheet, Stage and Plan.
  - `batch-before.png`: the 22 batch pieces at both pitches. These are the
    "before" images for step 3.
- Seed: [`furniture-projection-audit.json`](furniture-projection-audit.json)'s
  `kind3d`, and `BOX_CUT_REJECTED` (`features/home/lib/projection-audit.ts`):
  the 25 box candidates whose art had no cut.

## 2. Why a piece reads wrong at this angle

**The geometry.** Seen from pitch θ (measured from straight down), an
upright length L shows as L·sin θ and a floor depth D as D·cos θ.

- At Stage (θ = 1.0), a real top of depth D over a front of height H shows
  at a ratio of 0.54 D : 0.84 H, which is **0.64 D/H**.
- A **card** stands the whole 2D picture upright, so it shows the
  picture's own ratio. Doc 56 draws the top at the footprint's full depth
  over a full-height front, which is about **1.0 D/H**.
- So a card's top reads about **1.5× too deep** at Stage and about 0.7×
  too shallow at Plan. The 2D projection is only right for a camera at
  45°, and the stage never sits there.

Four failures follow, in order of how badly they read:

- **(A) Corner-on art.** The picture is drawn turned 45°: two side faces
  under a diamond top. The stage's yaw is 0 and the looks stop at ±20°, so
  the floor and walls are square to the viewer and the piece is not, at
  every pitch. Members: `crate`, `extra_crates`, `winter_present`,
  `kitchen_microwave`, `tech_speaker`, `mailbox`, `garden_beehive`,
  `cottage_birdhouse`, `cafe_coffee_machine`, `extra_rug_rolled`,
  `logs_small`, `logs_stacked`, `fireplace`, `tent_plain`. Doc 56's
  projection audit marks only `kotatsu` as angled (rule (d)). Its pixel
  rules do not see the others, but `BOX_CUT_REJECTED` already describes
  three of them as corner-on.
- **(B) A deep top stood on end.** A table or stump whose 2D picture is
  mostly top becomes a vertical slab: a sign on legs, or a disc on edge.
  - `dining_table`, `plank_table`, `stump_table` and `stump_table_indoors`
    are cards.
  - `driftwood_table` is the same failure in a turnaround. The
    `Turn8_driftwood_table` pilot was drawn from far higher than the stage
    camera. Its PixelLab setting was never recorded
    (driftwood-renderer-comparison.md (`records/captures/art/driftwood-renderer-comparison.md`)).
  - The batch 1 and 2 turnarounds (`Turn4_*_oct8` and the rest, recovered
    pilot style, *low top-down*) were drawn at about the stage's angle. All
    of them read right on this capture: beds, chairs, sofa, bath and
    stations. That is the evidence for the batch's turnaround setting.
- **(C) A box candidate stuck as a card.** These rows are front-on and read
  passably. But `BOX_CUT_REJECTED` found no clean outline under the top, so
  they stay flat cards. They read thin at Plan, and the 2×1 ones still fail
  doc 56 rule (e) when turned. A redraw with one unbroken outline under the
  top makes each a box, which is geometrically exact at every pitch.
- **(D) Not art: the box back panel.** 15 of the 18 box rows show dark
  "wings" beside them at both pitches: `dresser`, `piano_upright`,
  `crafting_table`, the three play tables, `stove` and others (see the
  table).
  - `boxBack` (`shared/lib/home-draw/box-views.ts`) fills an opaque panel across
    the art's whole canvas width. Wherever the front strip has clear
    columns, that panel shows through.
  - `bookshelf`, `arcade_cabinet` and `pool_table` fill their width, and
    they are clean.
  - This is a renderer fix, not a generation. It is proposed as a ticket in
    the handoff. Every front prompt in the batch also asks for full-width
    art, so the new boxes do not have the problem.

Everything else reads. That covers small and round pieces (lamps, pots,
plants, dolls, instruments), the front-on `_Front` redraws, and every
`Turn4`/`Turn2` turnaround except the driftwood pilot. They are pictures
that face the view plane, as Paper Mario's props are, and doc 58 §2.4
expected exactly that.

## 3. The batch (≤ 250 generations; operator-corrected planning ceiling 175)

The batch has 22 pieces, ranked worst-first. Rank weighs how badly the
piece reads, then whether it is indoor and walked past, then size.
"Riders" read acceptably today. They share a call that is paid per call,
not per piece, so they cost nothing extra. Drop them first if a call has to
shrink.

The 22 batch pieces at Stage and Plan, before (`records/captures/art/perspective-redraw-2026-10/batch-before.png`)

| # | Row | Call | New key | After |
|---|---|---|---|---|
| 1 | `driftwood_table` | turn-driftwood | `Turn4_driftwood_table_V2` (S, E, N, W) | turnaround |
| 2 | `crate` | front-1x1 | `Crate_Wood_Front.None` | box, rotations 4 |
| 3 | `stump_table_indoors` | turn-stumps | `Turn2_stump_table_indoors` | turnaround |
| 4 | `dining_table` | front-2x1 | `Dining_Table_V2.None` | box |
| 5 | `plank_table` | front-2x1 | `Crafted_Plank_Table_Front.None` | box |
| 6 | `stump_table` | turn-stumps | `Turn2_stump_table` | turnaround |
| 7 | `extra_crates` | front-1x1 | `Extra_Crates_Front.None` | box |
| 8 | `winter_present` | front-1x1 | `Winter_Present_Front.None` | box (winter set) |
| 9 | `kitchen_microwave` | front-1x1 | `Kitchen_Microwave_Front.None` | box |
| 10 | `tech_speaker` | front-1x1 | `Tech_Speaker_Front.None` | card |
| 11 | `mailbox` | front-1x1 | `Mailbox_Wood_Front.None` | card |
| 12 | `garden_beehive` | front-1x1 | `Garden_Beehive_Front.None` | card |
| 13 | `cottage_birdhouse` | front-1x1 | `Cottage_Birdhouse_Front.None` | card (cottage set) |
| 14 | `cafe_coffee_machine` | front-1x1 | `Cafe_Coffee_Machine_Front.None` | card (cafe set) |
| 15 | `extra_rug_rolled` | front-1x1 | `Extra_Rug_Rolled_Front.None` | card |
| 16 | `logs_small` | front-1x1 | `Logs_Small_Front.None` | card |
| 17 | `bath_sink` (rider) | front-1x1 | `Bath_Sink_Front.None` | box |
| 18 | `extra_fireplace_small` (rider) | front-1x1 | `Extra_Fireplace_Small_Front.None` | box |
| 19 | `extra_dresser_small` (rider) | front-1x1 | `Extra_Dresser_Small_Front.None` | box |
| 20 | `aquarium` (rider) | front-2x1 | `Aquarium_Front.None` | box; clears rule (e) |
| 21 | `trophy_shelf` (rider) | front-2x1 | `Shelf_Trophy_Front.None` | box; clears rule (e) |
| 22 | `desk_study` (rider) | front-2x1 | `Desk_Study_Front.None` | box |

**Calls and cost.**

The original audit estimated 74 generations from four logical calls. The
operator checked the actual API and pipeline on 2026-10-13 before spending:
a large front grid has 16 candidates, so 40 slots take three calls; the
turnaround endpoint generates eight views per object, then the game uses the
four or two views it needs. The corrected conservative plan reserves 175,
with 75 left for targeted rerolls under the unchanged 250 cap.

| Call group | Actual requests | Planning ceiling |
|---|---:|---:|
| front-1x1 | 1 (64 candidates; 56 requested) | 25 |
| front-2x1 | 3 (16 candidates each; 40 requested) | 75 |
| turn-driftwood | 1 eight-direction object; export S/E/N/W | 25 |
| turn-stumps | 2 eight-direction objects; export S/E each | 50 |
| **Baseline total** | **7** | **175** |

The first small call used 15 generations and the first large call used 10.
The ledger for the complete run records the account-wide before/after delta:
later front and turnaround windows overlap, so their per-script balance
changes are not individual call costs. Raw outputs are retained alongside
fitted candidates; only failed pieces receive targeted rerolls.

The first small call remained below its 40-generation stop threshold.
No live CDN key has been overwritten or uploaded by this generation run.

**Settings.**

- **Fronts.** South-facing and front-on. Use the 2026-10-06 `_Front` run's
  view setting, read from that batch's pipeline entry. If none was
  recorded, use high top-down, and record it.
  - Style references: `Dresser_Front`, `Kitchen_Counter_Front`,
    `Wardrobe_Closet_Front`, `Piano_Upright_Front`,
    `Arcade_Cabinet_Front`, `Tech_TV_Front` and `Chess_Table_Front`. Each
    reads right on this capture.
  - Source size = art × 1.5, as in that run.
  - Every box piece's prompt asks for one unbroken outline across the full
    width where the top meets the front, with nothing on the top hanging
    over it. That is what `BOX_CUT_REJECTED` found missing.
- **Turnarounds.** Use the `Turn4_*_oct8` batch's tool and style object
  (`f9120f16-…`, low top-down), with the row's 2D sheet as the reference
  image.
  - Canvas: 68² for two-wide pieces, 96² for the 3×3 stumps (or the
    nearest the tool allows; record it).
  - Views S, E, N, W. Round pieces get S and E only.

**Not in this batch, and why:**

- `fireplace` is a two-frame animated sheet.
- `logs_stacked` is a yard-scale 3×3 piece that needs its own 72 px call.
- `tent_plain` is on doc 56's rule-(e) list.
- The nine later box candidates are front-on today and read; see the table.
- `kotatsu`'s S view reads as a cream box, but the owner accepted that sheet
  on 2026-10-08.

## 4. Picking, then wiring (step 3)

The owner approved the run on 2026-10-13 and asked the fleet agent to make
the picks, listed with their files in the PR so any can be swapped later.

0. **Pick.** Copy each call's candidates into one folder per asset, named
   as the batch names it (`<dir>/Crate_Wood_Front.None/03.png`, a whole
   strip for a turnaround). Then run
   `pnpm run score:redraw-candidates <dir>`.
   - It applies the audit's own measures to every candidate
     (`features/home/lib/redraw-candidate.ts`): feet gap, rule (d), the box
     cut and its stretch, and the turnaround's baselines and fitted
     `art`/`feet`.
   - It adds the two the stage camera needs. A box must fill its width
     (`FRONT_MIN_FILL`, 0.9): the five live boxes with back-panel wings
     fill 0.79–0.88. A box must stand on its whole front edge
     (`BOX_MIN_BASE_SHARE`, 0.75): the live corner-on crate measures 0.33.
   - It ranks the passing candidates. The pick is made by eye from that
     shortlist, and a piece with no passing candidate is the one to
     re-roll.
1. **Publish.** `publish.py --live` under the new keys above. Nothing
   overwrites a live key. Refresh `src/testing/fixtures/objects-manifest.json`
   by appending the new entries.
2. **Fronts.** Point the row's sheet at the new key. Set `art` to source
   × 2/3, and `feet` from the bottom-row measure.
   - Box rows: re-run `pnpm run audit:furniture-projection`. The measured
     cut comes from `furniture-box-cuts.json` (H58-F1b's rule, never a hand
     cut), and goes on the row as `boxTop` with `rotations: 4`.
   - Remove the row from `BOX_CUT_REJECTED`.
   - A piece whose cut still is not found stays a card. List it with the
     reason.
3. **Turnarounds.** `turnaround: { sheet, art, feet }` from the measured S
   view.
   - `driftwood_table` keeps its `boxTop` and 2D art.
     `Turn8_driftwood_table` stays on the CDN as superseded.
   - The stumps get `turnaround` and keep `rotations: 1`. The 2-frame
     strip's frame 0 is the only one drawn (`turnaroundFrame`).
4. **Sets.** `cottage_birdhouse`, `cafe_coffee_machine` and `winter_present`
   keep their ids, so `furniture-sets.config.ts` needs no edit. Check it
   anyway, along with `furniture-sets.config.spec.ts`.
5. **Before and after.** Re-run the capture script on the batch ids into a
   new folder. Put `batch-after.png` beside `batch-before.png` in the
   handoff, along with the regenerated audit JSON.

## 5. Every row

"Reads" means it reads at both pitches on the 2026-10-13 capture. The 3D
kind is today's.

| Row | 3D kind | Art on footprint | Verdict |
|---|---|---|---|
| `chest` | box | 16×16 on 1×1 | reads; **renderer**: the box back panel shows through the front's clear margins (§4) |
| `sign` | card | 16×16 on 1×1 | reads |
| `pot` | card | 16×16 on 1×1 | reads |
| `tent` | card | 48×32 on 3×2 | watch: doc 56 rule (e) |
| `fence` | card | 16×16 on 1×1 | reads |
| `campfire` | card | 16×16 on 1×1 | watch: a floor ring stood up; reads at Stage |
| `flowers_town_1` | floor-decal | 32×32 on 2×2 | floor-decal: flat in both projections, not captured |
| `flowers_town_2` | floor-decal | 32×32 on 2×2 | floor-decal: flat in both projections, not captured |
| `flowers_town_3` | floor-decal | 16×16 on 1×1 | floor-decal: flat in both projections, not captured |
| `flowers_town_4` | floor-decal | 16×16 on 1×1 | floor-decal: flat in both projections, not captured |
| `flowers_town_5` | floor-decal | 16×16 on 1×1 | floor-decal: flat in both projections, not captured |
| `flowers_tropical_1` | floor-decal | 16×16 on 1×1 | floor-decal: flat in both projections, not captured |
| `flowers_tropical_2` | floor-decal | 32×32 on 2×2 | floor-decal: flat in both projections, not captured |
| `flowers_tropical_3` | floor-decal | 16×16 on 1×1 | floor-decal: flat in both projections, not captured |
| `flowers_tropical_4` | floor-decal | 32×32 on 2×2 | floor-decal: flat in both projections, not captured |
| `flowers_tropical_5` | floor-decal | 32×32 on 2×2 | floor-decal: flat in both projections, not captured |
| `weeds` | floor-decal | 16×14 on 1×1 | floor-decal: flat in both projections, not captured |
| `flowers_daisy_wild` | floor-decal | 32×32 on 2×2 | floor-decal: flat in both projections, not captured |
| `flowers_tulip_wild` | floor-decal | 16×16 on 1×1 | floor-decal: flat in both projections, not captured |
| `flowers_pansy_wild` | floor-decal | 16×16 on 1×1 | floor-decal: flat in both projections, not captured |
| `flowers_hibiscus_wild` | floor-decal | 16×16 on 1×1 | floor-decal: flat in both projections, not captured |
| `flowers_lily_wild` | floor-decal | 32×32 on 2×2 | floor-decal: flat in both projections, not captured |
| `crop_bed_reviver` | floor-decal | 16×16 on 1×1 | yard only, not captured |
| `carpet_blossom` | floor-decal | 32×32 on 2×2 | floor-decal: flat in both projections, not captured |
| `carpet_gust` | floor-decal | 48×32 on 3×2 | floor-decal: flat in both projections, not captured |
| `carpet_tidepool` | floor-decal | 48×48 on 3×3 | floor-decal: flat in both projections, not captured |
| `flowerpot_pink` | card | 16×16 on 1×1 | reads |
| `flowerpot_white` | card | 16×16 on 1×1 | reads |
| `hedge` | card | 16×16 on 1×1 | reads |
| `stump_chair` | card | 16×16 on 1×1 | watch: a small disc on end; reads as a stump seat |
| `stump_chair_indoors` | card | 16×16 on 1×1 | watch: as stump_chair |
| `stump_table` | card | 48×48 on 3×3 | **batch #6**: turnaround `Turn2_stump_table`. the outdoor twin of stump_table_indoors, same failure |
| `stump_table_indoors` | card | 48×48 on 3×3 | **batch #3**: turnaround `Turn2_stump_table_indoors`. a 3x3 ring-marked disc stood on end, the biggest wrong piece in the room; round, so no box |
| `logs_small` | card | 16×16 on 1×1 | **batch #16**: front, then card `Logs_Small_Front.None`. corner-on: the logs lie diagonally |
| `logs_large` | card | 32×32 on 2×2 | reads |
| `logs_stacked` | card | 48×48 on 3×3 | redraw front, later: corner-on 3×3 log crib, yard-scale; its own 72 px call |
| `trunk_small` | card | 32×32 on 2×2 | watch: as trunk_large |
| `trunk_large` | card | 32×32 on 2×2 | watch: ring-marked top stands on end, but reads as a stump |
| `tree_town` | card | 64×48 on 4×3 | watch: doc 56 rule (e) |
| `berry_basket_blue` | card | 16×16 on 1×1 | reads |
| `berry_basket_red` | card | 16×16 on 1×1 | reads |
| `block_blank` | card | 16×16 on 1×1 | box candidate, later: shade step, no outline under the top |
| `block_guild` | card | 16×16 on 1×1 | box candidate, later: shade step, no outline under the top |
| `block_vault` | card | 16×16 on 1×1 | box candidate, later: shade step, no outline under the top |
| `chest_open` | card | 64×64 on 4×3 | box candidate, later: the cut is the open lid |
| `storage_box` | card | 32×32 on 2×2 | box candidate, later: front-on but no top face (BOX_CUT_REJECTED) |
| `mission_board` | card | 64×64 on 4×3 | reads |
| `sign_crossroads` | card | 64×48 on 4×3 | watch: arms point several ways by design; doc 56 rule (e) |
| `tent_plain` | card | 64×48 on 4×3 | redraw, later: corner-on, and already on doc 56's rule-(e) list |
| `house_normal` | card | 64×64 on 4×3 | yard only, not captured |
| `fairy_ring` | floor-decal | 16×16 on 1×1 | floor-decal: flat in both projections, not captured |
| `tile_compass` | floor-decal | 16×16 on 1×1 | floor-decal: flat in both projections, not captured |
| `tile_rescue` | floor-decal | 16×16 on 1×1 | floor-decal: flat in both projections, not captured |
| `tile_reset` | floor-decal | 16×16 on 1×1 | floor-decal: flat in both projections, not captured |
| `tile_shop` | floor-decal | 16×16 on 1×1 | floor-decal: flat in both projections, not captured |
| `tile_switch` | floor-decal | 16×16 on 1×1 | floor-decal: flat in both projections, not captured |
| `tile_wonder` | floor-decal | 16×16 on 1×1 | floor-decal: flat in both projections, not captured |
| `statue_guild` | card | 32×32 on 2×1 | reads |
| `statue_dungeon` | card | 32×32 on 2×1 | reads |
| `statue_friend` | card | 32×32 on 2×1 | reads |
| `bed` | turnaround | 32×36 on 2×3 | reads |
| `table` | box | 32×32 on 2×2 | reads; **renderer**: the box back panel shows through the front's clear margins (§4) |
| `chair_wood` | turnaround | 16×24 on 1×1 | reads |
| `chair_soft` | turnaround | 16×18 on 1×1 | reads |
| `bookshelf` | box | 17×33 on 1×1 | reads |
| `rug_round` | floor-decal | 32×24 on 2×2 | floor-decal: flat in both projections, not captured |
| `rug_long` | floor-decal | 48×14 on 3×1 | floor-decal: flat in both projections, not captured |
| `lamp` | card | 16×20 on 1×1 | reads |
| `plant_leafy` | card | 16×20 on 1×1 | reads |
| `plant_tall` | card | 16×22 on 1×2 | reads |
| `crate` | card | 16×16 on 1×1 | **batch #2**: front, then box `Crate_Wood_Front.None`. corner-on: two side faces under a diamond top (BOX_CUT_REJECTED); an isometric cube on a front-on stage |
| `barrel` | card | 16×16 on 1×1 | reads |
| `cushion` | floor-decal | 16×14 on 1×1 | floor-decal: flat in both projections, not captured |
| `clock` | wall-decal | 16×16 on 1×1 | wall-decal: flat in both projections, not captured |
| `painting_small` | wall-decal | 16×16 on 1×1 | wall-decal: flat in both projections, not captured |
| `painting_large` | wall-decal | 32×22 on 2×1 | wall-decal: flat in both projections, not captured |
| `window` | wall-decal | 32×24 on 2×1 | wall-decal: flat in both projections, not captured |
| `banner` | wall-decal | 16×18 on 1×1 | wall-decal: flat in both projections, not captured |
| `stove` | box | 32×32 on 2×1 | reads; **renderer**: the box back panel shows through the front's clear margins (§4) |
| `bench` | turnaround | 32×16 on 2×1 | reads |
| `mailbox` | card | 16×20 on 1×1 | **batch #11**: front, then card `Mailbox_Wood_Front.None`. corner-on: the box is drawn at 45 degrees |
| `well` | card | 32×32 on 2×2 | watch: the roof is drawn slightly turned |
| `vase` | card | 16×20 on 1×1 | reads |
| `teaset` | card | 16×16 on 1×1 | reads |
| `candle` | card | 16×18 on 1×1 | reads |
| `floor_tiles` | floor-decal | 32×32 on 2×2 | floor-decal: flat in both projections, not captured |
| `flowerbed` | floor-decal | 32×22 on 2×1 | floor-decal: flat in both projections, not captured |
| `punching_bag` | card | 16×24 on 1×1 | reads |
| `trophy_shelf` | card | 32×20 on 2×1 | **batch #21 (rider)**: front, then box `Shelf_Trophy_Front.None`. reads as a card; the trophies break the shelf's front line (BOX_CUT_REJECTED); a box clears rule (e) |
| `chess_table` | box | 32×28 on 2×1 | reads; **renderer**: the box back panel shows through the front's clear margins (§4) |
| `card_table` | box | 32×25 on 2×1 | reads; **renderer**: the box back panel shows through the front's clear margins (§4) |
| `gummi_table` | box | 32×29 on 2×1 | reads; **renderer**: the box back panel shows through the front's clear margins (§4) |
| `aquarium` | card | 32×28 on 2×1 | **batch #20 (rider)**: front, then box `Aquarium_Front.None`. reads as a card; as a box it also turns four ways and clears doc 56 rule (e) (BOX_CUT_REJECTED: the cut is the stand) |
| `fish_mount` | wall-decal | 16×12 on 1×1 | wall-decal: flat in both projections, not captured |
| `driftwood_table` | turnaround | 32×34 on 2×2 | **batch #1**: turnaround `Turn4_driftwood_table_V2`. the pilot's top was drawn from far higher than the stage camera, so the card shows a slab of tabletop standing on end over two stub legs |
| `bell` | card | 16×32 on 1×1 | reads |
| `lantern_paper` | card | 16×22 on 1×1 | reads |
| `lantern_stone` | card | 16×20 on 1×1 | reads |
| `bidoof_plaque` | wall-decal | 16×16 on 1×1 | wall-decal: flat in both projections, not captured |
| `arcade_cabinet` | box | 16×34 on 1×1 | reads |
| `bathtub` | turnaround | 32×18 on 2×1 | reads |
| `bed_double` | turnaround | 32×45 on 2×2 | reads |
| `bookcase_wide` | box | 32×26 on 2×1 | reads; **renderer**: the box back panel shows through the front's clear margins (§4) |
| `bunk_bed` | turnaround | 32×33 on 2×2 | reads |
| `campfire_set` | card | 32×22 on 2×1 | watch: as campfire |
| `desk_study` | card | 32×24 on 2×1 | **batch #22 (rider)**: front, then box `Desk_Study_Front.None`. reads as a card; the cut lands under the lamp shade (BOX_CUT_REJECTED) |
| `dining_table` | card | 32×19 on 2×1 | **batch #4**: front, then box `Dining_Table_V2.None`. a card whose top stands on end in 3D; the runner breaks the front edge, so no box cut (BOX_CUT_REJECTED) |
| `dresser` | box | 32×25 on 2×1 | reads; **renderer**: the box back panel shows through the front's clear margins (§4) |
| `fireplace` | card | 32×16 on 2×1 | redraw front, later: a two-frame animated sheet, which a still object call cannot replace |
| `fountain_stone` | card | 32×24 on 2×1 | reads |
| `hammock` | turnaround | 32×26 on 2×1 | reads |
| `hot_spring` | card | 32×26 on 2×1 | watch: a pool stood up; reads at Stage, thin at Plan |
| `kitchen_counter` | box | 32×21 on 2×1 | reads; **renderer**: the box back panel shows through the front's clear margins (§4) |
| `kotatsu` | turnaround | 32×20 on 2×1 | watch: the accepted Turn2_kotatsu_grounded_oct8 S view reads as a cream box; 2D is doc 56's open corner-on redraw |
| `market_stall` | card | 32×26 on 2×1 | reads |
| `piano_upright` | box | 32×28 on 2×1 | reads; **renderer**: the box back panel shows through the front's clear margins (§4) |
| `picnic_blanket` | floor-decal | 32×22 on 2×2 | floor-decal: flat in both projections, not captured |
| `sofa_cozy` | turnaround | 32×16 on 2×1 | reads |
| `tent_camping` | card | 32×35 on 2×2 | reads |
| `wardrobe_closet` | box | 32×40 on 2×1 | reads; **renderer**: the box back panel shows through the front's clear margins (§4) |
| `beach_ball` | card | 16×16 on 1×1 | reads |
| `beach_lifebuoy` | wall-decal | 16×18 on 1×1 | wall-decal: flat in both projections, not captured |
| `beach_sandcastle` | card | 16×20 on 1×1 | reads |
| `beach_shell_lamp` | card | 16×24 on 1×1 | reads |
| `beach_surfboard` | card | 16×28 on 1×1 | reads |
| `beach_tiki_torch` | card | 16×28 on 1×1 | reads |
| `cafe_bread_basket` | card | 16×16 on 1×1 | reads |
| `cafe_cake_stand` | card | 16×20 on 1×1 | reads |
| `cafe_coffee_machine` | card | 16×24 on 1×1 | **batch #14**: front, then card `Cafe_Coffee_Machine_Front.None`. corner-on: drawn at 45 degrees on its host |
| `cafe_cup_stack` | card | 16×16 on 1×1 | reads |
| `cafe_herb_pot` | card | 16×24 on 1×1 | reads |
| `cafe_menu_board` | card | 16×27 on 1×1 | reads |
| `cottage_acorn_lamp` | card | 16×20 on 1×1 | reads |
| `cottage_birdhouse` | card | 16×24 on 1×1 | **batch #13**: front, then card `Cottage_Birdhouse_Front.None`. corner-on: the roof and box are turned 45 degrees |
| `cottage_fern` | card | 19×28 on 1×1 | reads |
| `cottage_honey_pot` | card | 16×20 on 1×1 | reads |
| `cottage_log_stool` | card | 19×22 on 1×1 | reads |
| `cottage_mushroom_stool` | card | 16×20 on 1×1 | reads |
| `craft_barrel_of_wood` | card | 16×24 on 1×1 | reads |
| `crystal_cluster` | card | 16×22 on 1×1 | reads |
| `crystal_geode` | card | 16×14 on 1×1 | reads |
| `crystal_glow_shroom` | card | 16×18 on 1×1 | reads |
| `crystal_lamp` | card | 16×16 on 1×1 | reads |
| `crystal_stool` | card | 16×20 on 1×1 | reads |
| `crystal_vase` | card | 16×20 on 1×1 | reads |
| `explorer_bag` | wall-decal | 16×26 on 1×1 | wall-decal: flat in both projections, not captured |
| `explorer_compass` | card | 16×24 on 1×1 | reads |
| `explorer_globe` | card | 16×22 on 1×1 | watch: stand drawn slightly turned |
| `explorer_map` | wall-decal | 16×16 on 1×1 | wall-decal: flat in both projections, not captured |
| `explorer_poster` | wall-decal | 16×20 on 1×1 | wall-decal: flat in both projections, not captured |
| `explorer_scrolls` | card | 16×20 on 1×1 | reads |
| `extra_armchair_leather` | turnaround | 16×18 on 1×1 | reads |
| `extra_bookcase_tall` | card | 16×20 on 1×1 | box candidate, later: no top face |
| `extra_crates` | card | 16×16 on 1×1 | **batch #7**: front, then box `Extra_Crates_Front.None`. two crates stacked and turned corner-on; no front edge |
| `extra_desk_writing` | box | 16×18 on 1×1 | reads; **renderer**: the box back panel shows through the front's clear margins (§4) |
| `extra_dresser_small` | card | 16×18 on 1×1 | **batch #19 (rider)**: front, then box `Extra_Dresser_Small_Front.None`. reads as a card; a box candidate whose top edge is olive, not the outline ink (BOX_CUT_REJECTED) |
| `extra_fireplace_small` | card | 16×18 on 1×1 | **batch #18 (rider)**: front, then box `Extra_Fireplace_Small_Front.None`. reads as a card; a box candidate whose mantel edge a vase breaks (BOX_CUT_REJECTED) |
| `extra_fireplace_tools` | card | 16×24 on 1×1 | reads |
| `extra_globe_blue` | card | 16×22 on 1×1 | reads |
| `extra_grandfather_clock` | card | 16×26 on 1×1 | reads |
| `extra_grandfather_clock_2` | card | 16×20 on 1×1 | reads |
| `extra_mirror_gold` | wall-decal | 16×20 on 1×1 | wall-decal: flat in both projections, not captured |
| `extra_rug_rolled` | card | 16×16 on 1×1 | **batch #15**: front, then card `Extra_Rug_Rolled_Front.None`. corner-on: the roll lies diagonally with its flat end turned towards the viewer |
| `extra_side_table_lamp` | card | 16×24 on 1×1 | reads |
| `extra_succulent` | card | 16×20 on 1×1 | reads |
| `extra_teapot` | card | 16×14 on 1×1 | reads |
| `extra_wardrobe_small` | card | 16×20 on 1×1 | box candidate, later: the cut is the plinth |
| `festival_daruma` | card | 16×18 on 1×1 | reads |
| `festival_drum` | card | 16×20 on 1×1 | reads |
| `festival_fan` | wall-decal | 16×12 on 1×1 | wall-decal: flat in both projections, not captured |
| `festival_koi_flag` | card | 16×18 on 1×1 | reads |
| `festival_lantern_stand` | card | 16×24 on 1×1 | reads |
| `festival_wind_chime` | wall-decal | 16×24 on 1×1 | wall-decal: flat in both projections, not captured |
| `garden_beehive` | card | 16×20 on 1×1 | **batch #12**: front, then card `Garden_Beehive_Front.None`. corner-on: two side faces and a pitched lid seen at 45 degrees |
| `garden_bird_bath` | card | 16×20 on 1×1 | reads |
| `garden_lantern_post` | card | 16×26 on 1×1 | reads |
| `garden_scarecrow` | card | 16×20 on 1×1 | reads |
| `garden_sunflower` | card | 16×24 on 1×1 | reads |
| `garden_wheelbarrow` | card | 20×19 on 1×1 | watch: a 2026-10-06 _Front redraw that still reads side-on (a wheelbarrow is) |
| `music_drum` | card | 16×24 on 1×1 | reads |
| `music_gramophone` | card | 16×20 on 1×1 | reads |
| `music_guitar` | card | 16×26 on 1×1 | reads |
| `music_harp` | card | 16×24 on 1×1 | reads |
| `music_stand` | card | 16×22 on 1×1 | reads |
| `music_violin` | card | 16×24 on 1×1 | reads |
| `pokeball_bin` | card | 16×22 on 1×1 | reads |
| `pokeball_clock` | wall-decal | 16×14 on 1×1 | wall-decal: flat in both projections, not captured |
| `pokeball_cushion` | floor-decal | 16×14 on 1×1 | floor-decal: flat in both projections, not captured |
| `pokeball_lamp` | card | 16×22 on 1×1 | reads |
| `pokeball_shelf` | box | 19×23 on 1×1 | reads; **renderer**: the box back panel shows through the front's clear margins (§4) |
| `pokeball_stool` | card | 16×18 on 1×1 | reads |
| `spooky_candelabra` | card | 16×22 on 1×1 | reads |
| `spooky_cauldron` | card | 16×18 on 1×1 | reads |
| `spooky_crystal_ball` | card | 16×20 on 1×1 | reads |
| `spooky_ghost_lamp` | card | 16×24 on 1×1 | reads |
| `spooky_gravestone` | card | 16×18 on 1×1 | reads |
| `spooky_pumpkin` | card | 16×16 on 1×1 | reads |
| `tech_console` | card | 16×16 on 1×1 | reads |
| `tech_lava_lamp` | card | 16×24 on 1×1 | reads |
| `tech_pc` | card | 16×18 on 1×1 | reads |
| `tech_radio` | card | 19×17 on 1×1 | reads |
| `tech_speaker` | card | 16×24 on 1×1 | **batch #10**: front, then card `Tech_Speaker_Front.None`. corner-on: the cabinet's side panel shows |
| `tech_tv` | card | 17×22 on 1×1 | reads |
| `toys_ball_pit` | card | 20×19 on 1×1 | reads |
| `toys_blocks` | card | 16×20 on 1×1 | reads |
| `toys_kite` | card | 16×22 on 1×1 | reads |
| `toys_plush` | card | 16×16 on 1×1 | reads |
| `toys_rocking_horse` | turnaround | 16×16 on 1×1 | reads |
| `toys_train` | card | 16×24 on 1×1 | reads |
| `wall_calendar` | wall-decal | 16×18 on 1×1 | wall-decal: flat in both projections, not captured |
| `wall_guild_tapestry` | wall-decal | 16×18 on 1×1 | wall-decal: flat in both projections, not captured |
| `wall_mirror` | wall-decal | 16×22 on 1×1 | wall-decal: flat in both projections, not captured |
| `wall_plant_shelf` | wall-decal | 16×14 on 1×1 | wall-decal: flat in both projections, not captured |
| `wall_star_chart` | wall-decal | 16×18 on 1×1 | wall-decal: flat in both projections, not captured |
| `wall_wreath` | wall-decal | 16×18 on 1×1 | wall-decal: flat in both projections, not captured |
| `winter_candy_cane` | card | 16×22 on 1×1 | reads |
| `winter_cocoa` | card | 16×18 on 1×1 | reads |
| `winter_pine` | card | 16×24 on 1×1 | reads |
| `winter_present` | card | 16×18 on 1×1 | **batch #8**: front, then box `Winter_Present_Front.None`. corner-on: two side faces under the bow |
| `winter_snowman` | card | 16×16 on 1×1 | reads |
| `winter_stocking` | wall-decal | 16×24 on 1×1 | wall-decal: flat in both projections, not captured |
| `doll_bulbasaur` | card | 16×18 on 1×1 | reads |
| `doll_charmander` | card | 16×20 on 1×1 | reads |
| `doll_squirtle` | card | 16×18 on 1×1 | reads |
| `doll_eevee` | card | 16×20 on 1×1 | reads |
| `doll_jigglypuff` | card | 16×18 on 1×1 | reads |
| `doll_togepi` | card | 16×18 on 1×1 | reads |
| `doll_psyduck` | card | 16×22 on 1×1 | reads |
| `doll_mudkip` | card | 16×18 on 1×1 | reads |
| `bath_sink` | card | 16×20 on 1×1 | **batch #17 (rider)**: front, then box `Bath_Sink_Front.None`. reads as a card; a box candidate whose rim line is broken (BOX_CUT_REJECTED) |
| `bath_towel_rack` | wall-decal | 16×12 on 1×1 | wall-decal: flat in both projections, not captured |
| `bath_rubber_duck` | card | 16×16 on 1×1 | reads |
| `bath_toilet` | turnaround | 16×22 on 1×1 | reads |
| `kitchen_stove_small` | card | 16×22 on 1×1 | box candidate, later: the cut is the stovepipe |
| `kitchen_microwave` | card | 16×20 on 1×1 | **batch #9**: front, then box `Kitchen_Microwave_Front.None`. corner-on, two boxes with no line across both |
| `kitchen_fridge` | card | 16×37 on 1×1 | box candidate, later: no top face |
| `snorlax_beanbag` | turnaround | 32×30 on 2×1 | reads |
| `pool_table` | box | 32×20 on 2×1 | reads |
| `bed_canopy` | turnaround | 32×55 on 2×2 | reads |
| `crafting_table` | box | 32×18 on 2×1 | reads; **renderer**: the box back panel shows through the front's clear margins (§4) |
| `anvil` | turnaround | 16×18 on 1×1 | reads |
| `spinning_wheel` | turnaround | 16×18 on 1×1 | reads |
| `loom` | turnaround | 32×33 on 2×1 | reads |
| `sewing_machine` | turnaround | 16×22 on 1×1 | reads |
| `potters_wheel` | turnaround | 16×18 on 1×1 | reads |
| `tool_rack` | wall-decal | 16×16 on 1×1 | wall-decal: flat in both projections, not captured |
| `rustic_stool` | card | 16×18 on 1×1 | reads |
| `plank_shelf` | box | 16×24 on 1×1 | reads; **renderer**: the box back panel shows through the front's clear margins (§4) |
| `plank_table` | card | 32×26 on 2×1 | **batch #5**: front, then box `Crafted_Plank_Table_Front.None`. a card whose plank top stands on end like a sign; the top's front edge has a 7 px gap (BOX_CUT_REJECTED) |
| `woven_basket` | card | 16×16 on 1×1 | reads |
| `twig_wreath` | wall-decal | 16×16 on 1×1 | wall-decal: flat in both projections, not captured |
| `fiber_mat` | floor-decal | 16×10 on 1×1 | floor-decal: flat in both projections, not captured |
| `iron_lantern` | card | 16×24 on 1×1 | reads |
| `glass_lamp` | card | 16×20 on 1×1 | reads |
| `clay_vase` | card | 16×20 on 1×1 | reads |
| `clay_planter` | card | 16×18 on 1×1 | reads |
| `yarn_cushion` | floor-decal | 16×14 on 1×1 | floor-decal: flat in both projections, not captured |
| `patchwork_quilt_bed` | turnaround | 32×22 on 2×1 | reads |
| `cloth_banner` | wall-decal | 16×18 on 1×1 | wall-decal: flat in both projections, not captured |

## 2026-10-16: two held pieces accepted (operator)

Owner: "keep trying". No new generations were spent.

- **`dining_table`** → `Dining_Table_V2.None`, a box (`boxTop: 10`, rotations 4).
  Every candidate let the runner hang over the front and filled under 90% of the
  width. Candidate 00 was hand-edited
  (`candidates/Dining_Table_V2.None/00-edited.png`): the runner now ends on the top
  under a darker hem, the apron behind it is repainted from plain wood on each
  side, and five plain-wood columns are duplicated so the table fills 44 of 48 px.
  `scoreFrontCandidate` passes with no findings: fill 0.92, base 0.91, cut 10,
  stretch 1.6. `audit:furniture-projection` measures the same cut.
- **`winter_present`** → `Winter_Present_Front.None`, a **card**. Candidate 00 is
  front-on; as a box its only cut was the base line, which flattened the bow. As
  a card it passes the scorer (fill 0.96) and stands upright at every pitch.
- Stage, Plan and both peeks for each are in `acceptance/after/`. They are
  captured on an e2e build against the live CDN, with the objects manifest at
  403 entries (the live 401 plus these two; nothing else touched).
- Still held: `aquarium`, `trophy_shelf`, `desk_study`. They read acceptably as
  they are (they were riders in the batch).

## 2026-10-19: the last three accepted (operator), all 22 done

Owner: "pmd art, you can continue it". No new generations were spent, so the
furniture allocation stays at 141 of 250. The operator hand-edited one
candidate per piece, as was done for the dining table. Each edit duplicates
plain single columns, so the piece fills 44 of its 48 px, and leaves the
raised parts untouched. The three sheets were uploaded under new keys
(3 PNG, 3 atlas JSON, `objects/manifest.json` going from 403 to 406 entries,
no existing entry changed):

| Row | Sheet (was) | Candidate | 3D | `scoreFrontCandidate` |
|---|---|---|---|---|
| `desk_study` | `Desk_Study_Front.None` (`Desk_Study.None`) | `07-edited.png`: desktop widened at the plain columns right of the book, base at the knee-hole and drawer; book, lamp and pedestal intact | box, `boxTop: 7.5`, rotations 1 → 4 | fill 0.92, base 0.95, stretch 2.13 |
| `trophy_shelf` | `Shelf_Trophy_Front.None` (`Shelf_Trophy.None`) | `04-edited.png`: top widened between the trophies, cabinet 8 px wider at each door | box, `boxTop: 12`, rotations 2 → 4 | fill 0.92, base 0.95, stretch 1.33 |
| `aquarium` | `Aquarium_Front.None` (`Aquarium.None`) | `01-edited.png`: single columns repeated through the water and once per door and side stile | box, `boxTop: 16.5`, rotations 2 → 4 | fill 0.92, base 0.91, stretch 0.97 |

- The candidates are the live PNGs, byte for byte (SHA-256 in
  `shortlist.json`), under `candidates/<sheet>/NN-edited.png`.
  `audit:furniture-projection` against the live CDN measures the same three
  cuts and flags none. The three rows leave `BOX_CUT_REJECTED`, and their pixels
  join `furniture-box-cuts.json`, where `projection-audit.spec.ts` holds each
  cut. Both 2×1 pieces that turned (aquarium, trophy shelf) also clear rule
  (e) now: the audit counts 249 ok and 10 new-art, where it counted 247 and 12.
- Stage, Plan and both peeks for each are in `acceptance/after/`. They were
  captured on an e2e build against the live CDN.
- What a reviewer sees there, as measured. The box cut puts each piece's raised
  part on its top face:
  - the desk's lamp lies on the dark desktop, and the book stays on the front;
  - the trophies lie on the shelf top, and the rosette hangs over the front edge;
  - the whole tank is the aquarium's top, seen from above, standing on its
    cabinet front.

  This is the trade the 2026-10-07 contact sheet refused for the original
  sheets. The operator accepted it for these redraws, which fill the box and
  stand on a whole front edge.
- The objects manifest fixture is now the live manifest, which also carries the
  house lane's `House_Normal_V2` day and night sheets (accepted 2026-10-15).
  Those are door and flicker atlases, three rows by four columns, which the house
  renderer reads through `HouseDef.visual`. So `animated-objects.config.spec.ts`
  exempts them from the animated-strip check, the way it exempts turnarounds.

With these, all 22 pieces of the batch ship their redraw. The renderer plan in
`held-furniture-renderer-plan.md` (`records/archive/handoffs/held-furniture-renderer-plan.md`)
now has no live piece waiting on it.
