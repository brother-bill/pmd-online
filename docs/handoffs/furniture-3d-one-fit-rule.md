# Decorating: one 3D fit rule, room and yard

Fleet job 6849, part of #4859. Owner, 2026-11-24: "can nothing sit flush
next to each other?"

## What changed

- `FURNITURE_3D_FIT.footprintFill` went from 0.92 to 0.99
  (`features/home/lib/furniture-3d-fit.ts`). Two neighbors now leave 1% of
  a cell between them: they read as flush, and their faces never meet, so
  they do not z-fight.
- Per-axis fill: `FURNITURE_3D_FIT.maxStretch` is 1.1. After the uniform
  fit, `furniture3dFit` stretches each footprint axis the model falls short
  of, up to that cap. A row's `stretch` can lower the cap, and 1 turns it
  off. Height is never stretched. The stretch applies only on a
  quarter-turn heading, where the footprint's axes are the model's own. A
  free heading (doc 73) keeps the uniform fit. `furniture3dFit` now also
  returns `stretchX` and `stretchZ`, and `scale` is still the uniform
  scale, so the materials script reads what it read before.
- Wall anchoring: `furniture3dSpotPlan` gives every indoor floor piece a
  `walls` value (`furniture3dWalls`: `back` when its top edge is on row 1,
  `left` when x = 0, `right` when x + w = room.w). `home3dStandModel` moves
  the model's box against those walls (`furniture3dAnchorShift`), at the
  same small gap from the wall that the fill leaves from a neighbor, so a
  model that already fills its footprint does not move. The heading makes
  no difference. A footprint touching both side walls stays centered
  between them. Outdoors nothing is anchored. `Home3dModelSpot.walls`
  carries the value, and `home3dModelShapeKey` includes it, so the
  editor's ghost re-stands when it moves onto a wall or off one.
- The yard: `yardModelSlot` now marks every furniture slot `fitted`, and
  `camp3dStandYardModel` stands each one through `home3dStandModel`,
  centered on its box, as the room does. Three kinds still stand at their
  registry size: flower beds and crop beds (one plant a cell), and rows
  marked `ownSize`.
- New `features/home/config/furniture-3d-fit.config.ts`:
  `FURNITURE_3D_FIT_ROWS`, each model's `{ yaw?, scale?, stretch?,
  anchor?, ownSize? }`, plus `furniture3dFitRow(id)`.
  `HOME_3D_MODEL_FRONT_YAW` became the `yaw` of five rows there (bed,
  table, chair_wood, lamp, bookshelf) and no longer exists as a name.
  `fence` is the first `ownSize` row. `HOME_3D_MODEL_GRADE` stays in
  `home-3d-models.ts`.
- Placement rules, the 2D view and the saved data are unchanged.

## Goldens that moved

- `home-3d-models.spec.ts`: the low table's width is now
  `spot.w * footprintFill` (0.99, was a literal 0.92).
- `camp-3d-props.spec.ts`:
  - the bench's slot (on the grid and off it) now carries `spot` and
    `fitted: true`;
  - the bench's heading is read off its holder's turn group
    (`children[0]`), as in the room;
  - a disposed fitted model leaves the props with its holder;
  - the faded bench's mesh is found by traverse;
  - `stump_table` is now `fitted`;
  - the driftwood table's top is `0.3 * 0.99` (was `0.3 * 0.92`).
- `camp-3d-effects.spec.ts`: the rock is checked on the world turn the
  model shows (the rock after the heading), because the heading now sits
  inside the holder and the rock turns the holder about its feet.

New specs: `furniture-3d-fit.spec.ts` (fill, stretch, wall reading, anchor
shift, the rows table), and the "one fit rule" block in
`home-3d-models.spec.ts` (two counters a hair apart, the stretch under each
quarter-turn, a shelf against the back wall, a narrow piece against each
side wall, the ghost's shape key).

## Behavior (decided)

- The anchor values are spelled `'center' | 'wall' | 'back'`, not the
  brief's `'centre'`: the owner wants American English everywhere, and
  nothing used the type yet.
- `wall` is the default anchor. `back` reaches the back wall only, and
  `center` ignores walls.
- `scale` on a row multiplies the fitted uniform scale. No row uses it yet.
- A wall-anchored model keeps the fill's half-gap from the wall plane.
  Without it, a model filling its footprint would sit exactly on the wall
  face and z-fight with it.
- No stretch on free headings: there, stretching along the footprint axes
  would shear the model.
- An `ownSize` row that has no registry size (`ModelRow.fitted`) is still
  fitted, because it has nothing else to stand by.

## Pending owner questions (defaults shipped)

- Q1: `maxStretch` 1.1. Setting it to 1.0 turns the stretch off.
- Q2: the fence at its own size. Remove `ownSize` from its row to fit it
  like everything else.

## Not done / follow-ups

- No before and after stills (`scripts/capture-home-3d-perspective.cjs`):
  that needs a served build and a browser, and this job did not run one.
  The stand-level specs cover the math.
- `scripts/measure-model-materials.ts` `standScaleFor` still reports
  yard-only rows (the anvil, say) at `source: 'row'`. The yard now fits
  them, so their texel density in `docs/review/3d-look/model-materials.md`
  is measured at the registry size, not the size they stand at. Changing
  that means a re-run against the CDN.
- The model viewer's "as placed" pair still labels the registry-size copy
  as the yard's (`ModelViewerRequest.placed`). For a fitted yard row it now
  matches the room's fit instead.

## Checks

- `pnpm run test:dir src/app/features/home`: 213 files, 6418 passed,
  15 skipped.
- `pnpm run test:dir src/app/features/dev-tools/lib/model-viewer`:
  47 passed.
- `pnpm run test:dir scripts/measure-model-materials.spec.ts`: 12 passed.
- `pnpm run lint` and `pnpm run typecheck`: clean.
- `pnpm run test` (full suite): 1656 files, 29385 passed, 17 skipped.
