# Dev tools "Furniture in 3D": each flat row's verdict, and flower beds in a room

Fleet job 6889, 2026-11-24. Follows #4720 (the flat-furniture table,
`FLAT_FURNITURE_3D`) and #4725 (wall panels with depth): the panel now
reports what that table decided for every floor, rug and wall row.

## What changed

- `furniture3dCoverage` (`features/home/lib/furniture-3d-coverage.ts`) gives
  every row a `verdict: { room, yard }`. For a floor, rug or wall row, each
  place it goes gets one of:
  - `flat`: a lit picture (`slanted` when it is stretched to its footprint);
  - `panel`: a wall panel, with its depth class;
  - `model`: its own slot and whether it shipped, plus the `meanwhile` slot
    when the table names one, or a bed's stage slots (`bed`);
  - `hidden`: nothing in 3D, with the table's `reason`.

  A standing row, or a place the row never goes, is `null`. `rowVerdict`,
  `verdictAwaitsFile` and `hiddenIn3dRow` read it.
  `furniture3dCoverageCounts` adds `verdicts` (one count per kind, each row
  counted once), `verdictModelAwaiting` and `verdictRows`. Today that is 104
  rows: 13 flat, 27 panel, 63 model (10 awaiting a file), 1 hidden
  (`carpet_blossom`).
- **Flower beds in a room fixed.** `roomDraw` used to sample a bed with no
  growth state, so every flower bed showed as `floor-decal` in the room
  column. The room actually stands the stage's model (`home3dModelSpot` via
  `flowerLook`). The bed draw is now one function, `gardenDraw`, shared by
  both columns, so a flower bed's room column is `garden`, the same as its
  yard column. The crop bed is never placed indoors, and the room never
  reads a crop's stage, so `gardenDraw` takes `crops: false` for the room.
  The spec's room-agreement test now places each bed at each of its stages
  and checks `home3dModelSpots`.
- **Panel** (`debug-furniture-3d-panel.component.ts`): a second count line
  (`dev-f3d-verdicts`) gives the verdict totals. A floor, rug or wall row
  says its verdict in each place ("flat picture", "wall panel, framed",
  "model, awaiting its file (scenery_grass_clump stands meanwhile)",
  "hidden in 3D"), and opening a hidden row shows its reason. There is a new
  "Hidden in 3D only" checkbox (`dev-f3d-hidden`) beside "Missing a model
  only". Opening a flat model row lists its own slot and its meanwhile slot,
  each with a View model button, or "Nothing draws until the model is in".
- 13 new keys under `devTools.furniture3d.*`, in `en.json` only, all
  literal. `i18n/translation-state.json` records them (`pnpm run
  i18n:state`; `--check` wanted that).

## Behavior (decided)

- **The two filters add up, they do not narrow.** With both on, the list
  shows rows missing a model OR hidden in 3D. With neither on, it shows
  every row. Narrowing would always be empty: a hidden row never misses a
  model.
- **The clover patch counts as missing a model.** `weeds_clover` stands as
  the shipped grass clump while its own `weeds_clover` slot is still a
  placeholder. `missingModel` and `awaitingFile` now count a flat row whose
  OWN slot waits for its file, so the "Missing a model only" list and the
  count gain that one row (missing 9 → 10, modeled 301 → 300). The file is
  still wanted, so the operator should see it.
- Bed rows keep their "flower stages 5/5 shipped" wording. Their verdict is
  `model`, and the stages already say which slots shipped.
- The hidden reason is shown in English, straight from the config. It is
  the owner's note in `flat-furniture-3d.config.ts`, not a game string.

## Verification

- `pnpm run test:dir src/app/features/home/lib`: 30 files, 2004 tests passed.
  `src/app/features/home` as a whole: 216 files passed.
- `pnpm run test:dir src/app/features/dev-tools`: 36 files, 407 tests passed.
- `pnpm run typecheck`, `pnpm run lint`, `pnpm run i18n:state -- --check`
  and `pnpm run lint:spelling` passed.
- `pnpm run test` (full suite, AOT): 1664 files passed, exit 0.
- No e2e was added or touched.
