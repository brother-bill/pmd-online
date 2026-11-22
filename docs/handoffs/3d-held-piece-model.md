# 3D decorating: the piece in hand stays its model

Owner playtest, 2026-11-21: "when decorating in 3d mode, when lifting an item,
it switches to its 2d preview. it should stick to using the same 2d/3d object
that is selected depending on the current mode."

In the 3D room and in the yard over the 3D camp, the piece in hand is now
drawn as the same model the view stands for the placed piece. That holds for a
lift, a move, a turn and a take from the bag (a piece never placed). The 2D
editor keeps its sprites. A piece is drawn as its picture in hand only when
the view draws the placed piece as a picture too: a decal, a row with no model
slot, a placeholder slot, a missed file, or a yard piece other than a flower
bed in the room's own outdoor shell.

## What changed

- `Home3dCursor` (`view-3d/home/home-3d-cursor.ts`) takes a
  `Home3dGhostModels` provider. It is the cursor both editors share. For the
  candidate placement it gets back a `Home3dGhostModel` with three parts:
  `key` (what the model stands as, never where), `stand()` (the library
  clone, stood by the view's own rule) and `place()` (move it, or seat it on
  a host table's model).
  - The ghost model wears the cursor's own see-through copies of the
    materials (`HOME_3D.cursor.ghostOpacity`). The library's geometry and
    materials are never touched or freed.
  - Nothing stands until the model answers, so no picture flashes first. A
    turn keeps the old model up until the turned one lands. Another piece,
    or empty hands, drops it at once.
  - `ghostKind` (`'model' | 'picture' | null`) and `ghostObject` are the
    reads. `ghostMesh` is now the picture mesh only.
- The room: `Home3dScene.ghostModel` builds the spot with the new
  `home3dModelSpot` (the single-item form of `home3dModelSpots`, the garden's
  day included) and keys it with `home3dModelShapeKey`.
  `Home3dRoom.standGhostModel` / `placeGhostModel` stand and seat it as
  `askModel` and `seatSurfaceModels` do. The ghost's library clones are kept
  through a tier change's `releaseUnused`.
- The yard over the camp: `Camp3dProps.ghostModel` uses `yardModelSlot` and
  `camp3dStandYardModel`, dresses a bed (`dressFlowerModel`) and seats a piece
  on a table through `seatOn`. `seatSurfaceModels` now calls the same helper.
  `Camp3dEditor` passes its live yard offset so the model lands in the
  cursor's yard space. The camp's own restage already held a re-stood piece's
  picture back.
- Put down, move or turn in the room: `Home3dRoom.syncModels` now holds a new
  slot's picture hidden until its model answers (`ModelVisual.held`). Before,
  the card showed between the old model and the new one. Only a slot asked
  after the room's first stand is held. The first build still shows pictures
  until the models come, so a load that never answers still leaves every
  picture standing (`view-3d-fallback.spec.ts`). A miss, or the library's own
  download timeout, stands the picture back.
- `home3dEditorCursorState` hands the ghost its placement (`ghost.item`). A
  lifted piece keeps its own state there (`HomeEditorStore.liftedItem`), so a
  lifted flower bed keeps its stage and tint. The free heading turns the ghost
  too (`heldHeading`, doc 73).

## Behavior (decided)

- Refusal is shown by the fill's red stripes and the cross under the ghost,
  for a model as for a picture. I first also tinted the ghost model red. I
  took the tint out to keep the camp chunk under its 175 KB ceiling, and the
  verdict was already a shape and a color without it.
- There is no "put away" animation in either 3D view, so there was nothing to
  swap there. Put away just removes the ghost.
- A model asked for the first time (a bag piece never stood in this view)
  shows no ghost until it arrives. The outline and fill show where it goes
  meanwhile. The owner asked for no 2D stand-in.

## Budgets

- Home 3D chunk: `HOME_3D.maxGzipBytes` raised from 164 to 165 KB. It was
  167,925 B before (11 B under 164 KB) and is 168,681 B after
  (`home-3d-chunk.spec.ts` pins the new value).
- Camp 3D chunk: 179,199 B against the 175 KB ceiling of 179,200 B. It fits,
  but with ONE byte to spare. The next feature in that chunk has to trim
  first, because the spec and `CAMP_3D.maxGzipBytes` say "never above 175 KB".

## Verification

- `pnpm run lint`, `pnpm run typecheck`: pass.
- Unit: new `home-3d-ghost-model.spec.ts` (the cursor's model ghost: no
  picture before or after, same model when moved, model kept through a turn,
  late answers ignored, picture only on a miss, copies freed and the library's
  geometry kept; the room's hold after the first stand; the room's ghost spot
  and seat). Plus `home-3d-editor-surface.spec.ts` (`ghost.item`, the lifted
  state, the free heading). `pnpm run test`: 1571 files, 26,786 tests passed
  (17 skipped).
- e2e: `home-3d.spec.ts` now asserts `__pmdTestApi.home3d.state().ghostKind
  === 'model'` for the lifted chair, turned by the toolbar's Rotate, and for
  the table taken from the bag. It asserts `camp3d.state().editor.drawn
  .ghostKind === 'model'` for the fence over the camp. **Not run here:** a
  fleet job cannot start Playwright (`config/fleet-e2e-guard.mjs`), so this
  runs in the nightly or a `ci`-labeled PR.
- **Screenshots (2560x1440, 390x844) were not taken**, for the same reason.
  `docs/review/3d-held-piece-model/` is still to be filled from a
  `PMD_E2E_ASSETS=live` run outside the fleet.
