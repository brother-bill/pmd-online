# Brookstone Washroom ships: the fourth approved furniture set (#4820)

The fourth set in the approved list of
`docs/art/furniture-sets-2026-11/README.md` (Snug Burrow, Hearthside Kitchen,
Chartroom Study, Brookstone Washroom, Emberglow Parlor), built from
`art-order/brook.json` and its `provenance/brook.json`. Hearthside Kitchen is
the only whole-room set on `main` so far, so `brook` goes after it at the END
of `FURNITURE_SETS`.

## Precondition

On 2026-11-24, every NEW piece's files answered 200 with a cache-busting
query on `assets.tahatime.com`: the 10 sheets (`objects/Brook_*.None.png` and
`.json`, all 10 in `objects/manifest.json`, each frame the art order's source
px) and the three tiers of the 8 models
(`models/brook_*.phone|desktop|high.glb`). Each desktop tier, downloaded
fresh, hashes to the `desktopSha256` in `provenance/brook.json`.

## What changed

- **Registry rows** (`furniture-registry.ts`): the 10 NEW rows, labels in
  `LABELS`, footprints, art boxes, layers and rotations from the art order,
  prices by `size` band. Six are Wares rows (tub screen, water heater, linen
  cupboard, bench, frosted window, sconce). Four are crafted
  (`source: 'craft'`), each with a scroll recipe on its art order's station
  (`craft-recipes.config.ts`): the stone stool and the soap dish on the
  potter's wheel, the wall shelf on the table, the bath mat on the loom. The
  projection audit gave the bath mat `feet: 1.5`. The linen cupboard is a box
  candidate whose cut is rejected (`BOX_CUT_REJECTED`: drawn front-on, its cap
  a thin molding with no top face).
- **Models**: 8 `roomShipped` rows in `MODEL_REGISTRY`. The 6 standing and
  surface pieces are in `ROOM_MODEL_FURNITURE`. The 2 wall pieces (the shelf
  and the sconce) are `ownModel` in `FLAT_FURNITURE_3D` and hang on the wall
  face. The bath mat is `FLAT` and the frosted window `FRAMED`.
  `furniture-model-bounds.generated.ts` is rewritten by
  `measure:furniture-models -- --write`.
- **Credits**: one `manual.json` row per model, from `provenance/brook.json`:
  the task ids, `face_limit` as recorded per piece (12000 for the three
  two-cell pieces, 10000 for the five one-cell ones), the master file and its
  fix, the palette bake before the tiers were derived, the tier triangle
  counts and the desktop sha256. There is a sheet line and a model line in
  `THIRD_PARTY_NOTICES.md` and one evidence row in
  `docs/asset-attribution.md`, and `credits.generated.ts` is regenerated.
- **Names**: `story.home.furniture.brook_*`, `story.home.sets.brook`,
  `story.home.set-effects.brook` and `story.home.resident.set.brook` in en,
  es and ja, with `i18n/translation-state.json` updated by
  `pnpm run i18n:state`. The wiki's set tables and the residents' set lines
  name it.
- **Set table**: `brook` at the end of `FURNITURE_SETS`, with the board's 20
  members in its order, `minPieces: 14`,
  `{ ambience: 'sparkles', mood: 'restful' }`.
- **Wares catalog** (singularity, `libs/pmd-shared/pmd-contracts/src/market-items.generated.ts`,
  by `pnpm run generate:market-items`): the 6 new Wares rows, the 4 new
  scrolls, and `set: true` on every Wares member of the set (the 6 new ones
  plus `bathtub`, `bath_sink`, `bath_toilet`, `wall_mirror`,
  `bath_towel_rack`, `wall_wreath`, `carpet_tidepool` and
  `bath_rubber_duck`). `woven_basket` and `plant_leafy` are crafted, so they
  stay out of the set slots' pool. The 6 new rows join the everyday weighted
  draw, which moves the three days pinned in `test/wares.spec.ts`'s
  `BEFORE_SET_SLOTS`. That golden is re-recorded the same way as before: the
  roll with `setSlots` at 0, over today's catalog. Each recorded day is a
  subset of the shipped roll, and the slots add exactly two set rows to it.
- **The objects-manifest fixture** (`src/testing/fixtures/objects-manifest.json`)
  is a fresh freeze of the live manifest: 564 sheets. That brings in the
  37 sheets of all four sets uploaded together (Snug Burrow, Chartroom Study,
  Brookstone Washroom and Emberglow Parlor), not just this set's 10, so the
  other three sets' tickets find their sheets already in it.
- **The 3D fit**: the water heater and the linen cupboard are held to their
  pictures' 1.9 cells (`heightCells`). The heater (a narrow boiler with a
  flue) and the sconce (an arm and a globe on the face) are `UPRIGHT`
  exceptions, and the tub screen (three slatted panels) a `THIN` one. Both
  review docs (`docs/review/3d-look/furniture-fit.md`,
  `docs/review/3d-look/scale/README.md`) are regenerated, and every brook
  model is inside its class's band.

## Behavior (decided)

- **English names**: the art order's labels, title-cased, except "Bath Bench"
  (plain "Bench" is `bench`'s) and "Globe Sconce". Burrow and Emberglow
  each have a sconce of their own coming, so this one is named for its
  frosted globe now. Set name "Brookstone Washroom"; set effect "soap bubbles
  drift here, and everyone rests now"; resident line "The washroom is all
  here now. I could soak in that tub all afternoon."
- **Shelf tabs**: the tub screen is `statues` (a freestanding decor piece,
  not storage or seating), the water heater `tables` (with the stove and the
  fireplaces), the linen cupboard and the wall shelf `storage`, the frosted
  window and the sconce `wall-art`, the bath mat `rugs`, the soap dish
  `tables` (as the kitchen's surface pieces).
- **Walk-up verbs**: `sit` on the bench and the stone stool, `chest` on the
  linen cupboard (as on `dresser` and `hearth_cupboard`).
- **Glows**: the water heater's firebox flickers low
  (`{ color: 0xff9a3c, radius: 14, lift: 0.2, flicker: true }`), and the
  sconce's frosted globe glows steady
  (`{ color: 0xfff0d8, radius: 16, lift: 0.6 }`), as the art order says.
- **Recipes**: each one spends less than the piece sells for and more than
  the workshop's own cost for it (the spec's two invariants). The stone
  stool is stone and a cloth (its towel), the soap dish clay and fiber (its
  brush), the wall shelf and the bath mat the same inputs as the kitchen's
  spice shelf and rag rug.
- **No new surfaces**: the soap dish sits on `bath_sink`, which is already a
  box and holds one surface item, so no row gets `surfaceSlots`.
- **The 2D rot-1 view and the shallow pictures**: the tub screen, the bench
  and the bath mat turn on a 1×2 footprint with their rot-0 picture, and the
  stone stool (12 px) and the bench (14 px) draw less than a cell of top
  face. The projection audit reports all of them as `new-art`, as it does
  for the kitchen's rows. The art order sized them that way, and the approval
  puts 2D after 3D, so these are listed for the 2D pass.

## Not done here (follow-ups)

- **The api-time redeploy for the Wares catalog.** The server rolls the day's
  stock from `WARES_CATALOG`, so the new rows, scrolls and set flags reach
  players only after api-time is redeployed on a singularity build that
  carries this regenerated `market-items.generated.ts`. Until then the client
  and server rolls disagree on the new rows. api-time is not checked out in
  this worktree, so none of its specs were run against the new catalog.
- `rescue-gift-items.generated.ts` and `gift-catalog.generated.ts`
  (singularity) are not regenerated, for the same reason as the kitchen's:
  their generators read only the canonical pmd-online `origin/main`, so they
  run after this merges (`pnpm run generate:rescue-gift-items --source
  ../../apps/pmd-online` and `pnpm run generate:gift-catalog --source
  ../../apps/pmd-online` from `libs/pmd-shared/pmd-contracts`). Until then the 10 new
  pieces cannot be sent as a rescue gift or a player gift.
- The run-time remaps of the four remapped existing members (`bathtub`,
  `bath_sink`, `bath_toilet`, `woven_basket`) are the remap ticket's.
