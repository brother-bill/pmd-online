# 3D camp and room: floor and rug rows stand their model, or nothing (#4720 fault 2)

A floor or rug row with something standing in its art (the picnic blanket's
basket, a cushion, a weed patch) no longer draws a flat picture of a standing
thing in 3D. In the camp and in the room it stands its model, fitted to its
footprint and held to a height cap of its own. Until a model stands it draws
nothing, and that includes the time while the model loads. A row hidden in
3D draws nothing either, and its cells still take the editor's pick. 2D is
unchanged.

## What changed

| File | Change |
|---|---|
| `shared/config/flat-furniture-3d.config.ts` | `flatModelAsk(def)`: the slot a view asks for a floor or rug `model` row. That is `flatModelSlot` when a slot stands now, else the row's own placeholder slot. `flatPictureHeld(def)`: a floor or rug `model` or `hidden` row, whose picture never draws. `flatPictureSlanted(def)` and `{ kind: 'flat', slanted: true }` mark `rug_round` and `fiber_mat`. |
| `features/home/config/furniture-3d-heights.config.ts` | `FURNITURE_3D_HEIGHTS.flatModelCells`, one cap per floor and rug `model` row (from the art order's height guides), and `furniture3dFlatModelWorld(def)`. |
| `features/home/lib/camp-model-ids.ts` | `camp3dPieceModelId` returns `flatModelAsk(def)` for a floor or rug row. `camp3dPrefetchModelIds` follows through it. |
| `view-3d/home/home-3d-layout.ts` | A floor piece of a held row carries `pictureless: true`. A slanted row's picture is stretched to its footprint's depth and centered on it. |
| `view-3d/home/home-3d-models.ts` | `home3dModelSpot` stands a flat row as it stands an object row, with `flat: true` and `maxH` from the cap (no longer the picture's height, which for a flat picture is its depth). `home3dYardStandsModel(spot)`: the room's yard stands a flower bed or a flat row's model. |
| `view-3d/home/home-3d-room.ts`, `home-3d-scene.ts` | A `pictureless` piece loads no picture, and its material never shows. The room's yard and its ghost stand flat models too. |
| `view-3d/home/home-3d-cursor.ts` | A `pictureless` piece in hand is never drawn as its picture: its model once one comes, else the footprint's fill only. |
| `view-3d/camp/camp-3d-props.ts` | `yardModelSlot`: a flat row's slot is `fitted` (its row's own size ignored, as the room fits it), `maxH` its cap, `spot.flat`. A `pictureless` piece's mesh never joins the group and loads no art, so on a miss nothing returns. `counts().pieces` leaves it out. |
| `features/home/lib/furniture-3d-coverage.ts` | The room and yard columns name a flat row's slot (`model` / `model-pending`, `pictureless: true`). The hidden row is `{ kind: 'floor-decal', slotless: false, pictureless: true }`. The panel does not show the new flag yet: its new categories are ticket 6's. |
| `features/home/services/home-editor.store.ts` | `putBackHiddenIn3d` puts back only a PALETTE piece. A lifted hidden piece stays in hand (see below). |
| **new** `view-3d/flat-pieces-3d.spec.ts` | 20 tests: caps, both views' slots and fits, the picture held while loading, after a miss and with a model in, the hidden row, the cell pick, the cursor, the slant, and the coverage list. |
| **new** `scripts/stills-flat-models-3d.mjs` | The review stills (below). |
| Updated specs | `flat-furniture-3d.config.spec.ts` (the helpers; the "inert" test is now a placeholder test), `camp-3d-props.spec.ts`, `camp-3d-decal.spec.ts` (fault 1's checks now use `floor_tiles`, since the blanket has no picture any more), `home-3d-flowers.spec.ts`, `furniture-3d-coverage.spec.ts`, `home-editor.store.spec.ts`. |

## Behavior (decided)

- **The view asks for the own slot while it is a placeholder** (`flatModelAsk`),
  not only `flatModelSlot`, which returns null then. In production nothing
  changes: the library makes no request for a placeholder and stands
  nothing, and the prefetch skips unshipped rows. The difference is that the
  camp's model preview (`pmd:model-preview`) and the room's staging server
  (`?assets=`) can stand a staged file, which is "the placeholder path" the
  stills use. One limit: `weeds_clover` asks for the shipped clump while its
  own slot is a placeholder, so a preview of its own slot is not seen until
  it ships.
- **Caps** (cells): `picnic_blanket` 0.5, `flowerbed` 0.67, `weeds` and
  `weeds_clover` 0.5, `fairy_ring` and the three cushions 0.25. Each is a
  `maxH`, under the fit's 1.15 allowance, never a press: a clump is never
  squashed.
- **A lifted hidden piece stays in hand in 3D.** The ticket says it "can be
  lifted, moved or stored", and the previous pass (`home-editor-3d-hidden-rows.md`)
  put it back on its cell. The palette still leaves hidden rows out, and a
  palette piece in hand still goes back into the Bag with its line.
- **The room's yard now stands flat models**, as the camp does, where it
  used to stand only flower beds.
- **Slanted rugs.** I checked both against their art (CDN `objects/`).
  `Rug_Round` is concentric rings drawn as 4:3 ellipses, a circle at the 2D
  view's slant. `Crafted_Fiber_Mat` is a square mat whose far edge is drawn
  narrower and whose front edge shows its thickness. Both now fill their
  footprints (2×2 and 1×1). `rug_long` (48×14 on 3×1) and the rest keep
  their art's depth.
- **Wall `model` rows** (`wall_plant_shelf`, `explorer_bag`,
  `festival_wind_chime`) are not touched. Wall pieces are the wall ticket's.

## Stills: NOT committed

`scripts/stills-flat-models-3d.mjs` makes them (header has the usage) from
the e2e build under SwiftShader, on the forest camp at tier 2 by day:

- `models-camp-pending.png`: the blanket's slot is a placeholder, so nothing
  stands for it. The two weeds are grass clumps, and the fiber mat lies square
  on its cell.
- `models-camp-shipped.png`: the same yard after a reload with
  `pmd:model-preview = picnic_blanket`, its file answered by a test model the
  script builds (a checkered cloth, a basket and a plate).
- `models-room.png`: `rug_round` stretched round on its 2×2, with the
  `cushion` (a placeholder) drawn as nothing.

The first run wrote `models-camp-pending.png`, and it showed exactly that:
two clumps, no blanket, and the mat square beside the campfire. It then
timed out on the reload, the second still. A second run timed out taking
the first screenshot, while lint was using the box's CPU. Its cleanup also
deleted the first still, and the job's time ran out before a third run.
Nothing went into `docs/review/flat-pieces-3d/`. Run the script on a quiet
box (`PROBE_PRESET=medium` is quicker under SwiftShader) and commit the
three files.

## Verification

From `apps/pmd-online/`, on this branch:

- `pnpm run test:dir src/app/features/home`: 210 files, 6,375 passed, 15 skipped.
- `pnpm run test:dir src/app/shared/config`: 53 files, 1,689 passed, 2 skipped.
- `pnpm run lint`: exit 0.
- `pnpm run typecheck`: exit 0.
- `pnpm run lint:spelling`: clean after this note.
- `pnpm run test` (the full suite): started, but not finished when the job
  ended (one worker, memory-limited). Its result is not known.
- `pnpm exec eslint . --no-cache`: not run (out of time). This change edits
  exported types in `src/app/features/home` and `src/app/shared/config`, but
  not `src/app/shared/**` libraries' public shapes beyond new optional
  fields, nor `eslint-rules/` or the lockfile.
- No e2e spec was added or changed.
