# Friend Areas: a wider camera that puts painting pixels on whole device pixels

Parent #4613, item (1). The owner asked to zoom "out the camera a little
more in these areas because the image quality is poor."

Base: `17553e8a3` (`main`).

## What changed

- **The rule** (`core/scenes/district-kit/district-letterbox.ts`):
  `devicePixelZoom` takes the LARGEST whole zoom from the authored 4 down to
  `BALANCE.zoneZoomFloor` (3) at which a painting px covers the same whole
  number of device px on both axes (`zoom × renderScaleOf(game)`).
  `devicePixelFitZoom` falls back to today's `letterboxFitZoom` when no zoom
  in that range is whole. `outdoorFitZoom` is the one place
  `DistrictScene` asks which fit applies.
- **"Whole"** allows one device px of drift across the camera
  (`DEVICE_PX_DRIFT`). The backing store is snapped to whole device px, so
  an upright phone's scale is 1170 / 2338 and its zoom 4 is 2.0017 device px
  a painting px: one column drawn a device px wider across the whole screen,
  not a repeating pattern.
- **Behind a descriptor field.** `DistrictDescriptor.wholeDevicePixelZoom`
  is set only by `friendAreaDescriptor` (`zone-descriptor.ts`), which
  `ZoneScene.resolveDescriptor` now calls. The plot's camps and home grounds
  (`TERRAINS`) never set it, so they keep the letterbox fit exactly. A spec
  pins this for every terrain on every screen.
- **Re-picked live.** `installDistrictViewportFit` now also listens for
  `RENDER_SCALE_CHANGED` on `game.events` (a DPR change, or the device box
  being re-measured), as well as for ScaleManager resizes. For every other
  map the fit ignores the render scale, so re-running it changes nothing.

## The table (480×312 painting, `district-letterbox.spec.ts`)

| screen | game width | zoom (was) | device px per painting px |
|---|---|---|---|
| 1920×1080 DPR 1 | 1920 | 4 (4) | 4 |
| 2560×1440 DPR 1 | 1920 | 3 (4) | 4 (was 5.33) |
| 1366×768 DPR 1 | 1920 | 4 (4), fallback | 2.84, none whole in [3, 4] |
| 390×844 DPR 3 portrait | 2338 | 4 (5) | 2.0 (was 2.5) |
| 844×390 DPR 3 landscape | 2338 | 5 (5), fallback | 5.42, none whole in [3, 4] |

Playwright's Desktop Chrome viewport (1280×720 DPR 1, render scale 2/3) now
gets zoom 3, which is exactly 2 device px a painting px.

## Behavior (decided)

- **A zoomed-out Friend Area shows a margin.** No whole zoom below 4 covers a
  312-tall painting in a 1080-tall game. The camera stays clamped and
  centered (`centreShortBounds`) and never scrolls past the painting. The
  margin is the existing dimmed mirror (`mountLetterboxBackdrop`), unchanged.
  On every table screen, for every shipped `zone-*.json` map, the margin on
  each side is within the mirror's 160 world px band, so the dimmed painting
  reaches the screen edge (spec). I did not change the backdrop. I could not
  look at it in a browser from the fleet, and by construction it continues
  the painting's own edge, so it should not read as a frame.
- **Floor 3, the town maps' zoom.** The same sprites, prompts and nameplates
  already stand at 3 in town. A screen whose only whole zoom is below 3 keeps
  today's rule instead.
- **Largest, not smallest.** A screen that is already whole at 4 (any
  1920×1080 DPR 1) keeps 4. Only screens where 4 smears step out.
- **The fallback may still be 5** (landscape phone, iPad-like scales), as
  today. "No larger than 4" applies to the whole-pixel pick, not to the
  fallback the brief says to keep.
- **Both axes must be whole on the same step.** In practice the axes differ
  by at most one device px of snapping.

## Checks

- Walk-up prompts: `district-prompt-readable.spec.ts` gains a 2560×1440
  screen and a 480×312 Friend Area. The prompt still meets
  `BALANCE.canvasTextMinCssPx` at zoom 3, and zoom 3 is listed among the
  game's camera zooms for the most-zoomed-out sweep.
- Camp layout: `camp-layout.spec.ts` reads its views from the new rule
  (`visitViews`). Waterfall Lake's swimmer tests run at every distinct window
  the table screens give, and a new case casts every camp's largest resident
  at every screen's view: inside the painting, on allowed ground, and with
  swimmers seen whole from the shore.
- `e2e/tests/base-camps.spec.ts` needs no change. It asserts residents are
  drawn inside the painting (`campResidents`), which does not depend on the
  zoom, and Mystic Lake has no camp-only water, so its layout does not read
  the view. It was not run (a fleet job cannot run Playwright).
- `pnpm run typecheck`, `pnpm run lint` and `pnpm run test` (1569 files,
  28,747 tests) are green.
