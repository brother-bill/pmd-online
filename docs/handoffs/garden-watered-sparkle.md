# pmd-online: a watered bed is darker soil with a gentle sparkle, in 2D and 3D (#4607)

The owner could not tell whether a plant was watered. A watered plant
(`flowerLook(item, day).damp`) now looks the same at every stage, seed to
wilt: darker, wet soil at its feet, and a small water-colored sparkle looping
over it. Under Reduce Motion there is no sparkle, and the dark soil alone shows
it. The pale-blue damp disc and the bloom-only `Aqua_Ring` glint are both gone.
A watered bloom, the one that breeds tonight, now shows as sparkle plus bloom.

## What changed

| File | Change |
|---|---|
| `features/home/lib/watering.ts` | `WATERING.sparkleParticle` (`Screen_Sparkle_RSE`), its fps, alpha, scale, rise and phase span, and the 2D wet-soil patch's color, alpha and size. `glintParticle` is removed. Adds `wateredSparklePhaseMs` / `wateredSparkleFrame`, which hash the bed's id (`hashString`) so a row of beds twinkles out of step |
| `features/home/config/camp-3d.config.ts` | `bedSoil.wetFlower` / `wetCrop`. `drawBudget.main` is −1 at both tiers, with the reason recorded |
| `view-3d/camp/camp-3d-garden.ts` | `camp3dBedSoil` takes the day and marks each bed `wet` (and `radiant`). The soil instance wears the wet color of its kind (`camp3dSoilColour`). `camp3dSparkleSpots` gives one spot per watered bed. `Camp3dGardenMarks` plays them through ONE looping flipbook, with `setReducedMotion` and `step`. The damp disc mesh is gone. `camp3dRadiantMarks` now derives from the soil pass instead of a second footprint walk. `markCount()` counts watered beds |
| **new** `shared/lib/three/particle-sheet-player.ts` | `ParticleSheetPlayer`: one flipbook per sheet, sheets resolved lazily, one-shot spots expire, looping spots last until the next `set`. `Camp3dWater`, `EmoteParticles` and the garden's sparkle all use it. Those first two were near-identical copies of this |
| `shared/lib/three/particle-flipbook.ts` | `particleFlipbookMs`, the one "how long is a row" function. `particleSheetMs` and `emoteParticleMs` are now re-exports of it |
| `view-3d/camp/camp-3d-effects.ts`, `view-3d/home/home-3d-emote-particles.ts` | Moved onto the player. Behavior and public API are unchanged |
| `view-3d/camp/camp-3d-scene.ts` | Gives the garden the particle-sheet source the watering uses, sets Reduce Motion (at build and live), and steps the sparkles each draw, tinted by the camp's light |
| `view-3d/home/home-3d-room.ts`, `home-3d-scene.ts` | The room's garden marks take the same source (a new optional constructor argument). `room.garden` is public, so the scene sets Reduce Motion (at build and live) and steps it next to the ambience. `gardenMarks()` keeps its shape |
| `scenes/placed-props.ts` | `drawWaterMark` is replaced by `drawWateredBed`: an ellipse named `garden-damp` at the bed's feet, under the plant (the strip art is never tinted), always drawn. Then, unless motion is reduced and once the art is loaded, a looping sprite named `garden-sparkle` over the bed. The radiant gold star is unchanged and still a still shape. `BALANCE.flowerDampMarkScale` is no longer read, and is not edited |
| `scenes/plot.scene.ts`, `yard-set.ts`, `interior-set.ts` | `loadGlintArt` / `glintArt` become `loadSparkleArt` / `sparkleArt` (`SparkleArt`: texture, a frame, the loader's row animation, frame count) on the same option path |
| specs | New: `camp-3d-garden.spec.ts` (wet color and one spot, dry neither, Reduce Motion zero spots with the wet soil kept, no sheet means wet soil only), `placed-props.spec.ts` (a watered seed, sprout and bloom each draw `garden-damp`, plus `garden-sparkle` unless motion is reduced; the phase follows the id), `home-3d-room.spec.ts` (the same for an indoor bed). Updated: `camp-3d-scene.spec.ts` and `home-3d-flowers.spec.ts` (they read the wet soil color where they read the damp mesh), `yard-set.spec.ts`, and the three PlotScene staging specs (renamed stub) |

## Art (verified against the live CDN, 2026-11-22)

- **The sparkle sheet:** `Screen_Sparkle_RSE.None` in
  `https://assets.tahatime.com/particle/manifest.json` (version 1.0, 665
  sheets): 1 row, 4 frames of 16×16, `row_directions: ["down"]`. The
  `.png` and its atlas `.json` both answer 200. The frames are a blue speck, a
  white star, a cyan star and a blue speck: water-colored, and nothing like
  the radiant flower's gold star. I did not use `Synthesis_Sparkle` because it
  is gold.
- **Mound and sprout, 2D:** every species' `objects/Flower_<Species>_Base.None.png`
  and `_Petals.None.png` (17 species, 34 files) answer 200. Frames 0 and 1 of
  the base strip are the mound and the sprout.
- **Mound and sprout, 3D:** `flower_seed`, `flower_sprout`,
  `crop_reviver_seed` and `crop_reviver_sprout` are tiered rows. Their
  `.phone.glb`, `.desktop.glb` and `.high.glb` all answer 200. The bare
  `models/<id>.glb` answers 404, but a tiered row never asks for it
  (`modelFileCandidates`). **For the operator:** none of the four is listed in
  `models/manifest.json` (76 models), so each is HEAD-checked before its
  download. Running `pnpm run models:tiers` and uploading the manifest would
  save those HEADs. No file is missing.

## Behavior (decided)

- **One look for every stage.** Wet soil plus a sparkle on a seed, sprout,
  bud, bloom or wilt. The bloom-only glint is gone, as the brief asked.
- **Gentle, not combat-fast:** 5 fps (the sheet's own rate is 30), 0.85
  opacity, 0.75 of a cell across (12 px at 1×1). Its center is 7 px above the
  bed's feet in 2D, and the same 7 px at the 3D views' scale. Each bed starts
  at a phase hashed from its instance id, so a visitor sees the same twinkle
  the owner sees, and a row of beds never pulses in unison.
- **The 2D wet soil** is an ellipse 0.95 of the bed's width (capped at one
  cell) by 0.45 of that, color `0x2e1d12` at 0.55 alpha. It sits just under
  the plant's depth and over its drop shadow. It needs no art, so the state
  is visible even when the CDN is down.
- **The 3D wet soil** is the soil instance's own color (`wetFlower`
  `0x3b2618`, `wetCrop` `0x2f1e12`, each darker than its dry color in every
  channel), so a watered bed costs no extra draw. The sparkle is one flipbook
  draw for every watered bed, made the first time a bed is wet, and hidden
  when none is.
- **Reduce Motion is live in both 3D views:** sparkles come off and back
  without a redraw. In 2D it follows the scene's `prefersReducedMotion`,
  read at each yard or room draw, as the flower sway's setting is.
- **The camp's lazy chunk stays under its hard 175 KB gzip cap.** It was
  14 B under before this job, so any new 3D code would have broken it.
  Instead of raising the cap, I folded the watering's and the emotes' copies
  of the flipbook code onto `ParticleSheetPlayer`, merged the two identical
  sheet-duration functions, and derived the radiant rings from the soil pass.
  Measured with the spec's own esbuild script: 179,186 B before, 179,185 B
  after.
- **Draw budget:** −1 main at both tiers (the damp disc). The measured case
  loads no particle manifest, so it draws no sparkle. In play, the sparkle's
  one draw takes the disc's place when a bed is watered.

## Verification

- `pnpm run test:dir src/app/features/home/view-3d`: 69 files, 1310 tests,
  all pass. `pnpm run test:dir src/app/features/home/scenes`: 53 files, 2158
  passed, 15 skipped. The `camp-3d-chunk` and draw-budget specs pass.
- `pnpm run typecheck`: exit 0, all five projects.
- `pnpm run lint`: exit 0. Its 143 warnings are the existing
  `ngx-ui/no-fixed-type` ones. The 25 `.ts` files this job touched lint with
  none. The eslint cache was cold in this fresh worktree, so this was a full
  pass (the `shared/**` rule in CLAUDE.md).
- `pnpm run test`: exit 0, 1596 files, 27,570 passed, 17 skipped. After
  the last commit's two type-only import edits, `pnpm run test:dir
  src/app/features/home` passed again (194 files, 6009 passed, 15 skipped)
  and so did `typecheck`.
- `pnpm run lint:spelling`, run after this note was written: exit 0.
- Not run: e2e. A fleet job cannot launch Chromium. No e2e spec reads
  `garden-damp` or the glint.
