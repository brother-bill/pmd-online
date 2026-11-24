# Decorating: surface readers ask the placement's layer (#4859, groundwork)

This is groundwork for small decor on tables, counters and shelves in 3D.
Behavior does not change. Any reader that asked whether a piece is a
surface piece used to check its furniture row (`def.layer === 'surface'`).
Each one now checks the placement instead (`item.layer === 'surface'`).
Today the two always agree, because loading a layout and a visitor's read
both force a placement's layer to its row's. So nothing a player can build
draws differently, and every golden and existing spec is unchanged.

## What changed

- **The spot plan**: `furniture3dSpotPlan` (`features/home/lib/furniture-3d-fit.ts`).
  A surface placement stands small on its own cell of its host's top, with
  `on`, in the room and the yard alike.
- **The room's model spots**: `home3dModelSpot` (`view-3d/home/home-3d-models.ts`).
  A surface placement asks `roomModelId`.
- **The room's card pieces**: `home3dPiece` (`view-3d/home/home-3d-layout.ts`).
  A surface placement stands as a card on its host's top. It also skips the
  box and turnaround branches, because those read the row's kind, so a box
  row placed on a host still stands as a card there. `furniture3dKind` rule 1
  already says a surface item is a card, and no surface row is a box or a
  turnaround today.
- **The yard slots**: `yardModelSlot` (`view-3d/camp/camp-3d-props.ts`). It
  had no check of its own. It reads `camp3dPieceModelId` and the spot plan,
  so it follows the placement through them.
- **Camp model ids**: `camp3dPieceModelId` (`lib/camp-model-ids.ts`). A
  surface placement asks `roomModelId`.
- **The coverage list**: `furniture-3d-coverage.ts`. The room and yard draws
  are now exported as `furniture3dRoomDraw(def, item)` and
  `furniture3dYardDraw(def, item)`, and each reads the placement it is
  handed. `furniture3dCoverage` hands them the row's own sample placement
  (`sampleItem`), so the list is unchanged. `placeableIn` still asks the
  placement rule about the row's own sample, since no placement rule
  changed.
- **The 2D interior's depth**: `depthFor` (`scenes/interior-set.ts`). A
  surface placement sorts on its host's bottom row in the surface band. The
  fallback band is the placement's layer too.
- **Specs**: one per reader, on a shared fixture in
  `src/testing/decor-on-host.ts` (`decorOnHost`). It places `clay_vase`, an
  object-layer row, with `layer: 'surface'` on a `table` (room) or a
  `plank_table` (yard), and the same row on the floor beside it.
  - `furniture-3d-fit.spec.ts`: the spot plan.
  - `home-3d-models.spec.ts`: the room's model spot.
  - `home-3d-layout.spec.ts`: the card piece, plus `chest` (a box row) as a card.
  - `camp-3d-props.spec.ts`: the yard slot.
  - `camp-model-ids.spec.ts`: camp model ids. `lamp`, an indoor-only row,
    asks `lamp` on a table and nothing at its own layer.
  - `furniture-3d-coverage.spec.ts`: the coverage draws agree with the views.
  - `interior-set.spec.ts`: the 2D depth.

  With the source change reverted, all eight new tests fail.

## Behavior (decided)

- A box or turnaround row placed on a host draws as a card on the top in 3D,
  not as its box or turnaround, so it follows `furniture3dKind`'s "a surface
  item is a card". The model path (`home3dModelSpot`) stands its model there
  as usual. Nothing can reach this case today.
- Readers that ask about a ROW and have no placement were left on
  `def.layer`: the height band (`furniture3dHeightBand`), the fit and scale
  audits (`src/testing/*-audit.ts`) and `hasYardModel`. They describe the
  catalog row, not a placed piece.

## Not done (for the next part of #4859)

- Loading and a visitor's read still force `def.layer`, and the placement
  rule (`validatePlacement`) still refuses a placement whose layer is not its
  row's (`unknown-piece`). Letting an object row onto a table is the next step.
- `furniture3dTuck` and `furniture3dIsTable` read the row only. A seat placed
  on a table would still be tested as a tucking seat.

## Verification

From `apps/pmd-online/`, all green on 2026-11-24:

- `pnpm run test:dir src/app/features/home`: 217 files, 7,793 passed, 15 skipped.
- `pnpm run lint`: exit 0. Its only warnings are existing fixed-px font sizes in files this change does not touch.
- `pnpm run typecheck`: exit 0.
- `pnpm run test`: 1,669 files, 31,124 passed, 17 skipped, exit 0.
- `pnpm run lint:spelling`: exit 0, run after this note was written.
