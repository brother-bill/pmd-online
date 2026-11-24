# Decorating: Free mode snaps pieces flush, edge to edge and against walls (#4859, part)

A Free drag used to land wherever the pointer let go, on the 1/16-tile
quantum, so a chair set beside a table nearly always stood an art pixel or
two off it. Now a POINTED Free position is pulled flush onto the nearest
edge within a quarter tile, as long as the rules accept it there.

## What changed

- **`snapFreePose(room, def, pose, movingId, rules)`** in
  `shared/lib/home-layout/snap.ts`, a pure function. On each axis, when one of
  the piece's box edges is within `BALANCE.homeFreeSnapTiles` (0.25, new) of a
  target, the piece is pulled onto it. The nearest target on each axis wins,
  and ties go to the first in a fixed order. Targets:
  - the room's edges. Indoors that includes the back wall line (y = 1) for
    anything on the floor. A wall piece takes y = 0, the top of the wall row,
    and the yard has no wall line, so its top edge goes to y = 0;
  - edges of other pieces on the same layer, edge to edge and also aligned
    (left onto left, right onto right);
  - for a surface piece, its host's box edges, from inside only.
  The snapped pose is kept only if `validatePlacement` accepts it, and
  otherwise the pose comes back unchanged. Garden pieces are never snapped.
- **`HomeEditorStore.onQuantum`** calls it in Free with a piece in hand,
  using the store's own placement context (tier, bucket, cap, the yard's
  blocked ground, the plot's cap). `setCursor`, `previewAt` and `placeAt`
  go through `onQuantum`, so mouse, touch, pen and the 3D drag all stick.
  `moveCursor` (keyboard and pad nudges) never snaps and still steps exactly
  1/16 tile, so what a screen reader hears per press is unchanged.
- Specs: `snap.spec.ts`, table-driven (room edges, wall line, wall row,
  yard, edge to edge and aligned, layers, far pieces, nearest target, the
  moving piece, surface hosts, refused snaps, garden, turned boxes, free
  headings). Two store specs (`home-editor.store.spec.ts`: hover, tap and
  click snap, nudges stay exact, Snap mode untouched) and one input-matrix
  case per pointer type (`home-3d-input.matrix.spec.ts`: a 3D drag released
  a hair off a placed table lands flush beside it with tops aligned).

## Behavior (decided)

- **Only neighbors pull.** Another piece's edges are targets only when its
  box is within the same quarter tile on the other axis (touching,
  overlapping or nearly so). In a room laid out on whole tiles there is a
  piece edge on nearly every grid line, so pulling toward every one of them
  would turn Free back into Snap across half of every tile. Room edges and
  the wall line always pull.
- **A host pulls from inside only.** A vase is aligned with its table's
  edges, never pulled flush outside them, because that would leave it off the
  table and refused. A vase pointed a sliver past the edge is pulled back
  onto it (the host is the surface object the vase overlaps most).
- **"Already flush" wins.** A 0 pull is the nearest of all, so a piece
  already flush on one line on an axis is never dragged to another line
  nearby.
- **One validation for both axes.** As the ticket says: the snapped pose is
  tried as a whole, and when it is refused the pointed pose comes back. Each
  axis is not retried on its own.
- **Signature.** The ticket named `snapFreePose(room, def, pose, movingId)`.
  It takes a fifth argument, `rules` (`SnapRules`: `PlacementContext`
  without `room` and `movingInstanceId`). `validatePlacement` needs the tier
  (back-room door, slot cap), the bucket count and the yard's blocked
  ground, and none of those can be derived from the room. A default would
  have judged snaps against a tier the player may not have.
- The 2D view's own pointer path goes through the same store calls, so it
  snaps too. That was not asked for separately, but there is one path.

## Verification

From `apps/pmd-online`: `pnpm run test:dir src/app/shared/lib/home-layout`
(157 passed), `pnpm run test:dir src/app/features/home` (6418 passed,
15 skipped), `pnpm run lint` (exit 0, only warnings that were already
there), `pnpm run typecheck` (exit 0), and `pnpm run test` once (exit 0: 1657 files,
29477 passed, 17 skipped). No e2e spec was added or touched.
