# West Road → square in 3D: the view's shade stopped at 0.97

Fleet job 6669, 2026-11-22. The operator ran `e2e/tests/camp-3d-default.spec.ts`
on main (b84d48b54+, `PMD_E2E_ASSETS=live`, two workers) after #1678. The 2D
road-home test passed. The 3D one failed at its first shade assertion: the
view's shade was written `0 0.07 0.13 … 0.9 0.97`, and never `1`.

## Verdict: (a), a product gap. The assertion stays strict.

What reached the screen came from the product, not from the sampler. The
MutationObserver logs every write to the shade, and the product never wrote
1. The view held 0.97 until it unmounted, so about 3% of the day-lit camp
showed through where Phaser's camera was fully black. It was not the full
flash the owner saw. #1678 fixed that one, and the log shows no drop back to 0
after 0.97. It was still a cover that never closed.

### Frame order (Phaser 4.2.1, `cameras/2d/effects/Fade.js`, `update`)

1. The plot camera's `fadeOut(300)` runs. Each Phaser step sets
   `alpha = progress`, and the 3D view's next draw reads it from the plot's
   frame (`cameraShade` → `PlotFrame.shade` → `ScreenShade`). That gives
   0.07 … 0.97.
2. In the step whose elapsed time passes 300ms, Phaser sets `alpha = 1` **and**
   calls `effectComplete()`, which emits `FADE_OUT_COMPLETE`, both in the
   same `update`.
3. `fadeCameraToBlack` settles on that event, and its continuation
   (`DistrictScene.depart` → `PlotScene.departTo`) calls
   `Camp3dWalkService.leavePlot()` in the microtask straight after the
   step. `leavePlot()` sets the source to null.
4. The view's next RAF draw reads `plotFrame() === null`. #1678's
   `ScreenShade.applyFrame` then holds the last value, which was 0.97. No
   frame the view drew ever carried the 1.
5. The view unmounts a change detection later, and Phaser's canvas comes back
   on its first drawn frame, which is black (the camera is faded). Then the
   square comes up under its curtain.

So the 1 existed only in Phaser's camera, for no frame the 3D view drew.

## Fix

- `PlotSceneSource.shade()` (optional) returns the main camera's
  `cameraShade` right now. Both camp sources in `PlotScene` (the camp, and a
  friend slot's camp view) implement it.
- `Camp3dWalkService.leavePlot()` reads it once, as the source goes, and
  keeps it as `partingFrame()`. The shutdown's second `leavePlot` (source
  already gone) keeps the first one's cover. `attachSource` clears it, and so
  does the leaving view unmounting (`close()` resolving), so a view that
  mounts later never starts under it. The docked editor's yard view is one
  such view: its source draws no frame.
- `Camp3dViewComponent.updateFrame` applies `frame ?? walk.partingFrame()`.
  With no parting cover it holds, as before.

The new frame order: step 2 sets 1 and the plot is left. The view's next
draw has no frame, so it lays the parting 1. It holds 1 until it unmounts, and
then Phaser's black frame takes over.

## Behavior (decided)

- The parting cover is read from the camera when the plot is left, not
  guessed in the view. A view with no frame cannot tell a fade-out from a
  fade-in, so snapping it to 1 would be wrong for a fade-in that is cut off.
- It lives in the walk service, not the view, because the camp chunk sits
  within bytes of its hard 175 KiB gzip cap (`camp-3d-chunk.spec.ts`), and
  the service is outside that chunk. An `editSource` guard in the view went
  over the cap by 2 bytes. So the service clears the cover once the leaving
  view unmounts instead.
- The room's walk view (`home-3d-view`) was left as it is. Its door exit
  runs under the door's curtain (the #1678 handoff's table), so its last
  step is never on screen.
- Out of lane, one name: main failed `pnpm run typecheck` on
  `planting-timelapse.component.ts`. #1717 merged after #1727 had renamed
  `WATERING.glintParticle` to `sparkleParticle`. The time-lapse now reads
  `sparkleParticle`, as the watered bed itself does since #1727. That is its
  own commit.

## Tests

- `camp-3d-walk.service.spec.ts` covers four cases. `leavePlot` keeps the
  camera's cover with the fade's last step (0.97 while the view drew, 1 at
  the leave). The second leave keeps it. A new attach clears it. A camp
  left with no cover leaves none. It also checks that the cover goes once the
  mounted view detaches.
- `camp-3d-view.component.spec.ts` covers the real frame order: draw 0.97,
  then a null frame with the parting 1, and the shade lands on `'1'` and
  holds. With no parting cover the view still holds its last shade.
- e2e: unchanged. `shades.indexOf('1')` should now find the parting write.
  The operator reruns `camp-3d-default.spec.ts` after the merge. Fleet jobs
  cannot run Playwright.
