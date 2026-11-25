# Snug Burrow ships: the first approved furniture set (#4820)

Set 1 in the approved list of `docs/art/furniture-sets-2026-11/README.md`,
built from `art-order/burrow.json` and its `provenance/burrow.json`.
Hearthside Kitchen (set 2), Brookstone Washroom (set 4) and Chartroom Study
(set 3) landed first, so `burrow` goes after `hearth`, `brook` and `chart` at
the END of `FURNITURE_SETS`.

## Precondition

On 2026-11-24 every NEW piece's files answered 200 with a cache-busting query
on `assets.tahatime.com`: the 10 sheets (`objects/Burrow_*.None.png` and
`.json`, all 10 in `objects/manifest.json`) and the three tiers of the 9 models
(`models/burrow_*.phone|desktop|high.glb`). Every desktop tier's sha256
matches `provenance/burrow.json`.

## What changed

- **Registry rows** (`furniture-registry.ts`): the 10 NEW rows, labels in
  `LABELS`, footprints, art boxes (every sheet's frame at 2/3), layers and
  rotations from the art order, prices by `size` band. Five are Wares rows
  (nightstand, headboard shelf, chair, wall sconce, bedside clock). Five are
  crafted, each with a scroll recipe on its art order's station
  (`craft-recipes.config.ts`): the foot bench and the cushion on the sewing
  machine, the peg rail and the book stack on the table, the curtains on the
  loom. The projection audit gave no row a `feet` drop. The nightstand is a
  box candidate and its measured cut, `boxTop: 9.5`, is confirmed on the
  box-cut panel (the linen-topped face over the drawer front).
- **Models**: 9 `roomShipped` rows in `MODEL_REGISTRY`. The 5 standing and
  surface pieces are in `ROOM_MODEL_FURNITURE`. The rug cushion and the 3
  wall pieces are `ownModel` in `FLAT_FURNITURE_3D`. The curtains are `THIN`
  and have no model. `furniture-model-bounds.generated.ts` is rewritten by
  `measure:furniture-models -- --write`.
- **Heights**: `FURNITURE_3D_HEIGHTS.topCells.burrow_nightstand` is 0.875
  (the 14 px bed rail of its 18 px box), and `flatModelCells` holds
  `burrow_floor_cushion` to 0.25 like `cushion` (the art order's `heightCap`).
- **Fit rows**: `burrow_chair` stands at `chair_wood`'s 1.1 cells (`SMALLER`,
  as `hearth_chair`); its 1.4-cell picture stood it over the seat band.
  `burrow_wall_sconce` is a thin upright (`UPRIGHT`, as `hearth_hanging_lamp`).
  Both review docs (`docs/review/3d-look/furniture-fit.md`, `scale/README.md`)
  are regenerated, and `docs/art/furniture-projection-audit.json` is rerun.
- **Credits**: one `manual.json` row per model (task ids, `face_limit`, the
  master file and its fix, the palette bake, tier triangle counts, desktop
  sha256), a sheet line and a model line in `THIRD_PARTY_NOTICES.md`, one
  evidence row in `docs/asset-attribution.md`; `credits.generated.ts` is
  regenerated.
- **Names**: `story.home.furniture.burrow_*`, `story.home.sets.burrow`,
  `story.home.set-effects.burrow` and `story.home.resident.set.burrow` in en,
  es and ja; `i18n/translation-state.json` by `pnpm run i18n:state`. The wiki's
  set tables and the residents' set lines name it.
- **Set table**: `burrow` with the board's 22 members in its order,
  `minPieces: 15`, `{ mood: 'restful', light: 'moonlit' }`.
- **Wares catalog** (singularity, `libs/pmd-shared/pmd-contracts/src/market-items.generated.ts`,
  by `pnpm run generate:market-items`): the 5 new Wares rows, the 5 new
  scrolls, and `set: true` on every Wares member of the set (the 5 new ones
  plus `bed_double`, `wardrobe_closet`, `dresser` and `table`). The other
  existing members are crafted, so they stay out of the set slots' pool. The
  5 new rows join the everyday weighted draw, which moves the three days
  pinned in `test/wares.spec.ts`'s `BEFORE_SET_SLOTS`. That golden is
  re-recorded the way it was made (the roll with `setSlots` at 0, over
  today's catalog). The same method over the previous catalog gave back the
  previous golden exactly.
- **Specs**: the counts and lists the new rows move (registry 393 rows with
  the other three sets', 69 flat rows, 29 wall panels, 43 wall rows,
  the box candidates, the steady lights, the set prefix rows). Two editor
  specs read the palette's order, which groups set pieces first: `table` and
  `rug_round` now sort with Snug Burrow, so one spec takes a `stove` as the
  first row and the other expects the rug before the carpet.
  `furniture-sets.spec.ts`'s "pieces in no set" now uses a crate and a barrel,
  since `table` and `lamp` are Snug Burrow members.

## Merged with main (2026-11-25)

origin/main gained Brookstone Washroom (#1856), the camp falls (#1858) and
then Chartroom Study (#1855) after this branch was cut; it is merged twice,
once for each. The merges keep every other set's rows, names, recipes,
credits and Wares entries and put Snug Burrow after them (`brook`, `chart`,
then `burrow` in `FURNITURE_SETS`, the registry, `MODEL_REGISTRY`,
`ROOM_MODEL_FURNITURE`, `FLAT_FURNITURE_3D`, the packs, `manual.json`).

- **Regenerated, not hand-merged**: `credits.generated.ts`
  (`generate:credits`, `validate:credits` clean), `i18n/translation-state.json`
  (`i18n:state`, `--check` clean), the three audits
  (`audit:furniture-projection`, `audit:furniture-fit -- --write`,
  `audit:model-scale -- --write`), and in singularity
  `market-items.generated.ts` (`generate:market-items`), the Wares golden and
  the gift catalogs (below).
- **The objects-manifest fixture is main's**: main's already carried the
  four approved sets' 37 sheets, Snug Burrow's ten among them, byte for byte
  the same as this branch's, so the fixture and its 564 count are main's.
- **Counts both sides had bumped identically** merged in silence as one
  bump and were corrected by hand: registry rows 375 to 385 (393 after
  Chartroom Study), and wall panels 28 to 29 (in two specs).
- **The Wares golden** (`BEFORE_SET_SLOTS`) is re-recorded by running the
  roll with `WARES_CONFIG.setSlots` set to 0 over the merged catalog. The
  same run over main's catalog gives back main's golden exactly.
- **The gift catalogs** (`gift-catalog`, `gift-learnsets`,
  `rescue-gift-items`) are regenerated with `--content-only --candidate`
  at this branch's merge commit, the way the pointer bump's gate runs them
  (`scripts/pmd-contracts-catalogues.sh`), so they list the ten new pieces.
  Their recorded source commit is this branch's merge commit, which the
  squash merge replaces; the gate compares content only, so the next pointer
  bump passes them or refreshes the header.

## Behavior (decided)

- **Rows the art order does not settle**: shelf tabs (the headboard shelf,
  the peg rail and the nightstand are `storage`, the sconce and the curtains
  `wall-art`, the clock and the book stack `tables` like every surface piece,
  the bench and the chair `seating`, the cushion `rugs`), `interact: 'chest'`
  and one surface slot on the nightstand (as on `dresser`; the clock is
  meant for it), `interact: 'sit'` on the bench and the chair. The sconce's
  glow is steady, `{ color: 0xffe0a0, radius: 16, lift: 0.6 }`, `lamp`'s
  color: a linen shade is a lamp, not a flame.
- **Recipes**: each one spends less than the piece sells for and more than
  the workshop's own cost for it (the spec's two invariants). The book stack
  is decor (sells 12), so it is one paper.
- **English names**: the art order's labels, with two changed so they read
  apart from what exists and what is coming: "Bedroom Chair" (the art order's
  "Table chair") and "Quilted Cushion" (`cushion` is "Cushion", and the
  Emberglow Parlor brings its own floor cushion). Set effect: "moonlight fills
  the room, and everyone dozes off now".
- **"Curtains" is plural**, so its row declares `some` in `ARTICLES` (the
  log says "some Curtains", as it does "some Floor Tiles").
- **The README**: "Shipped" is marked for Snug Burrow and, since they had
  landed unmarked, for Hearthside Kitchen, Brookstone Washroom and Chartroom
  Study too.

## Worth a look

- **`burrow_book_stack`'s measured box is deeper than it is wide** (0.59 wide,
  1.0 deep, 0.38 tall). Its provenance says the master was turned to face +Z.
  If the 3D view shows the books side-on, a `yaw` fit row fixes it. The fit
  audit passes it either way (a surface piece is not held to fill).
- **The 2D rot-1 view of the foot bench**: it turns on a 1×2 footprint with
  its rot-0 picture, and its 14 px art is shallower than a cell's top face.
  The projection audit reports it as `new-art`, as it does for
  `hearth_sink`. 2D comes after 3D in the approval, so this is for the 2D pass.

## Not done here (follow-ups)

- **The api-time redeploy for the Wares catalog.** The server rolls the day's
  stock from `WARES_CATALOG`, so the new rows, scrolls and set flags reach
  players only after api-time is redeployed on a singularity build that
  carries the regenerated `market-items.generated.ts`. Until then the client
  and server rolls disagree on the new rows.
- The run-time remaps of the seven existing members (`bed_double`, `dresser`,
  `bookshelf`, `chair_soft`, `table`, `lamp`, `plant_tall`) are the remap
  ticket's, and `wardrobe_closet`'s re-texture is the operator's.
