# 3D home room: potted plants and pots that seemed to float

Fleet job 6814. Owner, 2026-11-23, on a 3D home room dressed for the title
film: "random plants placed that dont match much, some plants / pot floats in
the air it seems."

## What was wrong

No model stood off its support. Measured in the browser on the e2e build
(`__pmdTestApi.home3d.modelSupports()`, new): the title film's `home` beat,
every plant and pot row on the floor and every surface row on a `table`, 62
models in all, each at a gap of 0. The CDN files agree: each plant's lowest
vertices are its pot's base.

The float came from the **contact shadow**. A piece drawn as a model kept its
2D picture's blob, which lies on the picture's contact line at the FRONT of
the footprint. The model stands on the footprint's middle, or against the
wall behind it. `plant_tall` (1×2) stood a whole cell behind its shadow, and
every pot against the back wall a little behind its own. The yard did the
same.

## What changed

- `home3dStandModel` records the stood model's base on its holder.
  `home3dModelBlob(holder)` (`home-3d-models.ts`) turns that into the model's
  own blob: under the middle of its base,
  `HOME_3D.contactShadow.modelShare` (0.75) of its width and depth, turned
  with it.
- The room (`Home3dRoom.layShadows`), the editor's ghost
  (`Home3dCursor.placeGhost`) and the yard (`Camp3dProps.standBlob`) lay that
  blob for a piece a model stands for. A piece drawn as its picture (still
  loading, or a miss) keeps the picture's blob.
- The yard's `swapIn` now merges the holder's own `userData` instead of
  replacing it, so the recorded base survives, and it re-lays the blobs when a
  yard model lands.
- New probe: `__pmdTestApi.home3d.modelSupports()`. For every standing model
  it gives the lowest point and its support (0, or the host model's top).
- New capture: `scripts/capture-home-3d-grounding.cjs` (indexed in
  `scripts/README.md`). Before and after captures and the write-up are in
  `docs/review/3d-look/grounding/`.

## Specs

- `view-3d/home/home-3d-grounding.spec.ts` (252 tests) runs through the room
  itself, on a file the size of each measured box with the library's scale
  and lift:
  - every object row with a shipped model, in the middle, in the back-left
    corner, on a quarter-turn and on a free heading: its lowest point on the
    floor within a thousandth of a cell, and its blob on the middle of its
    base;
  - every surface row on every host (34), on the host's first and last cell:
    its lowest point on the host model's top, over the host;
  - `plant_tall`'s blob under the plant, the picture's again on a miss, and
    following a move.
- `camp-3d-props.spec.ts`: a fitted yard model's blob under its base.
- `home-3d-ghost-model.spec.ts`: the ghost's blob moves under its model once
  the model lands.
- With the fix reverted, the grounding spec fails on every object row and the
  yard spec fails, so it is the blob they pin.

## Behavior (decided)

- A model's blob takes the share of the model that the 2D blob takes of the
  footprint's width (0.75), on both axes. The 2D blob is fixed at 0.375 of a
  cell deep, which a model cannot use: a deep model (a bed) would get a strip
  along its front.
- The fallback shadow is the picture's. No model means the picture is
  showing, so its own blob stays under it.

## Not done

- "Random plants placed that dont match much" is a casting call about the
  film's piece list (`scripts/title-capture/edit.json`, `shots.home.pieces`).
  It is not a renderer bug, so the list is unchanged.
- A surface piece whose host has no model standing (its download missed or
  timed out) still stands table-high (`FURNITURE_3D_SURFACE_FALLBACK_Y`), not
  on the host's picture. Every host and surface row has a shipped model today.

## Verification

- `pnpm run test:dir src/app/features/home`: 216 files, 7,227 tests passed.
- `pnpm run test`: 1,664 files, 30,456 tests passed (17 skipped).
- `pnpm run lint` (with spelling) and `pnpm run typecheck`: clean.
- Captures: e2e build served by `e2e:serve`, the capture script on
  SwiftShader. No Playwright spec was added or run.
