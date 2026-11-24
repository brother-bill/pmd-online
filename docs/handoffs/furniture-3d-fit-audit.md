# Decorating: the fit audit of every furniture model, and fixes by data

Fleet job 6866, part of #4859, after #4869 (bounds) and #4870 (one fit rule).

## What changed

- **The audit:** `src/testing/furniture-3d-fit-audit.ts`, which needs no
  three.js. It takes every furniture row with a shipped, measured model (247)
  and stands it at rot 0 from `FURNITURE_MODEL_BOUNDS` through
  `furniture3dFit`. For each row it reads the pivot offset, the fill per
  axis, the height against the picture, the leader and the table top, the
  height band, and what held the row down (the picture cap, the table press,
  the row's scale, the row's height cap).
- **The spec:** `features/home/lib/furniture-3d-fit-audit.spec.ts`.
  - Every row meets the thresholds or carries an `exception`: long-axis fill
    at least 0.9, short-axis fill at least 0.6 (or `anchor: 'back'` with the
    short axis as the depth), and the height inside its band.
  - No exception is stale.
  - Each row's numbers match `home3dStandModel`'s real stand to 1e-6, and
    the stood box is centered whatever the pivot.
  - The campfire is centered in the yard even when its mesh is moved off
    its pivot.
  - The owner's named pieces are checked one by one.
  - The doc's generated section is current.
- **The doc:** `docs/review/3d-look/furniture-fit.md`. A hand-written reading
  sits above a section that `pnpm run audit:furniture-fit -- --write`
  generates (`scripts/audit-furniture-fit.ts`). The section holds the census,
  the exceptions by reason, the rows fixed by data, the re-export list and
  every row.
- **Height bands:** `FURNITURE_3D_HEIGHTS.bands` and
  `furniture3dHeightBand(def)` in `furniture-3d-heights.config.ts`, in table
  tops:
  - `top` (0.4 up to the piece's own top),
  - `stool` (0.5 to 1),
  - `seat` (0.5 to 1.5),
  - `surface` (up to 1),
  - `piece` (up to 2.5, which is 1.21 of the leader),
  - `picture` for a tall table, a flat row's model, or a piece of 4 or more
    cells with no top.
- **`Furniture3dFitRow`** gets two fields. `heightCells` caps the height:
  the model is shrunk whole, never pressed, and `furniture3dFit` applies it
  after the row's `scale`. `exception` is the audit's reason in words.
- **`FURNITURE_3D_FIT_ROWS`** is the data. It holds the owner's fixes, 21
  more data fixes (stretches, height caps, `anchor: 'back'`) and 63
  exceptions, which share 9 reasons.
- **Two tooling changes:**
  - `home-3d-chunk.spec.ts`'s importer guard now skips `src/testing/`, which
    is spec support and never in a bundle, as it already skipped specs.
  - `scripts/measure-model-materials.ts` `standScaleFor` passes the fit row,
    so its fitted scale includes `scale` and `heightCells`.

## The owner's named pieces

- `campfire`: its file is centered on its pivot. The fit centers it in the
  room and the yard (it was the yard's old registry-size stand). No data was
  needed.
- `rustic_stool`: `heightCells: 0.85`, so it is a table top high. The two
  other stools that missed the band take the same row.
- `chair_wood` and `lamp`: `heightCells: 1.1` and `stretch: 1`. Each stands
  0.63 of the leader, smaller than its cell.
- `table`: `scale: 0.85` and `stretch: 1`.
- `kitchen_fridge`: `heightCells: 1.75` (the leader's height) and
  `stretch: 1`.
- `patchwork_quilt_bed` (`stretch: 1.5`) and `kotatsu` (`stretch: 2`): the
  topCells press and `heightAllowance` never touched them. Each is a
  near-square model on a 2 × 1 footprint, held by its depth.

## Behavior (decided)

- The height bands and their numbers are mine. The brief named "the heights
  table's bands", but the table had no bands for anything but tables. I
  chose table tops as the unit, so every piece is read against the owner's
  crate-high table.
- "Anchored to a wall" means the row says `anchor: 'back'`. The default
  anchor is `wall` for every piece, so the default cannot be what marks one
  out. A back-wall piece's short-axis pass needs that axis to be its depth.
- A surface piece is held to its height band only. Its fill is the ornament
  rule (`surfaceFill`), not flushness.
- The stretch limit for a data fix is 1.5 on one axis. Past that, a row
  becomes an exception and goes on the re-export list. There are three
  exceptions to the limit:
  - the kotatsu at 2 (named "tiny"; on the re-export list too),
  - the stump tables at 1.6 (both axes alike, which is a scale in plan),
  - none for figures: a Pokémon's shape is never stretched.
- The four "oversized" fixes keep their proportions (`stretch: 1`) and so
  fall short of their cells. They are excepted for the fill. A stretched
  chair would fill the cell again, which is what the owner called oversized.
- The fridge stands at the leader's height (1.75 cells). The chair and the
  lamp stand at 1.1 cells and the table at 0.85 of its fit. These numbers
  are judgment calls. Each is one number in `FURNITURE_3D_FIT_ROWS`.

## Pending owner questions (defaults shipped)

- Q1: are the oversized four the right size now? The chair and the lamp
  stand 0.63 of the leader, the table 0.76 × 0.78 × 0.36 world units, and
  the fridge 1.0 of the leader. Each is a single number to tune.
- Q2: the kotatsu stretched 2 : 1, or left square until a re-export?

## Not done / follow-ups

- No stills, and no look in a browser. The math is proven against
  `home3dStandModel`; a look in the room is still worth it.
- The four "deep" figures (`doll_bulbasaur`, `statue_cyndaquil`,
  `statue_totodile`, `pelipper_post_box`) may be side-on files. Check them
  in the model viewer; a `yaw` cures one that is.
- The re-export list is in the doc (13 models).

## Checks

- `pnpm run test:dir src/app/features/home`: 215 files, 6958 passed and 15
  skipped. One failure on the first run was the lazy-chunk importer guard,
  fixed by having it skip `src/testing/`. The re-run of that spec and the
  audit spec passed: 495 tests.
- `pnpm run test:dir src/app/shared/config/model-registry.spec.ts`: 391
  passed, 2 skipped.
- `pnpm run test:dir scripts/measure-model-materials.spec.ts`: 12 passed.
- `pnpm run lint`: exit 0, with 0 errors and 142 warnings, all of them
  existing `no-fixed-type` warnings.
- `pnpm run lint:spelling`: clean, run after this note and the doc were
  written.
- `pnpm run typecheck`: **fails, and the failure predates this change.**
  - The spec project has 7 errors and the editor project 6. All are in
    `core/services/registry/registry.service.ts`,
    `core/services/transfer/*-transfer.service.ts` and
    `shared/lib/http/pmd-route.spec.ts`: "Property 'headers' is missing
    (Idempotency-Key)".
  - They come from the superproject's #1781 ("Send a route's declared
    request headers in routeRequest and callRoute"). That change made the
    declared headers required, and this app's calls do not send them yet.
  - With this change stashed (`git stash -u`), the spec project's errors are
    byte-identical. The app, e2e and scripts projects are clean.
- `pnpm run test`: **could not run its specs.** `ng test` type-checks the
  spec program first and stops on the same 7 errors. In its place,
  `pnpm run test:dir src` (every unit spec, JIT) passed: 1660 files, 29992
  passed and 17 skipped.
- No e2e spec was added or changed.
