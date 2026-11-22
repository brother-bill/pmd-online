# West road → square: the fade to black flashed the camp back for a frame

Fleet job 6611, 2026-11-22. Owner playtest 2026-11-21: "still seeing the
flickering issue when going from the west road to the hubworld plaza … when
fading to black, then it flickers the base camp back in full view before
flashing instantly back to black again." The other way (square → west road)
was clean.

## Cause

The camp in 3D. Walking into the road home (`DistrictScene.depart`):

1. The plot camera fades to black (`fadeOut(300)`). The 3D view mirrors that
   fade as its `.screen-shade` (`PlotFrame.shade`, `cameraShade`), which
   reaches opacity 1.
2. `PlotScene.departTo` → `Camp3dWalkService.leavePlot()` sets the plot's
   source to null **at once** and closes the full view. Angular removes the
   view on the NEXT change detection (`FullViewHost.attach`'s comment).
3. In between, the view's three.js loop draws another frame.
   `walk.plotFrame()` is now null, and `updateFrame` passed `frame?.shade`
   (undefined) to `ScreenShade.apply`, which **cleared the shade to 0**.
   That frame showed the 3D camp in full.
4. The view goes and Phaser's canvas comes back on its first drawn frame
   (#1587's `hideCanvasUntilFreshFrame`). The plot camera is still faded, so
   that frame is black. Then the square comes up under the curtain.

Hence black, camp, black, square. Arriving at the camp has no fade-out on a
live view, which is why the other direction never showed it. The 2D camp has
no step 3: the Phaser camera's completed fade holds its black, and the square
stages at camera alpha 0 under the curtain (`DistrictScene.onCreate`).

## Fix

`ScreenShade.applyFrame(element, frame)` (`home-3d-walk-overlay.ts`). With NO
frame, the shade stays where the last frame put it. Only a frame whose camera
carries no fade clears it. A view is told "no frame" only on its way out, so a
missing frame never lifts a cover. Both 3D walk views use it:

- the camp (`camp-3d-view.component.ts`, `updateFrame`);
- the room (`home-3d-view.component.ts`, `updateWalkFrame`). Walking, a null
  room frame holds. The editor still lays no shade.

## The camp's other exits, checked

| Exit | Before | Now |
|---|---|---|
| Road home (`departTo`) | the flash above | holds black |
| A visit's restart (`restageForTerrain`: `beginVisit`, `returnToOwnPlot`) | the same window: fade, `void leavePlot()`, the curtain begun but not yet rendered | the shade holds until the curtain renders |
| Run follow (`leaveToFollow`) | the curtain was already up when shutdown's `leavePlot` ran | unchanged, and the shade holds under it |
| House door, friend camp (`coverBefore3dLeaves`) | the curtain was painted before `leavePlot` | unchanged |
| Room → camp door (room view) | covered by the door's curtain | the room's shade holds too |

The Colosseum's 3D view has no shade and is not a camp exit, so it was not
touched.

## Behavior (decided)

- The fix is in the view, not in `leavePlot`'s ordering. Keeping the source
  until the view is gone would mean a second "leaving" state on the walk
  service. A view that holds its cover through a frameless draw covers every
  caller at once: the road, the restart and shutdown's `void leavePlot()`.
- No early loading curtain on the road exit. With the shade held, every frame
  from the end of the fade-out to the square is black: the held shade, then
  `#game-container`'s black behind a hidden Phaser canvas, then Phaser's
  faded plot camera, then the square at camera alpha 0 under the curtain.
  `coverBefore3dLeaves` on the road would add its 200ms cover fade to every
  3D road exit and hide nothing more.

## Tests

- `home-3d-walk-overlay.spec.ts`: `applyFrame` holds through a null or
  undefined frame and clears on a frame with no shade. A view that never had
  a frame stays clear.
- `camp-3d-view.component.spec.ts`: the leave sequence on the mounted view
  (fade 0.5, then 1, then the source gone for two draws, still 1, then a clear
  frame, 0). It **fails on the old code** (checked by reverting the two view
  files).
- `home-3d-view.component.spec.ts`: the same rule for the room's walk frame.
  It also fails on the old code.
- `src/testing/frame-flash.spec.ts`: the e2e recorder's judgment, unit-tested
  (`e2e/helpers/frame-flash-core.ts`).
- e2e, `camp-3d-default.spec.ts`, two new tests under "the road home holds
  black from the fade to the square". One is in 3D, one in 2D, on the Snow
  camp at noon. They record every composited frame through CDP's screencast
  (`e2e/helpers/frame-flash.ts`), from the first step into the road until the
  square's curtain starts to lift. They judge the half of the screen away
  from the road (off the HUD and the card's title). Three things are
  asserted: the camp was on screen, the road went black, and no frame after
  the first black one lit up again. In 3D they also log every write to the
  view's shade with a MutationObserver, which a dropped screencast frame
  cannot hide. After the shade first reaches 1, no write may be lighter.

## Not done here, and why

- **Not run in a browser.** Fleet jobs cannot run Playwright
  (`config/fleet-e2e-guard.mjs` refuses at config load), so the brief's
  recording at 60 fps and under CPU throttling, the 2560×1440 and 390×844
  screenshots, and a run of the two new e2e tests did not happen. There is
  no `docs/review/` folder for this job for the same reason: there are no
  screenshots to put in it. The fault was found by reading the code and
  pinned with unit specs that fail on the old code. The two e2e tests are
  typechecked but have never run. The first nightly (or a `ci`-labeled run)
  is their first run. Read their `road-home frames` annotation: it lists
  every frame's bright share.
- **No CPU throttling in the e2e.** The shade log does not depend on frame
  timing, and a throttled 3D camp on a software-GL runner would push the
  test toward its 90s for no extra coverage.
