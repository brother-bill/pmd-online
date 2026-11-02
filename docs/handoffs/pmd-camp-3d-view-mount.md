# The Forest camp's 3D view, mounted in place — B3D-10 (#3303)

Child of #3303, the owner-testable step. One commit series in
`apps/pmd-online`. It builds on `Camp3dScene` (#1250) as shipped, per the
owner's 2026-11-02 direction. The scene's terrain, foliage, water, look,
tiers and presets are unchanged. The scene only gains three additive hooks
(`framed`, `plotToCanvas`, `bench`), and no gameplay was added.

## What changed

- **The view** (`features/camp-3d/camp-3d-view.component.ts`, lazy). It
  follows the room walk view's shape:
  - It fetches the camp's heightmap (`camp-heightmap.ts`: `maps/heightmaps/<camp>.png`,
    decoded with no colour conversion) and the garden's day, then builds
    `Camp3dScene` on its own canvas.
  - Phaser keeps stepping headless (`PhaserLoopPark.simulate`) behind its
    hidden canvas, which is never destroyed.
  - The 2D plot scene stays the one simulation. The walker, colliders,
    prompt, E, pickups and party are its own, heard on its own keys and pad.
  - After each frame (`framed`) the view steps the camera input. It reads
    the town's lighting phase for the time of day (`CAMP_3D.phaseTimes`) at
    most every 5 s. It projects the prompt and chat chips through the drawn
    camera (`plotToCanvas`). Both chips are `aria-hidden`.
  - The canvas is `role="img"` and is not focusable. Its name is the camp
    plus "Leader at column x, row y. Current prompt: …". It has a short
    described-by line and `aria-keyshortcuts` from the bindings.
  - A lost context, a failed heightmap, a throwing build or a throwing frame
    disposes the scene, wakes Phaser and emits `lostContext`. The service's
    alert follows, and nothing is stored.
  - The view itself calls `Camp3dWalkService.attach()`. It detaches only
    after the dispose and the wake, so `leavePlot` resolves on a live 2D
    camp.
- **Host** (`overlays/camp-3d/camp-3d-walk-host.component.ts`). It is mounted
  from `phaser-game.component.html` while the camp is offered, open or
  interrupted. It has one `@defer` for the view.
  - The dock's slot 10 holds "2D view" in 3D, and "3D view (preview)" in 2D
    on a pilot camp (`Camp3dWalkService.offered` / `to3d`).
  - It also shows the lost-context alert.
- **Camera input** (`camp-3d-input.ts`, `Camp3dControls`). This covers stop
  turns, held zoom, recentre, the wheel and a two-finger pinch. A gate keeps
  the camera off every plot, walk and report key. There is a named button
  per command, each with `aria-keyshortcuts`.
- **Bindings**: `camp3d.camera-turn-left` / `-right` (`,` / `.`; right-stick
  flick left / right). There is a new Controls section, "Camp in 3D", listed
  only while 3D is on and a camp is in the pilot. Comma and full stop have
  spoken names.
- **Auto quality**: `ThreeAutoQuality` with `CAMP_3D.autoQuality` (warm-up
  1.5 s, sample 2 s, 30 fps). It uses `Camp3dScene.bench`, the room's shape.
- **Chunk**: `camp-3d-chunk.spec.ts`. The view measures 126,136 B gzip, so
  the budget `CAMP_3D.maxGzipBytes` is 125 KB. The post chain is a dynamic
  import, measured separately. No model loader (`PmdModelLibrary`, GLTF,
  Draco) is in the chunk. The walk host is the only importer, inside
  `@defer`.
- **Forest switched on**: `CAMP_3D_TERRAINS = ['forest']`. The camp's
  default renderer stays 2D, so a player opts in.
- **Test API**: `campRendererPreference` (state, clear). Every `resetGame`
  chooses 2D for the camp and awaits the camp view's close. The live probe is
  `__pmdTestApi.camp3d` (state, bench).
- **e2e**: one serial test is appended to `e2e/tests/home-3d.spec.ts`. In
  order:
  1. J opens a non-blank canvas.
  2. `.` turns the camera one stop.
  3. Real arrow keys stop on the house's foot beside the door gap.
  4. E at a yard Crafting Table opens the crafting dialog.
  5. One pickup is taken and its line is read.
  6. The bench is recorded as a `camp3d-bench` annotation.
  7. "2D view" returns with Phaser's frame counter moving.

## Behaviour (decided)

- **The pad's turn is a right-stick flick, not a button.** Every pad button
  is already live while the camp is walked:
  - the face buttons, L3/R3 and the triggers are the plot's verbs and the
    camera's;
  - LB holds the emote ring and RB opens Quick Chat, outdoors too. Neither
    is a binding, so the conflict check cannot see them.

  A shoulder would have turned the camera and opened a wheel in one press.
  The flicks are bindable "buttons" past the standard mapping (`PAD_STICK`,
  32/33), read only by `padRouteTravel`. The Controls dialog names them
  ("Right stick left/right"). It cannot capture a stick, so a remap moves
  the turn onto a real button, and Reset brings the flick back.
- **Keys `,` and `.`** (the keys under `<` `>`), which nothing on the plot binds.
- **The 2D button is offered to everyone**, not only touch. It is the touch
  way in, and a mouse player gets it too.
- **The canvas is not focusable** (no tabindex). The walk's keys are heard on
  the window, so the view never takes or traps focus. The `pmd/no-raw-interactive`
  rule also refuses a hand-set tabindex.
- **The time of day follows the town**: dawn and night are `night`, morning
  and day are `day`, evening and dusk are `golden`.
- **The pickups are not drawn in 3D yet**, as #1250 left them. The e2e takes
  one through the scene's real press.
- **Spec helpers may build three.js pieces.** `lakeside-chunk.spec.ts` now
  skips `src/testing`, which no chunk bundles. The camp view harness hands
  its fake scene a real `StageSetCamera`.

## Not verified here

- **Playwright.** Fleet jobs cannot run it (`config/fleet-e2e-guard.mjs`). CI
  runs the new e2e. The `__pmdTestApi.camp3d.bench(1000)` numbers for the PR
  body come from that run's `camp3d-bench` annotation in the Playwright
  report.
- **A real GPU.** Nobody has seen the camp on one yet; #1250 says the same.

## Verification

From `apps/pmd-online/`:

- `pnpm run lint`
- `pnpm exec eslint . --no-cache`
- `pnpm run typecheck` (all five projects)
- `pnpm run validate:story-keys`
- `pnpm run i18n:state -- --check`
- `pnpm run test:dir` on:
  - `src/app/features/camp-3d`
  - `src/app/shared/components/overlays/camp-3d`
  - `src/app/core/services/home`
  - `lakeside-chunk.spec.ts`, `input-bindings.service.spec.ts`,
    `controls-dialog.component.spec.ts`
  - `src/app/core/services/test-api`
- One full `pnpm run test`: 1,199 files, 21,398 passed, 15 skipped and 1
  failed. The failure was `scene-loading-paths.spec.ts`, whose UNCURTAINED
  list lacked a row for the view's three.js `scene.start()`. That row was
  added (as the home, Colosseum and lake views have), and the spec passes
  alone (22/22). The full suite was not re-run after that one-line spec fix.
