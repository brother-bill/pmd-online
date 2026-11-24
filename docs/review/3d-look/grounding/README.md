# Furniture models on what is under them (2026-11-24)

The owner, on 2026-11-23, about a 3D home room dressed for the title film:
"random plants placed that dont match much, some plants / pot floats in the
air it seems."

## What floated, and why

No model stood off the floor. `scripts/capture-home-3d-grounding.cjs` read
every standing model's lowest point in the browser
(`__pmdTestApi.home3d.modelSupports()`): the title film's `home` beat, every
plant and pot row on the floor, and every surface row on a `table`. All 62
models came out at a gap of 0 to their support, before the fix and after it.
The real files agree: each plant's lowest vertices are its pot's base, at the
file's `min.y`.

What made them read as floating was the **contact shadow**. A piece drawn as
a model kept its 2D picture's blob (`home3dPiece`'s `shadow`, from
`shadowBox`), which lies on the picture's contact line at the FRONT of its
footprint, where the sprite's feet are. The model stands on the middle of the
footprint (`furniture3dFit`), or against the wall behind it
(`furniture3dAnchorShift`). So:

- `plant_tall`, two cells deep for its 2D height, stood a whole cell behind
  its shadow. In the title film's room both palms on the back wall have a
  dark patch on the floor in front of them, and the pots look lifted off it.
- Every 1×1 pot against the back wall stood a little behind its own blob.

The yard (`Camp3dProps`) did the same for its fitted models.

## The fix

A model's blob is its own: `home3dModelBlob` lays it under the middle of the
model's base, at `HOME_3D.contactShadow.modelShare` (0.75, the share the 2D
blob takes of its footprint's width) of the model's width and depth as it
stands, turned with it. The room (`Home3dRoom.layShadows`), the editor's ghost
(`Home3dCursor.placeGhost`) and the yard (`Camp3dProps.standBlob`) all read
it. A piece still drawn as its picture (no model yet, or a miss) keeps the
picture's blob.

`home-3d-grounding.spec.ts` stands every object row (in the middle, in the
back-left corner, a quarter-turn and on a free heading) and every surface row
on every host through the room itself, and holds each model's lowest point
to its support, the floor or its host's top, within a thousandth of a cell,
and each blob to the middle of its model's base.

## Captures

The title film's `home` beat (`scripts/title-capture/edit.json`), the 3D
editor at the stage camera, SwiftShader, 1600×900:

| before | after |
|---|---|
| ![before](title-home-before.jpg) | ![after](title-home-after.jpg) |

The plant and pot rows on the floor (the corner `plant_tall`, left, stood a
cell behind its shadow):

| before | after |
|---|---|
| ![before](plants-before.jpg) | ![after](plants-after.jpg) |

Reproduce: `pnpm run e2e:build`, `pnpm run e2e:serve`, then
`node scripts/capture-home-3d-grounding.cjs http://127.0.0.1:4201 <outDir>`.

## Not changed here

- The owner's "random plants placed that dont match much" is the beat's
  piece list, a casting call for the title film, not a 3D bug.
- A surface piece whose host has no model standing (its file missed or
  timed out) stands table-high (`FURNITURE_3D_SURFACE_FALLBACK_Y`), not on
  the host's picture. Every host and every surface row has a shipped model
  today, so this only shows on a failed download.
