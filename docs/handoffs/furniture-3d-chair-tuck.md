# Decorating: chairs tuck under tables in 3D

Fleet jobs 6873 and 6901, part of #4859 ("chairs tuck under tables"). This
changes drawing only. No placement rule changed, so no older build can
bounce a layout to storage.

## What changed

- **`furniture3dTuck(room, item, def, view)`** in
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

  How far it moves:
  - A seat no taller than the table's top (`furniture3dTopWorld`) goes
    under it by `FURNITURE_3D_FIT.tuckCells` (0.35).
  - A seat taller than the top (a chair with a back) is capped. Its model's
    box stops at the table model's box, the same hair short that flush
    neighbors keep (`footprintFill`). It is pulled up to the table, its back
    never goes under the top, and it is never shrunk. A seat already that
    close does not move.

  If two tables qualify, the one the seat overlaps most wins. A placement
  with the seat's own instance id is never its table, so the editor's piece
  in hand (lifted off its old spot) works.
- **`furniture3dStoodBox(modelId, spot)`** works out a model's stood box
  with no three.js: width, depth and height on the plan, plus its offset
  from the wall anchor. It reads the measured box (`FURNITURE_MODEL_BOUNDS`),
  turns it by the row's `yaw` and the heading, then applies
  `furniture3dFit` and `furniture3dAnchorShift`. The spec checks it against
  the fit audit, seats and tables alike. Two cases fall back to the most the
  fit allows (the whole footprint to `footprintFill`, and the picture's
  height allowance or the row's `heightCells`): a model with no measured
  box, and an own-size model (`furniture3dOwnSize`).
- **The view says how it stands each piece** (`Furniture3dTuckView.stand`,
  giving the model id and picture height, or null for a piece drawn as its
  picture). The lib reads the seat's box and the table's box through it.
  - The room (`home3dTuckStand`) reads each piece's own `home3dModelSpot`.
    A table never tucks, so this does not recurse further.
  - The yard (`yardTuckStand`) reads `camp3dPieceModelId` at `home3dPiece`'s
    height.
  - A table the view draws as its picture counts as filling its footprint.
  - The lib cannot import `view-3d/home` itself, because
    `home-3d-chunk.spec.ts` holds that folder to its lazy chunk's two doors.
- **Wired into the three views:**
  - The room: `home3dModelSpot` moves the spot's `x`/`z`.
  - The room's editor ghost: it asks `home3dModelSpot`, so it stands
    tucked exactly as the placed seat will.
  - The yard: `yardModelSlot` moves the slot's center, on the ground
    height there. The yard's ghost reads the same slot.
  - Walking, collision and the saved placement still use the seat's own
    cell.
- Spec: `features/home/lib/furniture-3d-tuck.spec.ts` (31 tests). It covers:
  - which seats tuck, and stood boxes against the audit (plus the wall
    anchor and the fallback);
  - Snap-mode neighbors from all four sides, seats facing away, gaps and
    corners;
  - desks, counters and chess tables, a tall bar table (no tuck), sofas and
    benches, and a stool exactly at the top (a full tuck);
  - the tall chair: capped at the table model from all four sides, never
    shrunk, against a table drawn as its picture, and not moved when
    already a hair away;
  - Free-mode flush neighbors on the 1/16-tile quantum, including free
    headings, the half-width overlap threshold, a sixteenth short of flush
    or past it, and two tables;
  - the room spot, the room ghost and the yard slot.

## Behavior (decided)

- Option (c), chosen by the operator under the owner's delegation: a chair
  with a back tucks, capped at the table model's side. `chair_wood` keeps
  its height (1.1 cells). How far each seat moves toward a table at rot 0,
  in cells:

  | table | `chair_wood` | `toys_rocking_horse` | stools, stump chairs |
  |---|---|---|---|
  | `table` (its model held at 0.85) | 0.312 | 0.35 | 0.35 |
  | `driftwood_table` | 0.35 | 0.35 | 0.35 |
  | `stump_table_indoors` | 0.108 | 0.296 | 0.35 |
  | `desk_study`, `kitchen_counter` (a 0.5 top) | 0.097 | 0.35 | 0.35 |
  | tables whose model fills the footprint (`dining_table`, `chess_table`, `pool_table`, `kotatsu`, …) | 0.097 | 0.285 | 0.35 |

  Under a table whose model fills its footprint, the chair moves about a
  tenth of a cell. It then stands flush against the table instead of a
  visible gap away, but its seat does not go under. Its back already
  reaches the table's edge, so a deeper tuck would push the back through
  the top.
- A free heading tucks by its nearest quarter-turn, along the edge's
  normal. It never moves diagonally.
- "Flush" means within 1e-6 cells. Snap's whole tiles and Free's 1/16-tile
  quantum are both exact, and Free's edge snap (`snapFreePose`) lands
  pieces exactly flush.

## Not done / follow-ups

- No look in a browser and no stills. The math is unit-tested and the
  views' spots are checked. A look in the room at a chair and a stool
  pulled up to the table is still worth doing.
- The cap treats a model as its box. A table with a thin top over a narrow
  base (a pedestal table) has room under the top that a box does not show,
  so a chair stops at the top's edge there too. That is the safe side.
- The room's yard (an outdoor `RoomLayout` in the home view) draws chairs
  as pictures, not models, so the tuck only shows there for a model that
  stands (`home3dYardStandsModel`). The camp's yard stands them as models
  and tucks them.

## Checks

- `origin/main` was merged first (#4878's 3D scale standard). Three files
  had import conflicts, resolved by keeping both sides.
- `pnpm run test:dir src/app/features/home`: 217 files, 7785 passed and
  15 skipped.
- `pnpm run lint`: exit 0, with 0 errors and 142 warnings (the existing
  `no-fixed-type` ones). No run-time import cycles.
- `pnpm run typecheck`: exit 0, all five projects.
- `pnpm run test` (full suite): 1669 files, 31116 passed and 17 skipped.
- `pnpm run lint:spelling`: clean, run after this note was written.
- No e2e spec was added or run. This is drawing math, covered by unit specs.
