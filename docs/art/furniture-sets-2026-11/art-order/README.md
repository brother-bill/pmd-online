# Art order: the five approved furniture sets, 2026-11

Part 4 of #4820. It lists exactly which pieces each approved set still needs,
and the brief for each one, read off the approved proposal
([`../README.md`](../README.md), "Part 3", approved 2026-11-24) and the
palette as code (`src/app/shared/config/furniture-palette.config.ts`:
`FURNITURE_PALETTE`, `FURNITURE_FAMILY_MATERIALS`, `ROOM_SET_LOOK`). It is on
paper only: no row, model or sheet changes here.

One JSON per set holds every field; the tables below are its summary.

| File | Set | Room |
|---|---|---|
| [`burrow.json`](burrow.json) | Snug Burrow | bedroom |
| [`hearth.json`](hearth.json) | Hearthside Kitchen | kitchen |
| [`chart.json`](chart.json) | Chartroom Study | study |
| [`brook.json`](brook.json) | Brookstone Washroom | bathroom |
| [`ember.json`](ember.json) | Emberglow Parlor | living room |

The proposal's 106 pieces are **51 NEW rows to make** and **55 existing
rows that join as they are or after the remap**. The existing rows need no
new piece, so nothing is made twice. Two of them (`wardrobe_closet`,
`kotatsu`) need a re-texture of their shipped model, which is the
operator's, and is listed with them, not as a new piece.

None of the 51 ids is in `FURNITURE_REGISTRY` or `MODEL_REGISTRY` today, no
two are the same, and on 2026-11-24 all 51 sheet keys and the desktop tiers
of all 45 models answered 404 on the asset CDN.

## Totals

| Set | Pieces | Existing, as is | Existing, after the remap | Existing, after a re-texture | NEW | NEW models (of them `--small`) | NEW flat (2D only) | NEW 2D sheets | Tripo credits, first pass | Complete with |
|---|---|---|---|---|---|---|---|---|---|---|
| Snug Burrow | 22 | 4 | 7 | 1 | 10 | 9 (6) | 1 | 10 | 315 | 15 of 22 |
| Hearthside Kitchen | 22 | 3 | 5 | 0 | 14 | 13 (8) | 1 | 14 | 455 | 15 of 22 |
| Chartroom Study | 20 | 4 | 8 | 0 | 8 | 7 (5) | 1 | 8 | 245 | 14 of 20 |
| Brookstone Washroom | 20 | 6 | 4 | 0 | 10 | 8 (5) | 2 | 10 | 280 | 14 of 20 |
| Emberglow Parlor | 22 | 6 | 6 | 1 | 9 | 8 (6) | 1 | 9 | 280 | 15 of 22 |
| **All five** | **106** | **23** | **30** | **2** | **51** | **45 (30)** | **6** | **51** | **1,575** | |

"Tripo credits, first pass" is 35 a model (a 5-credit redraw and a 30-credit
`image_to_3d`, what each of the room's furniture models of 2026-11-04 cost:
`bed`, `table`, `chair_wood` in `public/asset-attribution/manual.json`). A
regeneration costs the same again. PixelLab's cost for the 51 sheets is not
estimated here.

## What a NEW piece's entry holds

Each `newPieces` entry of a set's JSON has:

- `id` (the set's prefix), `label`, `group`, `n` (its number on the set
  board, `../set-<set>.png`);
- `layer`, `footprint` (cells), `rotations`;
- `heightGuide`: the art box in px (`artPx`, 16 px to a cell) and its height
  in cells, then the line it must meet (`line`), a wall piece's depth
  (`depthCells`) or a cushion's model cap (`modelCapCells`);
- `look`, `sourceAndPrice`: the proposal's words, copied;
- `draw3d`: `model` (its own model), `flat` (its picture flat on the floor),
  `thin` or `framed` (its picture on a panel against the wall);
- `model`: the brief for a `model` piece (null for a flat one). It has the
  palette entries it uses, the Tripo prompt, the Tripo settings, the derive
  command, the registry row and the credit row's path. A rug or wall piece's
  model also gets its `FLAT_FURNITURE_3D` entry (`flatTable`), and a rug's
  its height cap (`heightCap`);
- `flatTable`, for a flat piece: its `FLAT_FURNITURE_3D` entry;
- `sheet2d`: the `objects/` sheet. It has the key, the source px and the
  display art box, the method, the reference and style reference, the hexes
  to lock the palette to, when to make it, and a one-line description;
- `glow`, where the piece lights at dusk.

## The model rules (every NEW model)

The art bar of [`../../flat-pieces-3d/README.md`](../../flat-pieces-3d/README.md)
("The art bar"), for every one of the 45:

- **One coherent object.** One model, made and textured as one thing, never
  parts assembled from other models.
- **Renders smooth.** Linear filtering and normal shading; no pixel-art
  textures, no nearest-filtered look.
- **Front faces +Z**, where the camera looks from. The room's first Tripo
  furniture (2026-11-04) came out facing +X and is turned in code
  (`HOME_3D_MODEL_FRONT_YAW`); a new piece is not added there. If Tripo
  turns it, bake the yaw into the master's root node before deriving, as
  `house_tent_mudkip` was.
- **Base at y = 0 and centered.** The lowest point is y = 0, centered on
  the origin in X and Z.
- **Fills its footprint, and no more.** The room scales a model uniformly
  until it fills its footprint, so the model has the footprint's shape seen
  from above: a 2×1 piece is twice as wide (X) as it is deep (Z), and a 1×1
  is square. Every prompt says so where it matters.
- **Height.** No taller than its art box (`heightGuide.cellsTall`; the fit
  allows 1.15 times that, `FURNITURE_3D_FIT.heightAllowance`). The box
  includes the top the 2D picture shows, so the object itself stands a little
  lower. Where a piece meets a line, the line wins:
  - **the counter line** is 1.0 cell (`kitchen_counter`'s
    `FURNITURE_3D_HEIGHTS.topCells`) for every Hearthside base module;
  - **a table top** is 0.85 cells (`tableTopCells`);
  - **a matched width** is the other piece's footprint, whether a bed, a
    stove, a fireplace, a tub or a keyboard.
- **Wall pieces: the back is flat on the wall.** One flat face in the X–Y
  plane, nothing behind it, the piece standing out toward +Z. A bracket, a
  hook or a rail is part of the model. Depth is shallow, well under a cell
  (`heightGuide.depthCells`).
- **Surface pieces** stand on a host's top, small on their own cell: model
  the object at its real proportions and the fit holds it to its art box.
- **Rug-layer cushions** (`burrow_floor_cushion`, `ember_floor_cushion`)
  are held to 0.25 cells like `cushion`, not to their picture, because a flat
  row's picture is as deep as it is tall.
- **The palette, by hex.** Every wood, fabric, metal and stone part is the
  palette entry its prompt names, and only entries the set's rule allows
  (`FURNITURE_FAMILY_MATERIALS[<set>]`; the generator of these files refused
  any other). A NEW model should come out as `keep` in the next material
  audit: each such cluster within ΔE 10 of its entry. Exempt colors (rule 5)
  stay what they are: food, glass and glow, the picture in a frame, a
  flame.
- **No baked light.** Tripo's delight is on. A lamp's shade, a lantern's
  glass, a flame or a firebox door is painted plain; the row's `emissive`
  lights it at dusk (`glow` says which).
- **The set's own look** (each set's `fitsTogether`): Snug Burrow's arch tops
  and one brass knob, Hearthside's one counter line, Chartroom's brass
  corner caps, Brookstone's pine slats over stone feet, and Emberglow's
  tufted Berry Red with brass studs.

## The Tripo recipe

As the room's furniture was made on 2026-11-04 (the `table` and
`chair_wood` credit rows):

1. **Redraw:** `image_to_image` with `seedream_v5`, the piece's
   `model.tripoPrompt` as the text, and the approved bed redraw
   (`bd616dc0-1f2a-4f48-ae47-5c042626c643`) as the style anchor. The piece
   cropped from its set board may be the input image; the prompt alone is
   enough. 5 credits.
2. **Model:** `image_to_3d` v3.1, `face_limit` 12000 (10000 for a one-cell
   piece), geometry standard, texture v3.5 standard, delight on, PBR off.
   30 credits.
3. **Look:** a set's models go to the owner as one contact sheet, beside the
   set's board, before any upload.

Each prompt is the piece itself (shape, parts, the palette entries by name
and hex), then one shared style line (storybook furniture, soft rounded
hand-made shapes, matte, smooth hand-painted texture, one object, front to
the viewer, plain white background, no cast shadows or baked highlights, no
text, logos, characters, brand or franchise designs). A wall piece adds a
flat back and shallow depth.

## The 2D sheet (every NEW row)

Every NEW row needs its `objects/` sheet, model or not. The 2D room draws it,
the bag and the Wares counter show it, and a row's `baseTexture` names it.
The proposal approved PixelLab for the 2D pass and 3D before 2D, so:

- **Key and size:** `objects/<Set>_<Piece>.None.png`. `sourcePx` is the
  sheet's px, `art` the display box the row declares, and
  `art = sourcePx × 2/3` to the nearest px, the rule of
  `../../new-furniture-2026-10-04.json` and the front redraws. A 21 px art
  height is a 32 px source, as `kitchen_counter`'s.
- **Method: PixelLab.** Style reference `sheet2d.styleRef` (an existing
  sheet of the set, or the nearest kind of piece), with the palette locked to
  `sheet2d.paletteLock`.
  - **A model piece's sheet is made after its model is approved,** with a
    front three-quarter render of that model, at the 2D room's angle, as
    PixelLab's reference image, so the picture and the model agree. 3D comes
    first, and the 2D picture follows it, never the other way around.
  - **A flat piece's sheet is made in the 3D pass,** because that picture
    IS its 3D art. Its reference is its crop from the set board.
- **Drawing:** front-on, like the `_Front` redraws (doc 56). A standing
  piece's contact line is on the frame's bottom edge with no padding under it
  (the projection audit then confirms `feet`, never a guess). A wall piece is
  a straight front view with no floor shadow. A rug is seen straight from
  above, filling its cells.
- **Turned views are not in this order.** A rotations-2 or -4 row's 2D
  turnaround sheet (`Turn4_<id>`) comes with the later 2D pass. Until then
  the 2D room draws the front art at every turn, as the 29 rotations-4 rows
  without a turnaround sheet do today.

## Shipping a NEW piece

**Its model** (the 45 with `draw3d: "model"`):

1. Master from Tripo (above), its yaw baked to +Z if it needs one.
2. `pnpm run models:tiers derive <master.glb> <id> --textures webp` from
   `apps/pmd-online`, with `--small` for a one-cell piece
   (`model.derive` spells out each). WebP is what every room model shipped
   with so far. The tiers land in the staging folder.
3. The owner's look (the set's contact sheet).
4. Upload: the operator's step, in the private asset-publishing runbook.
5. The registry: `'<id>': roomShipped('<id>')` in `MODEL_REGISTRY`
   (`model.registryRow`). It enters as `placeholder('<id>')` if the furniture
   row lands before the model. A rug or wall piece's model also gets its
   `FLAT_FURNITURE_3D` entry, `ownModel('<id>')` (`model.flatTable`), and a
   cushion its `FURNITURE_3D_HEIGHTS.flatModelCells` cap (`model.heightCap`).
6. The credit row in `public/asset-attribution/manual.json`
   (`model-registry.spec.ts` refuses a shipped row without it), as below.
7. `pnpm run measure:furniture-models -- --write`, so the bounds table holds
   the new file.

The credit row, one a model, with the run's own task ids, counts and the
desktop tier's hash:

```json
{
  "path": "models/<id>.glb",
  "kind": "model",
  "contributors": [],
  "missingRoles": ["modeler"],
  "provenance": "Made for this project by the operator on <date> with Tripo3D (the <set name> furniture set, docs/art/furniture-sets-2026-11/art-order/<set>.json): the piece's art-order prompt drawn with image_to_image (seedream_v5, the approved bed redraw bd616dc0-1f2a-4f48-ae47-5c042626c643 as the style anchor; redraw task <task id>, 5 credits), then image_to_3d v3.1 (master task <task id>; face_limit <n>, geometry standard, texture v3.5 standard, delight on, PBR off; 30 credits; master <n> triangles). <Its yaw fix, if any.> Tiers derived with `pnpm run models:tiers derive <master> <id> [--small] --textures webp`. The pixels and mesh are generator output; Tripo's terms give the output to the paying maker. Shipped as three tiers beside this path (models/<id>.phone|desktop|high.glb: <triangles per tier>, 512/1024/2048 WebP textures, meshopt-simplified with gltf-transform, not Draco-compressed); sha256 is the desktop tier's.",
  "sha256": "<the desktop tier's sha256>"
}
```

**Its 2D sheet** (all 51):

1. PixelLab, as above. Upload to `objects/` (the operator's step).
2. The furniture row names it as its `baseTexture`, with the `art` box, and
   `pnpm run audit:furniture-projection` gives its `feet`.
3. One credit row per batch in `docs/asset-attribution.md`'s generated-art
   table, as "2026-10-04 furniture collection" has: PixelLab, the batch date,
   the count, the style references, and this folder as the record.

**A flat piece** (the 6 with no model) ships with its sheet and its
`FLAT_FURNITURE_3D` entry (`flatTable`: `FLAT`, `THIN` or `FRAMED`), which
`flat-furniture-3d.config.spec.ts` requires of every floor, rug and wall row.

**A table at the counter line:** `hearth_work_table` needs a
`FURNITURE_3D_HEIGHTS.topCells` row of 1, because its id says "table" and
the rule holds it to 0.85 otherwise. The other three base modules
(`hearth_sink`, `hearth_counter_drawers`, `hearth_counter_corner`) stand by
their models' proportions, and a `topCells` row of 1 for each would hold them
to the line whatever the master's.

## Existing pieces: what they need

All 55 have their art. Each joins its set as one of these:

- **As is** (23): no art work. Nine of them are standing pieces whose
  shipped model already fits the palette (`keep` in the audit). Fourteen are
  2D rows (rugs, a mat, pictures, maps, a window, mirrors, a clock, a towel
  rack, a wreath) that 3D draws from their picture. Any recolor of those is the later 2D palette pass, on the
  same key, never a new piece.
- **After the remap** (30): no new art. The run-time remap table moves the
  clusters each row's `change` names to the palette entry. That is the remap
  ticket's work.
- **After a re-texture** (2): `wardrobe_closet` (Snug Burrow) and `kotatsu`
  (Emberglow Parlor). The operator re-textures the shipped model in Tripo
  (the proposal's fate table says why a remap cannot), keeping its id and
  slot, then derives its tiers again under the same id, uploads them,
  updates its credit row's provenance and `sha256`, and runs
  `pnpm run measure:furniture-models -- --write`.

Every existing row's 2D sheet follows the palette in the later 2D pass
(owner, 2026-11-24), which is not part of this order.
`extra_armchair_leather`'s render is cloth, not leather (the proposal's
finding). Its label or its model should change to agree, which is a naming
call for its set's ticket, not art.

## The sets

Each set's NEW table: the height guide is the art box and its height in cells, then a wall piece's depth, a cushion's model cap, or the top a counter or table is held to. "Derive" is `--small` for a one-cell model, "full" for a larger one and "—" for a flat piece. The existing table says what each row needs, which for most of them is nothing new.

### Snug Burrow (`burrow_`): bedroom

[`burrow.json`](burrow.json) · board [`../set-burrow.png`](../set-burrow.png) · 10 NEW (9 models, 1 flat), 12 existing · complete with 15 of 22

- **Materials:** Orchard Oak `#a56240`, Village Linen `#f4e3d0`, Lake Blue `#457bbc`, Lantern Brass `#ebb061`.
- **How it fits together:** rounded "burrow arch" tops on every case piece, Lake Blue quilting with Village Linen piping, and one brass knob style. The bed, its two nightstands and the foot bench share the bed frame's 14 px rail height, so they read as one bed wall; the headboard shelf hangs at the headboard's top line.
- **`RoomEffects`:** `{ mood: 'restful', light: 'moonlit' }`: the residents doze where they stand, under a cool moonlit tint.

#### Snug Burrow: NEW (10)

| # | Id | Layer | Footprint | Rotations | Height guide | 3D | Derive | 2D sheet (source → art px) |
|---|---|---|---|---|---|---|---|---|
| 2 | `burrow_nightstand` | object | 1×1 | 4 | 16×18 px, ≈1.1 cells | model | `--small` | `Burrow_Nightstand.None` 24×27 → 16×18 |
| 3 | `burrow_bed_bench` | object | 2×1 | 4 | 32×14 px, ≈0.9 cells | model | full | `Burrow_Bed_Bench.None` 48×21 → 32×14 |
| 4 | `burrow_headboard_shelf` | wall | 2×1 | 1 | 32×12 px, ≈0.8 cells; ≈0.35 deep | model | full | `Burrow_Headboard_Shelf.None` 48×18 → 32×12 |
| 8 | `burrow_peg_rail` | wall | 2×1 | 1 | 32×12 px, ≈0.8 cells; ≈0.3 deep | model | full | `Burrow_Peg_Rail.None` 48×18 → 32×12 |
| 11 | `burrow_chair` | object | 1×1 | 4 | 16×22 px, ≈1.4 cells | model | `--small` | `Burrow_Chair.None` 24×33 → 16×22 |
| 12 | `burrow_floor_cushion` | rug | 1×1 | 1 | 16×8 px, ≈0.5 cells; model ≤ 0.25 | model | `--small` | `Burrow_Floor_Cushion.None` 24×12 → 16×8 |
| 14 | `burrow_wall_sconce` | wall | 1×1 | 1 | 16×16 px, ≈1.0 cells; ≈0.4 deep | model | `--small` | `Burrow_Wall_Sconce.None` 24×24 → 16×16 |
| 17 | `burrow_curtains` | wall | 2×1 | 1 | 32×26 px, ≈1.6 cells | wall panel, thin | — | `Burrow_Curtains.None` 48×39 → 32×26 |
| 19 | `burrow_bedside_clock` | surface | 1×1 | 1 | 16×10 px, ≈0.6 cells | model | `--small` | `Burrow_Bedside_Clock.None` 24×15 → 16×10 |
| 20 | `burrow_book_stack` | surface | 1×1 | 1 | 16×10 px, ≈0.6 cells | model | `--small` | `Burrow_Book_Stack.None` 24×15 → 16×10 |

#### Snug Burrow: existing (12)

| # | Row | Joins | Art work | The change |
|---|---|---|---|---|
| 1 | `bed_double` | after the remap | none (run-time remap) | frame #794031 → Orchard Oak; the blanket is already Lake Blue (its source) |
| 5 | `wardrobe_closet` | after the re-texture | operator re-texture of the shipped model | re-texture: pink-cast grain (#d6967f) baked into the panels → Orchard Oak |
| 6 | `dresser` | after the remap | none (run-time remap) | body #9b5637 and #793e27 → Orchard Oak; handles → Lantern Brass |
| 7 | `bookshelf` | after the remap | none (run-time remap) | #a05124 (80%) → Orchard Oak; the book spines stay |
| 9 | `chair_soft` | after the remap | none (run-time remap) | upholstery #876797 (purple) → Lake Blue; legs #714430 → Orchard Oak |
| 10 | `table` | after the remap | none (run-time remap) | one cluster, #b1460f (100%) → Orchard Oak |
| 13 | `lamp` | after the remap | none (run-time remap) | base #b75012 → Orchard Oak; shade #fedf93 → Village Linen |
| 15 | `rug_round` | as is (2D row) | none (3D draws its picture) | 2D rug, no 3D model; as is |
| 16 | `window` | as is (2D row) | none (3D draws its picture) | 2D wall row, no 3D model; as is |
| 18 | `painting_small` | as is (2D row) | none (3D draws its picture) | 2D wall row, no 3D model; as is |
| 21 | `bouquet_vase` | as is | none | as is: flowers |
| 22 | `plant_tall` | after the remap | none (run-time remap) | pot #774529 → Terracotta; leaves stay |

### Hearthside Kitchen (`hearth_`): kitchen

[`hearth.json`](hearth.json) · board [`../set-hearth.png`](../set-hearth.png) · 14 NEW (13 models, 1 flat), 8 existing · complete with 15 of 22

- **Materials:** Orchard Oak `#a56240`, Honey Pine `#d49d66`, Kettle Black `#2c2829`, Enamel White `#f0eeec`, River Stone `#857d77`, Lantern Brass `#ebb061`, Meadow Green `#3f6548`.
- **How it fits together:** one counter run: every base module (counter, sink, drawers, corner, work table) is 21 px tall with a River Stone top on the same line, so any order of them reads as one counter; the wall cabinet and pot rack hang on one line above it; Meadow Green gingham behind every glass and under every sink.
- **`RoomEffects`:** `{ light: 'dawn', mood: 'cosy' }`: a warm morning tint, and the residents settle and linger.

#### Hearthside Kitchen: NEW (14)

| # | Id | Layer | Footprint | Rotations | Height guide | 3D | Derive | 2D sheet (source → art px) |
|---|---|---|---|---|---|---|---|---|
| 2 | `hearth_chimney_hood` | wall | 2×1 | 1 | 32×34 px, ≈2.1 cells; ≈0.6 deep | model | full | `Hearth_Chimney_Hood.None` 48×51 → 32×34 |
| 5 | `hearth_sink` | object | 2×1 | 4 | 32×24 px, ≈1.5 cells; top 1.0 | model | full | `Hearth_Sink.None` 48×36 → 32×24 |
| 6 | `hearth_counter_drawers` | object | 1×1 | 4 | 16×21 px, ≈1.3 cells; top 1.0 | model | `--small` | `Hearth_Counter_Drawers.None` 24×32 → 16×21 |
| 7 | `hearth_counter_corner` | object | 1×1 | 4 | 16×21 px, ≈1.3 cells; top 1.0 | model | `--small` | `Hearth_Counter_Corner.None` 24×32 → 16×21 |
| 8 | `hearth_work_table` | object | 2×1 | 4 | 32×21 px, ≈1.3 cells; top 1.0 | model | full | `Hearth_Work_Table.None` 48×32 → 32×21 |
| 10 | `hearth_cupboard` | object | 1×1 | 4 | 16×34 px, ≈2.1 cells | model | `--small` | `Hearth_Cupboard.None` 24×51 → 16×34 |
| 11 | `hearth_wall_cabinet` | wall | 2×1 | 1 | 32×16 px, ≈1.0 cells; ≈0.45 deep | model | full | `Hearth_Wall_Cabinet.None` 48×24 → 32×16 |
| 12 | `hearth_spice_shelf` | wall | 1×1 | 1 | 16×14 px, ≈0.9 cells; ≈0.3 deep | model | `--small` | `Hearth_Spice_Shelf.None` 24×21 → 16×14 |
| 13 | `hearth_pot_rack` | wall | 2×1 | 1 | 32×14 px, ≈0.9 cells; ≈0.3 deep | model | full | `Hearth_Pot_Rack.None` 48×21 → 32×14 |
| 15 | `hearth_chair` | object | 1×1 | 4 | 16×22 px, ≈1.4 cells | model | `--small` | `Hearth_Chair.None` 24×33 → 16×22 |
| 16 | `hearth_hanging_lamp` | wall | 1×1 | 1 | 16×18 px, ≈1.1 cells; ≈0.45 deep | model | `--small` | `Hearth_Hanging_Lamp.None` 24×27 → 16×18 |
| 17 | `hearth_rag_rug` | rug | 3×1 | 2 | 48×14 px, ≈0.9 cells | flat picture | — | `Hearth_Rag_Rug.None` 72×21 → 48×14 |
| 19 | `hearth_cutting_board` | surface | 1×1 | 1 | 16×8 px, ≈0.5 cells | model | `--small` | `Hearth_Cutting_Board.None` 24×12 → 16×8 |
| 20 | `hearth_crock_set` | surface | 1×1 | 1 | 16×12 px, ≈0.8 cells | model | `--small` | `Hearth_Crock_Set.None` 24×18 → 16×12 |

#### Hearthside Kitchen: existing (8)

| # | Row | Joins | Art work | The change |
|---|---|---|---|---|
| 1 | `stove` | after the remap | none (run-time remap) | already Kettle Black (its source); the gray trim #4b464b → Kettle Black |
| 3 | `logs_small` | after the remap | none (run-time remap) | bark #7c3d2c and #b2623c → Orchard Oak; cut ends stay |
| 4 | `kitchen_counter` | as is | none | as is: #93543b is ΔE 8 from Orchard Oak; it already carries a pot and a board on top |
| 9 | `rustic_stool` | after the remap | none (run-time remap) | #a05b38, #7d442e → Orchard Oak |
| 14 | `dining_table` | after the remap | none (run-time remap) | #884328, #69321f → Orchard Oak; the cloth #fde9ca → Village Linen |
| 18 | `clock` | as is (2D row) | none (3D draws its picture) | 2D wall row, no 3D model; as is |
| 21 | `teaset` | after the remap | none (run-time remap) | tray #673722, #904f2c → Orchard Oak; the glazed pot #b29684 → Village Linen |
| 22 | `flowerpot_white` | as is | none | as is: flowers |

### Chartroom Study (`chart_`): study

[`chart.json`](chart.json) · board [`../set-chart.png`](../set-chart.png) · 8 NEW (7 models, 1 flat), 12 existing · complete with 14 of 20

- **Materials:** Hearth Walnut `#513126`, Lantern Brass `#ebb061`, Berry Red `#972627`, Village Linen `#f4e3d0`.
- **How it fits together:** Hearth Walnut with brass corner caps on every case and table, a compass-rose inlay (rug, map table, map chest), Berry Red leather seats. The wide bookcase and its corner case share a 26 px top line and fill a whole wall end to end.
- **`RoomEffects`:** `{ mood: 'solemn', light: 'candle' }`: a candlelit tint, and the residents keep still and quiet, as over a map.

#### Chartroom Study: NEW (8)

| # | Id | Layer | Footprint | Rotations | Height guide | 3D | Derive | 2D sheet (source → art px) |
|---|---|---|---|---|---|---|---|---|
| 2 | `chart_captain_chair` | object | 1×1 | 4 | 16×20 px, ≈1.2 cells | model | `--small` | `Chart_Captain_Chair.None` 24×30 → 16×20 |
| 3 | `chart_map_table` | object | 2×2 | 4 | 32×22 px, ≈1.4 cells; top 0.85 | model | full | `Chart_Map_Table.None` 48×33 → 32×22 |
| 4 | `chart_map_chest` | object | 2×1 | 4 | 32×18 px, ≈1.1 cells | model | full | `Chart_Map_Chest.None` 48×27 → 32×18 |
| 6 | `chart_bookcase_corner` | object | 1×1 | 4 | 16×26 px, ≈1.6 cells | model | `--small` | `Chart_Bookcase_Corner.None` 24×39 → 16×26 |
| 13 | `chart_ship_lantern` | wall | 1×1 | 1 | 16×18 px, ≈1.1 cells; ≈0.45 deep | model | `--small` | `Chart_Ship_Lantern.None` 24×27 → 16×18 |
| 14 | `chart_compass_rug` | rug | 3×2 | 2 | 48×32 px, ≈2.0 cells | flat picture | — | `Chart_Compass_Rug.None` 72×48 → 48×32 |
| 18 | `chart_spyglass` | surface | 1×1 | 1 | 16×10 px, ≈0.6 cells | model | `--small` | `Chart_Spyglass.None` 24×15 → 16×10 |
| 19 | `chart_inkstand` | surface | 1×1 | 1 | 16×10 px, ≈0.6 cells | model | `--small` | `Chart_Inkstand.None` 24×15 → 16×10 |

#### Chartroom Study: existing (12)

| # | Row | Joins | Art work | The change |
|---|---|---|---|---|
| 1 | `extra_desk_writing` | after the remap | none (run-time remap) | top #2e2c28 → Hearth Walnut; body #7a562e → Hearth Walnut |
| 5 | `bookcase_wide` | after the remap | none (run-time remap) | #804e3a → Hearth Walnut (its #4e352b already is) |
| 7 | `explorer_scrolls` | after the remap | none (run-time remap) | basket #98643d → Honey Pine; paper → Village Linen |
| 8 | `explorer_globe` | after the remap | none (run-time remap) | stand #5f3b22, #95592e → Hearth Walnut; the globe stays |
| 9 | `explorer_compass` | after the remap | none (run-time remap) | case #e4c799 → Lantern Brass; wood #986938 → Hearth Walnut |
| 10 | `extra_grandfather_clock_2` | after the remap | none (run-time remap) | #a6643f, #874c31 → Hearth Walnut |
| 11 | `extra_fireplace_small` | after the remap | none (run-time remap) | mantel #985f3f, #5e4239 → Hearth Walnut; stones #a58c7f, #705a52 → River Stone |
| 12 | `glass_lamp` | after the remap | none (run-time remap) | foot #613728 → Hearth Walnut; glass stays |
| 15 | `explorer_map` | as is (2D row) | none (3D draws its picture) | 2D wall row, no 3D model; as is |
| 16 | `explorer_poster` | as is (2D row) | none (3D draws its picture) | 2D wall row, no 3D model; as is |
| 17 | `wall_star_chart` | as is (2D row) | none (3D draws its picture) | 2D wall row, no 3D model; as is |
| 20 | `extra_succulent` | as is | none | as is: a living plant |

### Brookstone Washroom (`brook_`): bathroom

[`brook.json`](brook.json) · board [`../set-brook.png`](../set-brook.png) · 10 NEW (8 models, 2 flat), 10 existing · complete with 14 of 20

- **Materials:** River Stone `#857d77`, Enamel White `#f0eeec`, Honey Pine `#d49d66`, Meadow Green `#3f6548`, Lantern Brass `#ebb061`.
- **How it fits together:** Honey Pine slats over River Stone feet, brass taps and rails, Enamel White fixtures. The tub screen is the tub's length, the linen cupboard stands at the sink cabinet's depth beside it, and the wall shelf hangs on the mirror's top line.
- **`RoomEffects`:** `{ ambience: 'sparkles', mood: 'restful' }`: sparkles drift like soap bubbles, and the residents rest.

#### Brookstone Washroom: NEW (10)

| # | Id | Layer | Footprint | Rotations | Height guide | 3D | Derive | 2D sheet (source → art px) |
|---|---|---|---|---|---|---|---|---|
| 2 | `brook_tub_screen` | object | 2×1 | 4 | 32×26 px, ≈1.6 cells | model | full | `Brook_Tub_Screen.None` 48×39 → 32×26 |
| 3 | `brook_water_heater` | object | 1×1 | 4 | 16×30 px, ≈1.9 cells | model | `--small` | `Brook_Water_Heater.None` 24×45 → 16×30 |
| 4 | `brook_stone_stool` | object | 1×1 | 1 | 16×12 px, ≈0.8 cells | model | `--small` | `Brook_Stone_Stool.None` 24×18 → 16×12 |
| 7 | `brook_linen_cupboard` | object | 1×1 | 4 | 16×30 px, ≈1.9 cells | model | `--small` | `Brook_Linen_Cupboard.None` 24×45 → 16×30 |
| 8 | `brook_bench` | object | 2×1 | 4 | 32×14 px, ≈0.9 cells | model | full | `Brook_Bench.None` 48×21 → 32×14 |
| 11 | `brook_wall_shelf` | wall | 2×1 | 1 | 32×12 px, ≈0.8 cells; ≈0.3 deep | model | full | `Brook_Wall_Shelf.None` 48×18 → 32×12 |
| 12 | `brook_frosted_window` | wall | 1×1 | 1 | 16×18 px, ≈1.1 cells | wall panel, framed | — | `Brook_Frosted_Window.None` 24×27 → 16×18 |
| 14 | `brook_sconce` | wall | 1×1 | 1 | 16×16 px, ≈1.0 cells; ≈0.4 deep | model | `--small` | `Brook_Sconce.None` 24×24 → 16×16 |
| 15 | `brook_bath_mat` | rug | 2×1 | 2 | 32×16 px, ≈1.0 cells | flat picture | — | `Brook_Bath_Mat.None` 48×24 → 32×16 |
| 17 | `brook_soap_dish` | surface | 1×1 | 1 | 16×8 px, ≈0.5 cells | model | `--small` | `Brook_Soap_Dish.None` 24×12 → 16×8 |

#### Brookstone Washroom: existing (10)

| # | Row | Joins | Art work | The change |
|---|---|---|---|---|
| 1 | `bathtub` | after the remap | none (run-time remap) | gray #a7a4a0 → Enamel White; feet #a88251 → Lantern Brass |
| 5 | `bath_sink` | after the remap | none (run-time remap) | cabinet #492d26, #864f34 → Honey Pine; basin stays Enamel White |
| 6 | `bath_toilet` | after the remap | none (run-time remap) | gray #bfb9bc → Enamel White |
| 9 | `wall_mirror` | as is (2D row) | none (3D draws its picture) | 2D wall row, no 3D model; as is |
| 10 | `bath_towel_rack` | as is (2D row) | none (3D draws its picture) | 2D wall row, no 3D model; as is |
| 13 | `wall_wreath` | as is (2D row) | none (3D draws its picture) | 2D wall row, no 3D model; as is |
| 16 | `carpet_tidepool` | as is (2D row) | none (3D draws its picture) | 2D carpet, no 3D model; as is. It carries its own effects (restful, moonlit), which win the fields they name |
| 18 | `bath_rubber_duck` | as is | none | as is: a toy |
| 19 | `woven_basket` | after the remap | none (run-time remap) | weave #d8995a, #b97a40 → Honey Pine |
| 20 | `plant_leafy` | as is | none | as is: a living plant |

### Emberglow Parlor (`ember_`): living room

[`ember.json`](ember.json) · board [`../set-ember.png`](../set-ember.png) · 9 NEW (8 models, 1 flat), 13 existing · complete with 15 of 22

- **Materials:** Hearth Walnut `#513126`, Berry Red `#972627`, River Stone `#857d77`, Lantern Brass `#ebb061`, Village Linen `#f4e3d0`.
- **How it fits together:** Berry Red tufted upholstery with brass studs, Hearth Walnut legs and frames, a River Stone hearth whose chimney breast rises flush from the fireplace. The side tables stand at the sofa arm's height, and the piano bench at the keyboard's.
- **`RoomEffects`:** `{ light: 'candle', mood: 'cosy' }`: a warm candle tint, and the residents settle and linger.

#### Emberglow Parlor: NEW (9)

| # | Id | Layer | Footprint | Rotations | Height guide | 3D | Derive | 2D sheet (source → art px) |
|---|---|---|---|---|---|---|---|---|
| 2 | `ember_chimney_breast` | wall | 2×1 | 1 | 32×40 px, ≈2.5 cells; ≈0.5 deep | model | full | `Ember_Chimney_Breast.None` 48×60 → 32×40 |
| 4 | `ember_log_hoop` | object | 1×1 | 1 | 16×18 px, ≈1.1 cells | model | `--small` | `Ember_Log_Hoop.None` 24×27 → 16×18 |
| 7 | `ember_side_table` | object | 1×1 | 1 | 16×14 px, ≈0.9 cells; top 0.85 | model | `--small` | `Ember_Side_Table.None` 24×21 → 16×14 |
| 9 | `ember_floor_cushion` | rug | 1×1 | 1 | 16×8 px, ≈0.5 cells; model ≤ 0.25 | model | `--small` | `Ember_Floor_Cushion.None` 24×12 → 16×8 |
| 11 | `ember_piano_bench` | object | 2×1 | 4 | 32×12 px, ≈0.8 cells | model | full | `Ember_Piano_Bench.None` 48×18 → 32×12 |
| 13 | `ember_floor_lamp` | object | 1×1 | 1 | 16×30 px, ≈1.9 cells | model | `--small` | `Ember_Floor_Lamp.None` 24×45 → 16×30 |
| 14 | `ember_sconce` | wall | 1×1 | 1 | 16×16 px, ≈1.0 cells; ≈0.4 deep | model | `--small` | `Ember_Sconce.None` 24×24 → 16×16 |
| 18 | `ember_drapes` | wall | 2×1 | 1 | 32×30 px, ≈1.9 cells | wall panel, thin | — | `Ember_Drapes.None` 48×45 → 32×30 |
| 21 | `ember_photo_frames` | surface | 1×1 | 1 | 16×10 px, ≈0.6 cells | model | `--small` | `Ember_Photo_Frames.None` 24×15 → 16×10 |

#### Emberglow Parlor: existing (13)

| # | Row | Joins | Art work | The change |
|---|---|---|---|---|
| 1 | `fireplace` | after the remap | none (run-time remap) | brick #75625e → River Stone; mantel #9d634d → Hearth Walnut |
| 3 | `extra_fireplace_tools` | after the remap | none (run-time remap) | iron #282828 is Kettle Black already; the gray #454342 → Kettle Black |
| 5 | `sofa_cozy` | after the remap | none (run-time remap) | cushions #d3392f, #e16454 → Berry Red (its #972627 is the source) |
| 6 | `extra_armchair_leather` | after the remap | none (run-time remap) | floral cloth #bc4633 and its pattern → Berry Red; legs → Hearth Walnut. Its render is cloth, not leather: the label wants a look too |
| 8 | `kotatsu` | after the re-texture | operator re-texture of the shipped model | re-texture: table → Hearth Walnut, quilt → Berry Red (one hue band today) |
| 10 | `piano_upright` | as is | none | as is: the source of Hearth Walnut |
| 12 | `extra_grandfather_clock` | after the remap | none (run-time remap) | #a75837, #804636 → Hearth Walnut; face stays |
| 15 | `rug_long` | as is (2D row) | none (3D draws its picture) | 2D rug, no 3D model; as is |
| 16 | `painting_large` | as is (2D row) | none (3D draws its picture) | 2D wall row, no 3D model; as is |
| 17 | `extra_mirror_gold` | as is (2D row) | none (3D draws its picture) | 2D wall row, no 3D model; as is |
| 19 | `candle` | after the remap | none (run-time remap) | holder #9f6632 → Lantern Brass; wax stays |
| 20 | `vase` | as is | none | as is: porcelain, blue on white |
| 22 | `flowerpot_pink` | as is | none | as is: flowers |

## Order of work

**The sets, one whole set at a time:** Snug Burrow, Hearthside Kitchen,
Emberglow Parlor, Chartroom Study, Brookstone Washroom. Each set ships with
its NEW rows, because its existing rows alone cannot complete it. So one
finished set is worth more than five half sets.

1. **Snug Burrow** first. The proposal opened on "No bed or kitchen area?",
   and the bedroom is the quickest set to collect (13 crafted members, 5 days
   at the median). It has 9 models.
2. **Hearthside Kitchen**, the other half of that question. It is the
   largest order (13 models), and its counter run is the hardest match.
3. **Emberglow Parlor.** Its walnut, Berry Red and brass set the look that the
   study repeats, and it waits on one re-texture (`kotatsu`).
4. **Chartroom Study**, the smallest order (7 models), in the parlor's woods.
5. **Brookstone Washroom** last. It is the slowest to collect anyway (17 days
   at the median), and its brass fittings follow the four sets before it.

**Inside a set** (each JSON's `orderOfWork`): the anchor re-texture, then
the pieces that meet another piece's line or width (made while that piece is
on screen beside them), seating, wall pieces, lights, then table-top decor.
The flat sheets need no model and go any time in the pass. Each model
piece's 2D sheet follows its model's approval. A piece's furniture row can
land once its sheet is up, its model slot a `placeholder` until the files
are. The set's `FURNITURE_SETS` row lands with the last of its NEW rows.

- **Snug Burrow:** (1) the anchor: `wardrobe_closet` (re-texture, existing); (2) the bed wall: pieces that meet the bed's rail and width: `burrow_nightstand`, `burrow_bed_bench`, `burrow_headboard_shelf`; (3) seating: `burrow_chair`, `burrow_floor_cushion`; (4) wall pieces: `burrow_peg_rail`; (5) lights: `burrow_wall_sconce`; (6) table-top decor: `burrow_bedside_clock`, `burrow_book_stack`; (7) flat, any time in the pass: `burrow_curtains`.
- **Hearthside Kitchen:** (1) the counter run, the simplest module first, then the hood over the stove: `hearth_counter_drawers`, `hearth_sink`, `hearth_counter_corner`, `hearth_work_table`, `hearth_chimney_hood`; (2) seating: `hearth_chair`; (3) storage and wall pieces: `hearth_cupboard`, `hearth_wall_cabinet`, `hearth_pot_rack`, `hearth_spice_shelf`; (4) lights: `hearth_hanging_lamp`; (5) table-top decor: `hearth_cutting_board`, `hearth_crock_set`; (6) flat, any time in the pass: `hearth_rag_rug`.
- **Emberglow Parlor:** (1) the anchor: `kotatsu` (re-texture, existing); (2) pieces that meet another's line: `ember_chimney_breast`, `ember_piano_bench`, `ember_side_table`; (3) seating: `ember_floor_cushion`; (4) hearth: `ember_log_hoop`; (5) lights: `ember_floor_lamp`, `ember_sconce`; (6) table-top decor: `ember_photo_frames`; (7) flat, any time in the pass: `ember_drapes`.
- **Chartroom Study:** (1) pieces that meet another's line, and the table: `chart_bookcase_corner`, `chart_map_table`, `chart_map_chest`; (2) seating: `chart_captain_chair`; (3) lights: `chart_ship_lantern`; (4) table-top decor: `chart_spyglass`, `chart_inkstand`; (5) flat, any time in the pass: `chart_compass_rug`.
- **Brookstone Washroom:** (1) pieces that meet another's line: `brook_tub_screen`, `brook_linen_cupboard`, `brook_wall_shelf`; (2) seating: `brook_bench`, `brook_stone_stool`; (3) the hearth piece: `brook_water_heater`; (4) lights: `brook_sconce`; (5) table-top decor: `brook_soap_dish`; (6) flat, any time in the pass: `brook_frosted_window`, `brook_bath_mat`.

## Behavior (decided)

What the proposal left open, decided here so the order is complete. Each
one is the order's call, not the owner's.

- **Rotations** follow the nearest existing row. A chair, cabinet, bench,
  cupboard or chest takes 4 (as `chair_soft`, `dresser`, `bath_sink`). A
  round or symmetric piece takes 1 (`lamp`, `rustic_stool`): the stool, the
  side table, the log hoop and the floor lamp. Every wall and surface row
  takes 1, as all of today's do. A non-square rug takes 2 (`rug_long`), and
  a cushion 1.
- **Which wall pieces get a model:** the ones the proposal's "What building
  it takes" lists (the hood, the chimney breast, the shelves, the cabinet,
  the pot rack, the sconces and the lanterns, the hanging lamp among them),
  plus `burrow_peg_rail`, whose scarf and satchel stand out from the wall
  like `explorer_bag`'s. The curtains and drapes are `thin` panels (cloth
  hung flat), and the frosted window a `framed` one, as `window` is. The three
  new rugs are `flat`. The two floor cushions get models, as the proposal
  says.
- **2D method:** PixelLab for every sheet, the tool the proposal approved.
  "Rendered from the model" is done as PixelLab's reference image, a render
  of the approved model, and not as a raw render shipped as the sheet: at 24
  px a render reads as a blur beside the pixel art around it.
- **One-cell pieces derive with `--small`**, as the ticket says, including
  the one-cell wall and surface pieces. Every derive passes `--textures webp`,
  as every one of the 40 credit rows that names a `models:tiers` run does.
- **Tripo settings** are the room furniture's of 2026-11-04: `face_limit`
  12000 for a piece of two cells or more (as `table`, `bed`) and 10000 for one
  cell (as `chair_wood`).
- **The counter line** is 1.0 cell, `kitchen_counter`'s top, so
  `hearth_work_table` needs a `topCells` row (above).
- **Materials the proposal did not name**, all inside the set's rule: the
  headboard shelf's jar Terracotta, the peg rail's satchel Village Linen and
  its scarf Lake Blue, the spice jars Enamel White with Honey Pine stoppers,
  the cutting board's knife a Kettle Black blade on an Orchard Oak handle, the
  pot rack's ladle brass, the washroom sponge Meadow Green and its soap
  Village Linen, the tub screen's hinges brass on River Stone feet (the set's
  "pine slats over stone feet"), the inkstand's quill Village Linen, and the
  log hoop's logs Hearth Walnut bark with lighter cut ends.
- **`ember_floor_lamp`'s glow:** the proposal gives it none. It is a lamp,
  so its brief paints the shade plain and suggests an `emissive` like
  `lamp`'s. The row's ticket decides.
- **The owner's look** comes as one contact sheet per set, beside its board,
  before any upload.

## Owner may add pieces

A piece the owner adds later (proposal, "Owner may add pieces") joins its
set's JSON as one more `newPieces` entry with the same fields, its prefix the
set's, and its set's totals and completion count are worked out again.

## Checking this order

From `apps/pmd-online`:

```bash
pnpm run lint:spelling
for f in docs/art/furniture-sets-2026-11/art-order/*.json; do node -e "JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8'))" "$f" || echo "BAD $f"; done
node --experimental-transform-types --no-warnings=ExperimentalWarning --import ./scripts/ts-extension-resolver.mjs --input-type=module -e "
import { readFileSync, readdirSync } from 'node:fs';
import { FURNITURE_REGISTRY } from './src/app/shared/config/furniture-registry.ts';
const dir = 'docs/art/furniture-sets-2026-11/art-order';
const ids = readdirSync(dir).filter(f => f.endsWith('.json')).flatMap(f => JSON.parse(readFileSync(dir + '/' + f, 'utf8')).newPieces.map(p => p.id));
const dup = ids.filter((id, i) => ids.indexOf(id) !== i), taken = ids.filter(id => id in FURNITURE_REGISTRY);
console.log(ids.length + ' ids, duplicates: ' + (dup.join(' ') || 'none') + ', in FURNITURE_REGISTRY: ' + (taken.join(' ') || 'none'));
process.exitCode = dup.length || taken.length ? 1 : 0;
"
```

The last prints `51 ids, duplicates: none, in FURNITURE_REGISTRY: none`.
