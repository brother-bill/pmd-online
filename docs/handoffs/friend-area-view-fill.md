# Friend Areas: the view stays on the painting, and the night is one layer

The operator's report (2026-11-22, on `main` after #1681): Volcanic Pit at
2560×1440 at night drew its darkening as rectangles. There was a lighter band
from x≈320 to x≈2240, darker side strips, a seam near y≈96 and flat dark-blue
corner blocks past the painting.

Base: `d465dcc65` (`main`).

## Cause

Every rectangle in the screenshot is the letterbox. #1681 dropped the zoom to 3
at 2560×1440, and a 480×312 painting at zoom 3 is 1440×936 game px in a
1920×1080 game. That leaves 240 game px (320 CSS px) on each side and 72
(96 CSS px) above and below, which are exactly the edges the operator measured.
In a Friend Area the time of day is not an overlay. It is a tint on the painting
and a dusk twin drawn over it (`TownLighting`), so it covered the painting and
nothing else:

- the mirrored margin (`mountLetterboxBackdrop`) kept a fixed `0x444450` tint by
  day and night, so it was a darker strip with a hard step at the map's edge;
- the corners had no mirror at all and showed the flat matte clear color.

#4619 (graded time-of-day light map) has not landed, so this fixes the current
layer (see the note for #4619 below).

## What changed

- **The zoom fills the view** (`devicePixelFitZoom`,
  `core/scenes/district-kit/district-letterbox.ts`). A Friend Area's zoom is
  never below `coverZoom`, the smallest whole zoom at which the painting covers
  the camera on both axes, up to `BALANCE.zoneZoomCeiling` (5). #1681's
  whole-device-pixel step-down still applies, but only among zooms that cover.
  A painting that covers at 3 still goes to 3 on a 2560×1440 screen.
- **The backdrop**, for anything past the ceiling and for the plot's home
  grounds, which keep their letterbox fit:
  - the four corners are mirrored on both axes, with a fade that matches the
    two edge bands beside each one (`letterboxBands`);
  - the fixed tint is gone, so the mirror starts at the painting's own
    brightness and the fade alone darkens it;
  - `DistrictScene` registers every mirror with the lighting as a surface of the
    painting, so it takes the same dusk twin and the same night.
- **Test API:** `__pmdTestApi.timeOfDayLayer()`
  (`shell/test-api/time-of-day-observation.ts`, dev and `debugHooks` only)
  returns:
  - the camera's `view` and `bounds`, and every lit surface's day draw and
    night twin with its world rect;
  - `paintingRect`;
  - `viewInsideBounds`;
  - `coversView`, which is true when the view is covered by lit draws whose day
    and night twins agree.

  `TownLighting.surfaceDraws()` / `DistrictLighting.surfaceDraws()` /
  `DistrictScene.timeOfDayDraws()` feed it.
- **e2e:** `zone-ambience-proof.spec.ts` (an existing zone journey that already
  sets night, no new boot) now asserts at night that `viewInsideBounds` and
  `coversView` are true and that every painting draw shares the painting's rect.

## Table (480×312, the Volcanic Pit's size)

| screen | zoom #1681 → now | device px a painting px | margin |
|---|---|---|---|
| 2560×1440 DPR 1 | 3 → 4 | 5.33 | none (was 240/72 game px) |
| 1920×1080 DPR 1 | 4 → 4 | 4 | none |
| 1366×768 DPR 1 | 4 → 4 | 2.85 | none |
| 1280×720 DPR 1 | 3 → 4 | 2.67 | none (was a margin) |
| 390×844 DPR 3 | 4 → 5 | 2.50 | none (was a margin) |
| 844×390 DPR 3 | 5 → 5 | 5.42 | none |

Every shipped painting is at least 240 tall, so the height is filled on every
screen. On the three 16:9 desktops only the paintings under 384 px wide keep a
side margin (a spec pins this). On a phone's 2338-wide game, paintings under
468 wide keep a small centered side margin (a 456-wide one: about 6 world px a
side), which the lit mirror fills.

## Behavior (decided)

- **Fill up to zoom 5, not uncapped.** Filling every screen would take the
  320–368 px wide paintings to zoom 6 on a desktop and 8–9 on a phone or 22:9
  window (a view 120–135 world px tall). It would also leave Waterfall Lake no
  room for a Gyarados seen whole from the shore on a phone at zoom 6
  (`camp-layout.spec.ts` failed). Past 5 the brief's alternative applies
  instead: the margin is centered over a matching backdrop that is lit by the
  same night and has no flat block or hard edge.
- **The 2560×1440 blur trade-off.** A 480×312 painting covers a 1080-tall game
  only at zoom 4, which is 5.33 device px a painting px at 2560×1440: #4613's
  blur comes back on that screen, because the brief puts "never past the
  painting" first. No whole zoom both covers there and lands on whole device px
  (6 does, at a 320×180 view). This is the one thing to look at on screen.
- **The mirror is no longer dimmed by a fixed tint.** The plot's home grounds'
  margins now start at the painting's brightness and fade to the matte over the
  160 px band, rather than starting at a quarter of it.
- **The plot's home grounds keep the letterbox fit** (capped at +25%). The brief
  names Friend Areas, and the plot never sets `wholeDevicePixelZoom` (a spec
  pins this).

## Note for #4619 (graded light map)

When the light map comes to Friend Areas, its layer has to cover the camera's
view, not just the map, and share its bounds with whatever else grades the
painting. The square's `LightMapLayer` is sized to the map. That is enough
wherever the view stays inside the map, but not on a painting past
`BALANCE.zoneZoomCeiling`, where the mirror shows. Either size it to the
painting plus `LETTERBOX.bandPx` on every side, or light the mirrors under it as
this change does. `__pmdTestApi.timeOfDayLayer()` is the read to extend: add the
light map's rect to `draws`, and `coversView` will hold it to the view.

## Checks

- `pnpm run typecheck`, `pnpm run lint`, and `pnpm run test` (1570 files,
  26,774 tests) are green. `eslint --no-cache` is clean on the changed sources.
- **Not run (a fleet job cannot run Playwright):** the e2e assertion above, and
  the on-screen check the brief asks for. For the operator: every Friend Area
  at 2560×1440, 1920×1080, 1280×720 and 390×844, day and night
  (`__pmdTestApi.enterZone(slug)`, then `__pmdLighting.setHour(0)` / `(12)`),
  reading `__pmdTestApi.timeOfDayLayer().coversView`. Check especially that:
  - Volcanic Pit at 2560×1440 has no bands;
  - a narrow painting on a phone (`viewInsideBounds` false there) has a lit
    margin with no seam at the map's edge.
