# Chartroom Study ships: the third approved furniture set (#4820)

The third set in the approved list of
`docs/art/furniture-sets-2026-11/README.md` (Snug Burrow, Hearthside Kitchen,
Chartroom Study, Brookstone Washroom, Emberglow Parlor), built from
`art-order/chart.json` and its `provenance/chart.json`. Hearthside Kitchen
(set 2, #1853) and Brookstone Washroom (set 4, #1856) landed on `main` while
this was in review, so after merging `origin/main` the order in
`FURNITURE_SETS` is the six art-group sets, then `hearth`, `brook` and
`chart`, in landing order, with `chart` at the END.

## Precondition

On 2026-11-24 every NEW piece's files answered 200 on `assets.tahatime.com`
with a cache-busting query: the 8 sheets (`objects/Chart_*.None.png` and
`.json`, all 8 in `objects/manifest.json`) and the three tiers of the 7 models
(`models/chart_*.phone|desktop|high.glb`). Each desktop tier's sha256 matches
`provenance/chart.json`.

## What changed

- **Registry rows** (`furniture-registry.ts`): the 8 NEW rows, with labels in
  `LABELS`, and footprints, art boxes, layers and rotations from the art order.
  Prices follow the `size` band. Five are Wares rows: the captain's chair, the
  map table, the map chest, the corner bookcase and the ship's lantern. Three
  are crafted, each with a scroll recipe on its art order's station
  (`craft-recipes.config.ts`): the compass rug on the loom, the spyglass on
  the anvil and the inkstand on the table. The projection audit gave no row a
  `feet` drop. Its proposed box cuts for the map table, the map chest and the
  corner bookcase (2 px each, a top stretched 8 to 16 times) are rejected in
  `BOX_CUT_REJECTED`, as they are drawn front-on.
- **Models**: 7 `roomShipped` rows in `MODEL_REGISTRY`. The 6 standing and
  surface pieces are in `ROOM_MODEL_FURNITURE`. The ship's lantern is
  `ownModel` in `FLAT_FURNITURE_3D` and hangs on the wall face, and the
  compass rug is `FLAT`. `furniture-model-bounds.generated.ts` is rewritten by
  `measure:furniture-models -- --write`. The lantern is `UPRIGHT` in
  `FURNITURE_3D_FIT_ROWS`, like the other thin lamps.
- **The fit audit and wall models**: this is set 2's change (fleet job 6913,
  on `main` since #1853), applied as the same patch, so it merged cleanly. The
  audit (`src/testing/furniture-3d-fit-audit.ts`) sizes a wall row's model as
  `home3dHangModel` hangs it, and the fit audit spec checks a hung row against
  `home3dHangModel`. Both review docs (`furniture-fit.md`, `scale/README.md`)
  are regenerated. Every new model is inside its scale band.
- **Credits**: one `manual.json` row per model, carrying the task ids, the
  recorded `face_limit` (10000 for the one-cell pieces, 12000 for the map
  table and the map chest), the master's fix, the palette bake before the
  tiers, the tier triangle counts and the desktop sha256. There is a sheet
  line and a model line in `THIRD_PARTY_NOTICES.md` and one evidence row in
  `docs/asset-attribution.md`, and `credits.generated.ts` is regenerated.
- **Names**: `story.home.furniture.chart_*`, `story.home.sets.chart`,
  `story.home.set-effects.chart` and `story.home.resident.set.chart` in en,
  es and ja, with `i18n/translation-state.json` updated by
  `pnpm run i18n:state`. The wiki's set tables and the residents' set lines
  name the set.
- **Set table**: `chart` at the end of `FURNITURE_SETS`, with the board's 20
  members in its order, `minPieces: 14` and `{ mood: 'solemn', light: 'candle' }`.
- **Wares catalog** (singularity, `libs/pmd-shared/pmd-contracts/src/market-items.generated.ts`,
  by `pnpm run generate:market-items`): the 5 new Wares rows, the 3 new
  scrolls, and `set: true` on every Wares member of the set. That is the 5 new
  rows plus `extra_desk_writing`, `bookcase_wide`, `explorer_scrolls`,
  `extra_grandfather_clock_2`, `extra_fireplace_small`, `explorer_poster`,
  `wall_star_chart` and `extra_succulent`. The globe, the compass, the glass
  lamp and the treasure map are crafted, so they stay out of the set slots'
  pool. The new rows join the everyday weighted draw, which moves the three
  days pinned in `test/wares.spec.ts`'s `BEFORE_SET_SLOTS`. That golden is
  re-recorded the way it was first made (the roll with `setSlots` at 0, over
  today's catalog). The same method on the old catalog gave back the old
  golden exactly, and the slots still add exactly two set rows each day.

## The merge with sets 2 and 4 (2026-11-24)

`origin/main` was merged into this branch and into the singularity branch.
Every hand-written list keeps all three sets' rows, `hearth` and `brook`
first, and every spec count is main's plus this set's (wall rows 39, flat
rows 64, own-model slots 18, real registry rows 383). The manifest count stays
564: main's fixture already listed this set's 8 sheets. No generated file was
merged by hand. Each was taken from `main` and rewritten by its script:
`emit:objects-manifest` (no change, the CDN's manifest is main's),
`audit:furniture-projection`, `measure:furniture-models -- --write`,
`audit:furniture-fit -- --write`, `audit:model-scale -- --write`,
`generate:credits`, `i18n:state` and, in singularity,
`generate:market-items`. The `BEFORE_SET_SLOTS` golden was re-recorded by
the same method, the roll with `setSlots` at 0 over the merged catalog. That
method over main's catalog gives back main's golden exactly.

## Behavior (decided)

- **The map table keeps its approved 2×2 footprint.** The projection audit
  proposed 2×1 (rule b: a 22 px picture on two rows), but the set calls it a
  2×2 table with two chairs, and its model is square. So the 2D room carries
  its top over the second row with `floorTop` (the bed's mechanism): it
  repeats source row 13, the plain parchment between the frame sides, under
  the compass rose. Rot 0 now covers its floor, and the audit reads `ok`. The
  turned views keep the shallow picture, which the audit accepts for a square
  footprint. That is for the 2D pass, after 3D.
- **Rows the art order does not settle**: shelf tabs (the lantern is
  `wall-art`, the chest and the corner case `storage`, the table `tables`,
  the two surface pieces `tables` like the other table-top decor),
  `interact: 'sit'` on the chair, `'chest'` on the map chest, `'read'` on the
  corner bookcase (as on `bookcase_wide`), and two surface slots each on the
  map table and the map chest (the board puts the spyglass on the chest). The
  lantern glows like Hearthside's oil lamp:
  `{ color: 0xffcf7a, radius: 16, lift: 0.6, flicker: true }`, a flame behind
  glass.
- **Recipes**: each spends less than the piece sells for and more than the
  workshop's own cost for it (the spec's two invariants). The inkstand is
  decor (sells 12), so it takes one plank.
- **Names**: the art order's labels, "Captain's Chair" without "(desk and
  table)". Set effect: "the room glows by candlelight, and everyone keeps
  still and quiet now".

## Not done here (follow-ups)

- **The api-time redeploy for the Wares catalog.** The server rolls the day's
  stock from `WARES_CATALOG`, so the new rows, scrolls and set slots reach
  players only after api-time is redeployed on a singularity build that
  carries the regenerated `market-items.generated.ts`. Until then the client
  and server rolls disagree on the new rows.
- `rescue-gift-items.generated.ts` and `gift-catalog.generated.ts` (singularity)
  are not regenerated. Their generators read only the canonical pmd-online
  `origin/main`, so they run after this merges: `pnpm run
  generate:rescue-gift-items --source ../../apps/pmd-online` and `pnpm run
  generate:gift-catalog --source ../../apps/pmd-online` from
  `libs/pmd-shared/pmd-contracts`. Until then the 8 new pieces cannot be sent as a
  rescue gift or a player gift.
- **The corner bookcase tops out below the wide one in 3D**: 0.777 world
  units against `bookcase_wide`'s 0.899. On one cell, its master's
  proportions (0.71 wide, 1.12 tall) cannot reach the wide case's line, and a
  fit row can only lower a model. A re-export about 15% taller would close
  the wall corner, which is the operator's work. In 2D both stand 26 px, as
  the art order asks.
- The 2D rot-1 views of the map chest and the compass rug are reported as
  `new-art`, as `kitchen_counter` and `rug_long` are. That is for the 2D pass.
- The run-time remaps of the eight existing members are the remap ticket's.
