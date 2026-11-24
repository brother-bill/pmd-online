# 3D room: wall pieces as lit panels with depth, three as models (#4720, the wall rows)

Room only; a yard has no wall. Each of the 27 `panel` rows of
`FLAT_FURNITURE_3D` now draws in the 3D room as a lit panel standing off the
wall face by its depth class. Its front is the picture and its edges are cut
from the picture's border pixels. `wall_plant_shelf`, `explorer_bag` and
`festival_wind_chime` hang their model on the face, and draw nothing until
it ships. 2D is unchanged, and so is the camp.

## What changed

| File | Change |
|---|---|
| `shared/config/flat-furniture-3d.config.ts` | `flatPanelDepth(def)`: a wall panel's depth class, or null. `flatModelAsk` and `flatPictureHeld` read the `wall` layer as well as floor and rug. The camp still asks for floor and rug rows only (`camp3dPieceModelId`). |
| `shared/config/home-3d.config.ts` | `HOME_3D.wallPanel`: `depth` (`thin` 0.01, `framed` 0.032, `relief` 0.075 world units, where one 2D px is 0.03125), `embed` 0.006 (how far the edges run on into the wall) and `modelDepth` 0.25 (half a cell, the art order's "well under a cell"). `maxGzipBytes` is now 171 KB (below). |
| `view-3d/home/home-3d-layout.ts` | A wall piece carries `panel: { kind, depth }` and its `z` is the panel's front, or it is `pictureless` for a model row. A row the table does not hold (a spec fixture) is the old flat decal at `wallDecalOffset`. `home3dPictureless(piece)` is the one check for a floor or wall piece whose picture never draws. |
| **new** `view-3d/home/home-3d-panel.ts` | `home3dPanelEdges` and `home3dPanelGeometry`. An edge stands on every side of every opaque texel whose neighbor there is clear, so a wreath's ring and a clock's round face get their own outline. Each run along one line in one color is one quad. Each edge wears the first opaque texel inward that is not outline ink (`BOX_INK_MAX`, the box sides' rule), read from the picture itself with its UV held on that texel's center, so front and edges are one material and one draw. Every face carries its true normal and is wound to it. Edges run from the front to `-(depth + embed)`. With the wall's occlusion, every vertex gets `uv1` at its own place on the face. |
| `view-3d/home/home-3d-room.ts` | `home3dPieceMesh` draws a wall panel when `look.wall` hands it the builder. Before the picture is in it draws the rectangle's four edges, then the edges cut from the pixels (`home3dBoxPixels`; where they cannot be read the rectangle stays). The panel is Lambert, receives shadows, casts none, takes the back wall's `aoMap` and is sampled by `crispDecalSampling` over a `Home3dDecalSampling` copy, as floor pieces are. The back wall's occlusion map now reads on uv channel 1, and the wall carries `uv1`, as the floor does. `standSpot` hangs a wall model (`home3dHangModel`), and `placeGhostModel` stands the ghost's model at the wall height. |
| `view-3d/home/home-3d-models.ts` | A wall `model` row's spot: `x` the picture's center, `z` the face, `w` the footprint's width, `maxH` the art's height, `d` the depth cap, `wall.y` the picture's bottom (the 2D wall line's hang height), heading 0. `home3dHangModel` turns the model by its fit row's `yaw`, scales it uniformly to the tightest of the three bounds, puts its back on the face and centers it on the picture across and up. `home3dSpotBase`. |
| `view-3d/home/home-3d-cursor.ts` | The ghost of a panel is the panel (`GHOST_WALL`, no occlusion). A `pictureless` wall piece's ghost is the footprint's fill alone, as a held floor piece's is. |
| `features/home/lib/furniture-3d-coverage.ts` | The room column of a wall panel is `{ kind: 'wall-decal', slotless: false, panel: <depth> }`. The three model rows are `model-pending` with `slot: 'room'` and `pictureless: true` (`model` once shipped). The dev panel does not show `panel` yet, as the flat rows' `pictureless` is not shown either. |
| **new** `view-3d/home/home-3d-panel.spec.ts` | 15 tests: the cut (a ring's hole, ink skipped, one run per color, a clear picture), the geometry's bounds, winding and normals, the occlusion `uv1` (flipped too), depth by class, lit/shadowed/occluded/crisp in a room, the cut once the picture is in, no gap (edges into the wall), the cell pick, the ghost and the camp's flat picture, and the three wall models (spot, placeholder hidden, hung and fitted, never stretched, the ghost's model). |
| Updated specs | `flat-furniture-3d.config.spec.ts` (wall asks, held pictures, `flatPanelDepth`), `furniture-3d-coverage.spec.ts` (every wall row's room column), `home-3d-layout.spec.ts` (a wall piece's z is its depth class), `home-3d-decal.spec.ts` (the panel's sampled copy counts; the "wall picture unchanged" test went, since ticket 5 is now this), `home-3d-chunk.spec.ts` (171 KB). |
| **new** `scripts/stills-wall-panels-3d.cjs`, `docs/review/wall-panels-3d/` | The stills (below). |

## Behavior (decided)

- **No new `Furniture3dKind`.** A panel is still `kind: 'wall'` on the piece
  and `wall-decal` in the coverage; depth is the piece's `panel` field, read
  from the table.
- **`counts()` is unchanged.** `wallDecals` still counts every wall piece,
  panels and model rows alike, so `e2e/tests/home-3d.spec.ts`'s clock is
  still 1 and that spec needed no edit.
- **Depths.** Thin a third of a px, framed about a px, relief about two and
  a half. The room's camera never turns (yaw 0), and at the widest stop any
  stage set may take (±π/4) a relief's hidden strip of wall is no wider than
  its depth, which its edge covers.
- **Panels receive shadows and cast none**, as the walls do. A panel's shadow
  on the wall would mean self-shadowing a face 0.01 to 0.075 in front of
  another, and the ticket asks for "receives".
- **The wall's occlusion moved to uv channel 1**, so the panel can read the
  same map (the fault-1 pattern for the floor). The wall looks the same: its
  `uv1` is a copy of its `uv`.
- **Wall models fit uniformly** inside width × art height × depth cap,
  centered up the picture when the width or the depth binds, and never turned
  by a heading.
- **The panel builder is handed in, not imported, by the shared piece
  builder** (`Home3dPanelWall.build`). With it imported, the camp's chunk
  grew 1,476 B and passed its hard 175 KB ceiling by 167 B. Handed in by the
  room and the ghost, the camp grows 232 B (177,891 → 178,123).
- **Home chunk budget 169 → 171 KB**: `main` measured 172,641 B, this branch
  174,242 B, with the history line in `home-3d.config.ts`.
- **Picking is unchanged.** Wall pieces were never in `standingPieces`; the
  cell pick lands on the face behind a panel, on the panel's own cell (spec).

## Stills

`docs/review/wall-panels-3d/`, from `scripts/stills-wall-panels-3d.cjs` (its
header has the usage) on this branch's e2e build under SwiftShader, at High,
tier-2 main room: `painting_large` at (2,0), `wall_mirror` at (5,0),
`rug_round` at (3,3).

- `after-room.png`: the editor's own framing. The painting's and the mirror's
  frames stand off the wall, their top and side edges catching the window
  light.
- `after-room-close.png`: zoomed in on the wall. The gray line under the
  painting is the art's own last row (an opaque gray row in
  `Painting_Large.None.png`, drawn in 2D too), not a panel edge.

No before stills: the ticket asks for after stills.

## Verification

From `apps/pmd-online/`:

- `pnpm run test:dir src/app/features/home`: 216 files, 6,988 passed, 15 skipped.
- `pnpm run test:dir src/app/shared/config src/app/features/dev-tools`: 92 files, 2,312 passed, 2 skipped.
- `pnpm run lint`: exit 0, 0 errors (142 warnings, as on `main`).
  `pnpm exec eslint . --no-cache` (6 GiB heap): 0 errors, 142 warnings.
- `pnpm run typecheck`: exit 0.
- `pnpm run test` (the full suite, once): exit 0, 1,664 files, 30,215 passed, 17 skipped.
- `pnpm run lint:spelling`: clean after this note.
- e2e, `tests/home-3d.spec.ts` on this branch's bundle
  (`node ../../scripts/fleet-e2e-bundle.mjs pmd-online`): run twice, 15
  passed, 1 failed, 1 did not run each time. The failure is "walks the 3D
  room by real mouse clicks…" ("the click … walked the leader nowhere in 600
  frames"), in an empty room. It fails the same way on `main`'s bundle on
  this box (built from 5c57dc70a's sources, same spec, same error), so this
  branch did not cause it. The serial file then skips the camp click test.
  The test this ticket names (the clock, `wallDecals` = 1) passed.
