# Camp 3D parity: the bell's rock, the watering splash and the dig-up outline

2026-11-19. These are the camp's side of the parity audit (`2026-11-18-3d-parity-audit.md`), the twin of the room's #1541. All three read the `PlotFrame` fields that the frame-effects contract (#1532) added. They are presentation only: the 2D plot keeps every rule.

## What the 3D camp draws now

- **The ring.** A `ring` entry in `PlotFrame.effects` rocks that yard piece about its feet by `bellSwayAngle(nowMs - startedMs)`, clockwise on screen, using the room's own `home3dRingRocks`.
  - `Camp3dProps.setRocks` finds the piece by `instanceId`, on its placeholder or on the model standing in for it.
  - A card or turnaround turns in its own plane (`rotation.z`, after `faceView`).
  - A box turns about the axis that points toward the camera on the floor plan, at the camera's yaw.
  - A model turns about the same axis, through its footprint's center on the ground, after its own heading. The heading is restored when the ring ends.
  - A second ring restarts the rock, because `WalkEffectLog.endOn` replaces the old ring in the frame. A finished ring sets the piece back at rest.
  - Under Reduce Motion nothing rocks.
  - While a restaged yard waits for its models, the props on screen rock too.
- **The water.** A `water` effect plays the 2D sheets through the shared `ParticleFlipbook`, one flipbook per sheet: `Water_Spout_Drop` ×3, then `Water_Spout_Splash` (`Camp3dWater`, `view-3d/camp/camp-3d-effects.ts`).
  - Sheets resolve through `ParticleLoaderService.sheet`. The camp view now passes it in as `particleSheet`.
  - The timeline is the 2D one, moved out of `plot.scene.ts` into `lib/watering.ts` (`WATERING`, `wateringPlays`). `PlotScene.playWateringVfx` now plays from the same file, with the same waits, offsets and span as before.
  - Drops start at 0, 130 and 260 ms, spread 5 px apart across the bed, lifted 10, 12 and 14 px. The splash plays at 390 ms on the bed's center.
  - Each is placed on the heightfield. A frame's center sits half a frame above the ground, and each drop sits its 2D lift higher.
  - A watering starts on the first frame that lists its id, so a view opened mid-pour joins it partway through. Each sheet plays to its last frame even after the frame stops listing the effect, as the 2D sprites do.
  - The owner's water and a live visitor's own pour both reach the frame through `playWateringVfx`, so both play.
- **The dig target.** `PlotFrame.dig` is drawn as a gold outline on the heightfield (`Camp3dDigOutline`).
  - It is four bars inside the rectangle's edge, 1.5 px wide, in `DIG_MARKER_COLOUR` at 0.95 opacity, unlit, in one mesh.
  - Each bar is cut every 8 px (one heightmap texel), with every vertex at `CAMP_3D.effects.digLift` (0.005) above the ground there. That is above floor decals (0.004) and below the contact shadows (0.006), so actors stand over it.
  - Its geometry is rebuilt only when the rectangle moves.

## Draws on the phone tier

Measured by `camp-3d-scene.spec.ts` ("frame by frame") at `software`, `low` and `medium`, the three presets with `modelTier: 'phone'`. All three give the same numbers.

| Effect | While it plays | At rest |
|---|---|---|
| Ring | 0 (it moves meshes that already draw) | 0 |
| Dig outline | 1 | 0 (mesh hidden) |
| Watering | 1 during the drops, 2 while the third drop and the splash overlap, 1 as the splash plays out | 0 (no flipbook is built before the first watering; afterwards each hides with no spot) |

None of the new meshes casts a shadow, and all are in `hiddenFromAo`, so the shadow and GTAO passes get no new draws on any tier. No particle picture is fetched until the first watering.

## Behavior (decided)

- The watering plays under Reduce Motion, because the 2D scene plays its drops and splash there too. Only the ring's rock is dropped.
- The drops and splash are unlit and multiplied by the camp's actor tint (`CampLook.actorTint`), the grade the snowfall takes.
- With no drop sheet, the splash plays at once. The 2D loop skips the drops' waits in that case too, and `wateringPlays(false)` matches it.
- A sheet missing from the manifest is asked for again at the next watering rather than cached as missing. A picture that fails to load plays nothing and raises no error.
- The 2D "up the screen" offset of a drop becomes height above the ground in 3D.
- The camp chunk grew to 156,263 B gzip, mostly from `ParticleFlipbook` joining it. `CAMP_3D.maxGzipBytes` was re-recorded at 155 KB, the measure rounded up as the chunk spec requires.

## Verification

Run from `apps/pmd-online`:
- `pnpm run test:dir src/app/features/home/view-3d/camp`
- `pnpm run test:dir src/app/features/home`
- `pnpm run lint`
- `pnpm run typecheck`
- `pnpm run test` (1491 files, 26,959 tests)

All passed. None of this was run in a browser, because a fleet job cannot run Playwright.
