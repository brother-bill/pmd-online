# Yard editor over the 3D camp: a click lands on the ghost's cell

`e2e/tests/home-3d.spec.ts:429` ("the yard is edited over the 3D camp …")
failed about half its runs at line 539. The test hovers yard cell (3, 4),
clicks the same point, and the fence lands on (4, 4).

Base: `785e6a166` (`main`).

## Cause: a product bug (option a), plus a small race in the spec

- **The product bug.** With a piece in hand, a hover previews it on the cell
  under the pointer, and that preview moves the store's cursor
  (`HomeEditorStore.previewAt`). In editor mode the camp camera follows the
  cursor (`Camp3dEditor.followTarget` → `StageSetCamera.step`). A yard cell
  is 0.5 world units (`HOME_3D.cellWorld`), and so is the follow's dead zone
  (`STAGE_SET_CAMERA.followDeadZone`). The cursor moving from (1, 4), where
  the keyboard placement left it, to (3, 4) is 1 unit, so the camera eased
  0.5 units: exactly one cell, toward the cursor. The pointer stayed still,
  so the yard slid under it. The ghost still showed (3, 4), because no
  pointermove came, but the click picked through the moved camera and got
  (4, 4).
  - Whether a frame drew between the hover and the click decided the run.
    On SwiftShader a camp frame can take seconds, which is why it failed
    about half the time. A player on a fast device gets it every time they
    hover a cell two or more away from the cursor and click.
  - Had the ghost tracked the pointer every frame on its own, that would have
    run away: each re-pick moves the cursor, the camera follows it, and the
    pointer drifts to the next cell, all the way to the yard's edge.
- **The spec race.** The spec computed the click point while the camera
  could still be easing from the keyboard's cursor, the zoom presses and the
  turn of the phone.

## Fix

- `HomeEditorStore.cursorByPointer`: true while the cursor is the very object
  a pointer verb (`previewAt`, `placeAt`, `setCursor`) put there. Any other
  write (a key, the pad, a room switch) ends it, with no list of call sites
  to keep up. `previewAt` writes nothing when the pointer already holds that
  cell, so a view can call it every frame.
- `Camp3dScene.setCursor(state, holdFollow)`: while the cursor is the
  pointer's, the camera holds still. Keys and the pad still get the follow,
  since their cursor can walk off the screen. (The room's 3D editor never
  follows its cursor at all.)
- `Camp3dViewComponent.framed`: with a piece in hand and the cursor still
  the pointer's, it re-picks under the resting mouse after every drawn frame.
  So a turn, a zoom or a resize moves the ghost with the yard, and the ghost
  is always the cell a click lands on, because a click picks through the same
  camera. A button down or a leave stops the tracking. A key's cursor is
  never pulled back under the mouse.
- `home-3d.spec.ts`: before computing the point, the test waits for the camp
  camera to come to rest (two reads, a drawn frame apart, that agree to 1e-3
  world units). After the hover, it waits for the cursor to be on (3, 4)
  before clicking.

## Behavior (decided)

- A pointer-aimed cursor holds the camp camera; a key or pad cursor is
  followed, as before. Taps empty-handed (`setCursor`) count as the pointer's
  too, so a tap never pans the yard under the finger.
- The camp chunk budget (`CAMP_3D.maxGzipBytes`, 175 KB, "never above") is
  NOT raised. `main` measured 179,085 B against the 179,200 B cap, so the
  pointer's state went into `HomeEditorStore` (main bundle, outside this
  chunk), `StageSetCamera` was left unchanged (the settle check is the
  spec's), and the chunk now measures exactly 179,200 B. It passes with zero
  margin: the next growth in this chunk has to pay for itself, as the
  config's note already said.

## Verification

- Unit specs: `camp-3d-scene.spec.ts` reproduces the off-by-one with the real
  camera (followed: x > 3; held: (3, 4)). `camp-3d-editor-mode.spec.ts`
  covers the hold, the follow coming back after a key, the per-frame
  tracking, the click landing on the ghost, and no tracking after a key, a
  leave or a right press. `home-editor.store.spec.ts` covers
  `cursorByPointer` and the preview that writes nothing.
- **The e2e spec was not run here.** The brief asked for `--repeat-each=10`
  before and after. A fleet job cannot run Playwright:
  `config/fleet-e2e-guard.mjs` refuses at config load while
  `FLEET_AGENT_JOB` is set, and it is set in this job. The before and after
  10-of-10 runs are the operator's, from `apps/pmd-online`:

  ```bash
  pnpm run e2e:build
  cd e2e && PMD_E2E_ASSETS=live PMD_E2E_WORKERS=1 npx playwright test tests/home-3d.spec.ts:429 --repeat-each=10 --workers=1
  ```

  To compare before and after, run it on `785e6a166`, then on this branch.
