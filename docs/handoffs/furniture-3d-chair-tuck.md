# Decorating: chairs tuck under tables in 3D

Fleet job 6873, part of #4859 ("chairs tuck under tables"). This changes
drawing only. No placement rule changed, so no older build can bounce a
layout to storage.

## What changed

- **`furniture3dTuck(room, item, def, seat)`** in
  `features/home/lib/furniture-3d-fit.ts` returns `{ col, row, under }`, a
  shift of the model's spot in cells plus the table's instance id, or null.
  A seat tucks when all of these hold:
  - It is a tucking seat (`furniture3dTucks`): layer `object`,
    `interact: 'sit'`, category `seating`, size `small`, and no `sofa` or
    `beanbag` in its id.
  - Its front edge is flush with the edge of a table-class piece
    (`furniture3dIsTable`, never `furniture3dIsTall`). The front comes from
    the seat's nearest quarter-turn. Edges are compared on the turned
    footprint box (`footprintSize`).
  - The two edges overlap sideways by at least half the seat's width along
    them.
  - Its stood height is no taller than the table's top
    (`furniture3dTopWorld`). If it is taller, there is no tuck at all.

  The move is `FURNITURE_3D_FIT.tuckCells` (0.35) toward the table. If two
  tables qualify, the one the seat overlaps most wins. A placement with the
  seat's own instance id is never its table, so the editor's piece in hand
  (lifted off its old spot) works.
- **`furniture3dStoodHeight(modelId, spot)`** works out how tall a model
  stands, with no three.js: its measured box (`FURNITURE_MODEL_BOUNDS`),
  turned by its row's `yaw` and the heading, through `furniture3dFit`. The
  spec checks it against the fit audit. A model with no measured box falls
  back to the tallest the fit allows (its picture's allowance, or the row's
  `heightCells` if lower).
- **Wired into the three views:**
  - The room: `home3dModelSpot` moves the spot's `x`/`z`.
  - The room's editor ghost: it asks `home3dModelSpot`, so it stands
    tucked exactly as the placed seat will.
  - The yard: `yardModelSlot` moves the slot's center, on the ground
    height there. The yard's ghost reads the same slot.
  - Walking, collision and the saved placement still use the seat's own
    cell.
- `seat` (`{ modelId, maxH, defs? }`) is passed in by the view, not looked
  up by the lib. The lib cannot import `view-3d/home` (`home3dPiece`),
  because `home-3d-chunk.spec.ts` holds that folder to its lazy chunk's two
  doors. The yard's model id can also differ from the room's.
- Spec: `features/home/lib/furniture-3d-tuck.spec.ts` (25 tests). It covers
  which seats tuck; stood heights against the audit; Snap-mode neighbors
  from all four sides; seats facing away; gaps and corners; desks, counters
  and chess tables; a tall bar table (no tuck); a chair taller than the top
  (no tuck); a stool exactly at the top (tucks); sofas and benches;
  Free-mode flush neighbors on the quantum, including free headings; the
  half-width overlap threshold; a sixteenth short of flush or past it; two
  tables; and the room spot, room ghost and yard slot.

## Behavior (decided)

- "The chair's top" is the whole model's stood height, its back included,
  read literally from the brief. Today's seats:

  | seat | stands (world) | tucks under a 0.425 top? |
  |---|---|---|
  | `rustic_stool`, `pokeball_stool`, `cottage_mushroom_stool` | 0.425 | yes |
  | `stump_chair`, `stump_chair_indoors` | 0.335 | yes |
  | `cottage_log_stool` | 0.267 | yes |
  | `toys_rocking_horse` | 0.446 | no |
  | `chair_wood` | 0.550 | **no** |

  A desk or counter top (0.5) also takes the rocking horse, but not
  `chair_wood`.
- A free heading tucks by its nearest quarter-turn, along the edge's
  normal. It never moves diagonally.
- "Flush" means within 1e-6 cells. Snap's whole tiles and Free's 1/16-tile
  quantum are both exact, and Free's edge snap (`snapFreePose`) lands
  pieces exactly flush.

## Pending owner question (default shipped)

- `chair_wood`, the house chair, does not tuck, because it stands 1.1 cells
  (0.55), over the crate-high table top. Its back would go through the top.
  There are two ways to make it tuck:
  - (a) Lower its `heightCells` to 0.85. It would then tuck like the
    stools, at a stool's height.
  - (b) Let a chair with a back tuck too, capped so its box stops at the
    table model's edge (that would need the table's measured box).

  Shipped: neither, as the brief reads.

## Not done / follow-ups

- No look in a browser and no stills. The math is unit-tested and the
  views' spots are checked. A look in the room at a stool pulled up to the
  table is still worth doing.
- The room's yard (an outdoor `RoomLayout` in the home view) draws chairs
  as pictures, not models, so the tuck only shows there for a model that
  stands (`home3dYardStandsModel`). The camp's yard stands them as models
  and tucks them.

## Checks

- `pnpm run test:dir src/app/features/home`: 217 files, 7014 passed and
  15 skipped. The first run caught the lib importing `view-3d/home`
  (`home-3d-chunk.spec.ts`), which was fixed by having the views pass
  `seat`.
- `pnpm run lint`: exit 0, with 0 errors and 142 warnings (the existing
  `no-fixed-type` ones). No run-time import cycles.
- `pnpm run typecheck`: exit 0, all five projects.
- `pnpm run test` (full suite): 1665 files, 30243 passed and 17 skipped.
- `pnpm run lint:spelling`: clean, run after this note was written.
- No e2e spec was added or run. This is drawing math, covered by unit specs.
