# Hearthside Kitchen ships: the second approved furniture set (#4820)

The second set in the approved list of
`docs/art/furniture-sets-2026-11/README.md`, built from
`art-order/hearth.json` and its `provenance/hearth.json`. It ships first
(Snug Burrow, set 1, had not landed on `main`), so it is the first row after
the six art-group sets at the END of `FURNITURE_SETS`.

## Precondition

On 2026-11-24, every NEW piece's files answered 200 with a cache-busting
query on `assets.tahatime.com`: the 14 sheets (`objects/Hearth_*.None.png`
and `.json`, all 14 in `objects/manifest.json`) and the three tiers of the 13
models (`models/hearth_*.phone|desktop|high.glb`). Each desktop tier's sha256
matches `provenance/hearth.json`.

## What changed

- **Registry rows** (`furniture-registry.ts`): the 14 NEW rows, labels in
  `LABELS`, footprints, art boxes, layers and rotations from the art order,
  prices by `size` band. Eight are Wares rows (hood, sink, drawers, corner,
  cupboard, wall cabinet, chair, hanging lamp). Six are crafted
  (`source: 'craft'`), each with a scroll recipe on its art order's station
  (`craft-recipes.config.ts`): work table, spice shelf and cutting board on
  the table, pot rack on the anvil, rag rug on the loom, crock set on the
  potter's wheel. The projection audit gave no row a `feet` drop.
  `boxTop` is 8 for the drawers and the corner and 10.5 for the work table
  (each confirmed on the box-cut sheet), and the cupboard's cut is rejected
  (`BOX_CUT_REJECTED`: drawn front-on with no top face).
- **Models**: 13 `roomShipped` rows in `MODEL_REGISTRY`. The 8 standing and
  surface pieces are in `ROOM_MODEL_FURNITURE`. The 5 wall pieces are
  `ownModel` in `FLAT_FURNITURE_3D` and hang on the wall face; the rag rug is
  `FLAT`. `furniture-model-bounds.generated.ts` is rewritten by
  `measure:furniture-models -- --write`. `FURNITURE_3D_HEIGHTS.topCells` holds
  the work table, the drawers and the corner to the counter line (1 cell).
- **Credits**: one `manual.json` row per model (task ids, `face_limit` as
  recorded per piece, 10000 or 12000, the master's fix, the palette bake
  before the tiers, tier triangle counts, desktop sha256). There is a sheet
  and a model line in `THIRD_PARTY_NOTICES.md`, one evidence row in
  `docs/asset-attribution.md`, and `credits.generated.ts` is regenerated.
- **Names**: `story.home.furniture.hearth_*`, `story.home.sets.hearth`,
  `story.home.set-effects.hearth` and `story.home.resident.set.hearth` in en,
  es and ja, with `i18n/translation-state.json` updated by
  `pnpm run i18n:state`. The wiki's set tables and the residents' set lines
  name it.
- **Set table**: `hearth` at the end of `FURNITURE_SETS`, with the board's 22
  members in its order, `minPieces: 15`, `{ light: 'dawn', mood: 'cosy' }`.
- **Wares catalog** (singularity, `libs/pmd-shared/pmd-contracts/src/market-items.generated.ts`,
  by `pnpm run generate:market-items`): the 8 new Wares rows, the 6 new
  scrolls, and `set: true` on every Wares member of the set (the 8 new ones
  plus `stove`, `logs_small`, `kitchen_counter`, `dining_table`, `teaset` and
  `flowerpot_white`). `rustic_stool` and `clock` are crafted, so they stay
  out of the set slots' pool. The 8 new rows join the everyday weighted draw,
  which moves the three days pinned in `test/wares.spec.ts`'s
  `BEFORE_SET_SLOTS`. That golden is re-recorded the way it was first made
  (the roll with `setSlots` at 0, over today's catalog). The same method on the
  old catalog gave back the old golden exactly, and the slots still add
  exactly two set rows on each day.

## The fit audit and wall models

Until now no wall row had a shipped model, and the fit audit
(`src/testing/furniture-3d-fit-audit.ts`) stood every model by the floor rule.
A wall row's model is hung (`home3dHangModel`: scaled whole to the
footprint's width, the picture's height and `wallPanel.modelDepth`, never
stretched or pressed), so the audit now sizes a hung row the same way and
holds only its width to the fill rule (its depth is the wall's cap). The
"views' own stand" spec checks a hung row against `home3dHangModel`. Two fit
rows: `hearth_chair` stands at `chair_wood`'s 1.1 cells (`SMALLER`), and
`hearth_hanging_lamp` is a thin upright on its bracket (`UPRIGHT`). Both
review docs are regenerated.

## Behavior (decided)

- **Rows not settled by the art order**: shelf tabs (the hood and the lamp
  are `wall-art`, the cabinets, shelves and rack `storage`, the sink and the
  work table `tables`), `interact: 'chest'` on the drawers and the cupboard
  (as on `dresser`), surface slots on the drawers, the corner (1 each) and
  the work table (2), and the lamp's glow: a flickering flame,
  `{ color: 0xffcf7a, radius: 16, lift: 0.6 }`. The art order says an oil lamp
  under a glass chimney, so it flickers like the candles and lanterns.
- **Recipes**: each one spends less than the piece sells for and more than
  the workshop's own cost for it (the spec's two invariants).
- **English names**: the art order's labels, with "Kitchen" added to the sink,
  the cupboard and the chair so they read apart from `bath_sink` and the
  rest. Set effect: "the room glows like morning, and everyone lingers now".
- **The 2D rot-1 view**: the sink, the work table and the rag rug turn on a
  1×2 or 1×3 footprint with their rot-0 picture, which the projection audit
  reports as `new-art`, as it does for `kitchen_counter` and `rug_long`. The
  approval puts 2D after 3D, so this is listed for the 2D pass.
- **The sink is not held to the counter line**: its hand pump stands above
  the counter, so a top cap would press the pump into the basin.

## Not done here (follow-ups)

- **The api-time redeploy for the Wares catalog.** The server rolls the day's
  stock from `WARES_CATALOG`, so the new rows, scrolls and set slots reach
  players only after api-time is redeployed on a singularity build that
  carries the regenerated `market-items.generated.ts`. Until then the client
  and server rolls disagree on the new rows.
- `rescue-gift-items.generated.ts` and `gift-catalog.generated.ts` (singularity)
  are not regenerated. Their generators read only the canonical pmd-online
  `origin/main` (`libs/pmd-shared/pmd-contracts/scripts/pmd-source.ts`: "Local
  origin/main is stale", "Source checkout must be clean"), so they run
  after this merges: `pnpm run generate:rescue-gift-items --source
  ../../apps/pmd-online` and `pnpm run generate:gift-catalog --source
  ../../apps/pmd-online` from `libs/pmd-shared/pmd-contracts`. Until then the 14 new
  pieces cannot be sent as a rescue gift or a player gift. No CI check holds
  those two files to the submodule.
- The run-time remaps of the five existing members (`stove`, `logs_small`,
  `rustic_stool`, `dining_table`, `teaset`) are the remap ticket's.
