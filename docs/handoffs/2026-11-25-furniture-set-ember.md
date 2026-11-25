# Emberglow Parlor ships: the fifth approved furniture set (#4820)

The fifth set in the approved list of
`docs/art/furniture-sets-2026-11/README.md` (Snug Burrow, Hearthside Kitchen,
Chartroom Study, Brookstone Washroom, Emberglow Parlor), built from
`art-order/ember.json` and its `provenance/ember.json`. The other four sets
are on `main` (`hearth`, `brook`, `chart`, `burrow`, in landing order), so
`ember` goes after `burrow`, at the END of `FURNITURE_SETS`.

## Precondition

On 2026-11-25, with `origin/main` merged into both repositories, every NEW
piece's files answered 200 on `assets.tahatime.com` with a cache-busting
query: the 9 sheets (`objects/Ember_*.None.png` and `.json`, all 9 in
`objects/manifest.json`, each frame the art order's source px) and the three
tiers of the 8 models (`models/ember_*.phone|desktop|high.glb`, all 8 in
`models/manifest.json`). Each desktop tier, downloaded fresh, hashes to the
`desktopSha256` in `provenance/ember.json`. The objects-manifest fixture
already listed the 9 sheets (Brookstone Washroom's fresh freeze), so it is
unchanged here.

## What changed

- **Registry rows** (`furniture-registry.ts`): the 9 NEW rows, labels in
  `LABELS`, footprints, art boxes, layers and rotations from the art order,
  prices by `size` band. Five are Wares rows (chimney breast, side table,
  piano bench, floor lamp, candle sconce). Four are crafted
  (`source: 'craft'`), each with a scroll recipe on its art order's station
  (`craft-recipes.config.ts`): the log hoop on the anvil, the tufted cushion
  at the sewing machine, the drapes on the loom and the photo frames on the
  table. "Drapes" and "Photo Frames" are plural, so both declare `some` in
  `ARTICLES`. The side table holds one surface item, which makes it a box
  candidate. The audit proposes no cut for its 14 px picture, so it is in
  `BOX_CUT_REJECTED`.
- **Models**: 8 `roomShipped` rows in `MODEL_REGISTRY`. The 5 standing and
  surface pieces are in `ROOM_MODEL_FURNITURE`. The 2 wall pieces (the
  chimney breast and the sconce) and the rug-layer cushion are `ownModel` in
  `FLAT_FURNITURE_3D`. The cushion's model is held to 0.25 cells
  (`FURNITURE_3D_HEIGHTS.flatModelCells`), as `cushion` is. The drapes are
  `THIN`. `furniture-model-bounds.generated.ts` is rewritten by
  `measure:furniture-models -- --write`.
- **Credits**: one `manual.json` row per model, from `provenance/ember.json`.
  Each row has the task ids, `face_limit` as recorded per piece (12000 for the
  two two-cell pieces, the chimney breast and the piano bench; 10000 for the
  six one-cell ones), the master file and its fix, the tier triangle counts
  and the desktop sha256. Each also says that the master was palette-baked to
  the set's materials before the tiers were derived. There is a sheet line and
  a model line in `THIRD_PARTY_NOTICES.md` and one evidence row in
  `docs/asset-attribution.md`, and `credits.generated.ts` is regenerated.
- **Names**: `story.home.furniture.ember_*`, `story.home.sets.ember`,
  `story.home.set-effects.ember` and `story.home.resident.set.ember` in en,
  es and ja, with `i18n/translation-state.json` updated by
  `pnpm run i18n:state`. The wiki's set tables and the residents' set lines
  name it.
- **Set table**: `ember` at the end of `FURNITURE_SETS`, with the board's 22
  members in its order, `minPieces: 15`, `{ light: 'candle', mood: 'cosy' }`.
- **Wares catalog** (singularity, `libs/pmd-shared/pmd-contracts/src/market-items.generated.ts`,
  by `pnpm run generate:market-items`): the 5 new Wares rows, the 4 new
  scrolls, and `set: true` on every Wares member of the set. That is the 5
  new rows plus `fireplace`, `sofa_cozy`, `extra_armchair_leather`, `kotatsu`,
  `piano_upright`, `extra_grandfather_clock`, `extra_mirror_gold` and
  `flowerpot_pink`. `extra_fireplace_tools`, `rug_long`, `painting_large`,
  `candle` and `vase` are crafted, so they stay out of the set slots' pool.
  The 5 new rows join the everyday weighted draw, which moves the three days
  pinned in `test/wares.spec.ts`'s `BEFORE_SET_SLOTS`. That golden is
  re-recorded the same way as before: the roll with `setSlots` at 0, over
  today's catalog. Each recorded day is a subset of the shipped roll, and the
  slots add exactly two set rows to it.
- **The 3D fit**: the floor lamp is held to its picture's 1.9 cells
  (`heightCells`) and is an `UPRIGHT` exception (a brass stem under a shade),
  as is the sconce. The chimney breast hangs on the face at its picture's
  2.5 cells, from the fireplace's mantel to the ceiling as the board draws it.
  A wall model hangs at its picture's height, so no `heightCells` can hold
  it. It carries a new `CEILING` reason in the fit audit and an entry in
  `MODEL_SCALE_EXCEPTIONS` (1.33 L, over the leader's head by design). Both
  review docs (`docs/review/3d-look/furniture-fit.md`,
  `docs/review/3d-look/scale/README.md`) are regenerated, and every other
  ember model is inside its class's band.

## Behavior (decided)

- **English names**: the art order's labels, title-cased, except "Tufted
  Cushion" (Snug Burrow's branch names its own floor cushion "Quilted
  Cushion", and `cushion` is plain "Cushion"). The sconce is "Candle Sconce"
  (Brookstone has "Globe Sconce", Snug Burrow "Wall Sconce"). Set name
  "Emberglow Parlor"; set effect "the room glows by candlelight, and everyone
  lingers by the fire now"; resident line "The parlor is all here now. Let's
  sit by the fire and warm up."
- **`extra_armchair_leather` is renamed "Upholstered Armchair"** (es "Sillón
  tapizado", ja "ぬのばりの ひじかけ イス"). The art order left the call to
  this ticket: its render is floral cloth, not leather, and the palette remap
  turns it Berry Red cloth. Its id stays (it is saved in players' rooms), and
  the es and ja strings are marked current against the new English.
- **Shelf tabs**: the chimney breast and the sconce are `wall-art` (as the
  kitchen's hood), the log hoop `statues` (as the fire tools), the side table
  and the floor lamp `tables` (as `lamp`), the piano bench `seating`, the
  cushion `rugs` (as `cushion`), the drapes `wall-art`, the photo frames
  `tables` (as the other sets' surface pieces).
- **Walk-up verbs**: `sit` on the piano bench. The cushion has none, as
  `cushion` has none.
- **Glows**: the sconce's two candles flicker
  (`{ color: 0xffcf7a, radius: 16, lift: 0.7, flicker: true }`, as the art
  order says). The floor lamp, which the art order left to this ticket, glows
  steady under its shade like `lamp` (`{ color: 0xffe0a0, radius: 20,
  lift: 0.85 }`).
- **Recipes**: each one spends less than the piece sells for and more than
  the workshop's own cost for it (the spec's two invariants). The log hoop is
  copper and wood, the cushion cloth, a wool tuft and a dye, the drapes the
  loom inputs of the other sets' rugs with two dyes, and the photo frames a
  plank (as the inkstand, the other decor-band piece).
- **One new surface**: the side table holds one item (the board puts the
  candlestick on it). The piano keeps no surface. It is an existing row with
  a `boxTop`, and giving it one is a 2D change for the later pass, so the
  photo frames stand on the side table or the kotatsu meanwhile.
- **The 2D rot-1 view and the shallow pictures**: the piano bench turns on a
  1×2 footprint with its rot-0 picture. The side table (14 px) and the bench
  (12 px) draw less than a cell of top face. The projection audit reports
  both as `new-art`, as it does for the other sets' low pieces. The art order
  sized them that way, and the approval puts 2D after 3D, so they are listed
  for the 2D pass.

## Not done here (follow-ups)

- **The api-time redeploy for the Wares catalog.** The server rolls the day's
  stock from `WARES_CATALOG`, so the new rows, scrolls and set flags reach
  players only after api-time is redeployed on a singularity build that
  carries this regenerated `market-items.generated.ts`. Until then the client
  and server rolls disagree on the new rows. api-time is not checked out in
  this worktree (only its `node_modules`), so none of its specs were run
  against the new catalog.
- The run-time remaps of the six remapped existing members (`fireplace`,
  `extra_fireplace_tools`, `sofa_cozy`, `extra_armchair_leather`,
  `extra_grandfather_clock`, `candle`) are the remap ticket's, and
  `kotatsu`'s re-texture is the operator's.

## The merge with Snug Burrow and the light rig (2026-11-25)

`origin/main` (Snug Burrow, #1857, and the room light rig, #1859) was merged
into this branch and into the singularity branch. No file was resolved by
picking lines inside conflict blocks:

- **Hand-written files** were taken from `main`, and this branch's own patch
  for each was applied again on top. Emberglow comes after Snug Burrow
  everywhere (the set row, the registry rows and labels, the model rows and
  `ROOM_MODEL_FURNITURE`, the recipes, the flat table, the wiki and resident
  maps, the notices and the evidence row). The specs' counts now cover both
  sets: 402 real registry rows, 73 flat rows, 46 wall rows, 30 wall panels,
  25 flat rows with a model of their own. `ROOM_SET_FLAT_MODELS` (Burrow's
  name for the list) holds Emberglow's three.
- **Generated files** were taken from `main` and rewritten by their scripts:
  `measure:furniture-models -- --write`, `audit:furniture-fit -- --write`,
  `audit:model-scale -- --write`, `audit:furniture-projection`,
  `generate:credits` and `i18n:state` (with the armchair's es and ja marked
  current again). `manual.json` and the three packs are `main`'s plus this
  set's rows and names, added by script.
- **singularity**: `generate:market-items`, then
  `generate:rescue-gift-items` and `generate:gift-catalog` (`--source
  ../../apps/pmd-online --candidate <this branch's merge commit>`), so the 9
  new pieces can be sent as gifts from this merge on. The
  `BEFORE_SET_SLOTS` golden was re-recorded the same way as before, over the
  merged catalog.

