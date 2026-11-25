# 3D camps: haze by time of day, height mist, a sky that meets the haze (#4818)

The owner wants a warm haze at golden hour and a cool one at night, and
likes golden hour. Before this, the camp's fog was linear, one color (the
sky's horizon) and the same shape at every hour.

**Not for auto-land: the owner approves the pictures.** All seven camps have
High pictures at day, golden hour and night, and the Forest has them at the
farthest zoom too, in [`after-atmosphere/`](after-atmosphere/) ("Pictures",
below). They are SwiftShader, not a GPU.

## What changed

- **`config/camp-3d-atmosphere.config.ts`** (new, keyed by camp id, so
  `camp-biome.config.ts` is untouched). Per camp and time of day: `haze`
  (the fog's color, apart from the horizon), `near` and `far` (the biome's
  fog drawn in by these), `band` (how far the haze reaches up the sky) and
  `mist` (the height mist's density). The Garden breathes the Forest's air.
  - Golden hour's haze is amber (the Forest's `0xecb676`, the Canyon's
    deeper `0xeea464`, the Snow's rosy `0xf0c4a4`); night's is a cool blue
    (the Forest's `0x2c406c`); day's a pale near-horizon tint.
  - Golden hour and night close the fog's far edge in (Forest: ×0.7 and
    ×0.8). The near edge stays at ×0.75 to ×1 of the biome's, so the fog
    never reaches the yard the camera frames.
  - The Spring is the misty one: its fog was already the closest and is
    drawn in furthest, and its mist is the thickest at every hour (a spec
    holds both).
- **`CampLook`** builds on the light rig (#4819's `StageLightRig`), not a
  second rig: `campStageRows(times, air)` hands the rig the haze as each
  row's fog color, so the rig blends it with the sun, fill and exposure.
  The horizon is now its own color, blended from the same rows. The fog's
  distances follow the blend (`setDrawDistance` keeps the draw distance and
  `setTime` scales the biome's range). It takes the camp's terrain id and
  exposes `haze` and `mistDensity`.
- **The sky meets the haze** (`camp-3d-sky-glsl.ts`). `campSky` eases into
  the haze within `uHazeBand` of the horizon, above and below, and the
  dome's below-horizon shade is the haze's. So the far trees, fogged to the
  haze, fade into the sky. The water reflects the same function (it copies
  `uHaze` and `uHazeBand` with the rest of the dome's uniforms), and the
  Cliff's sea of cloud is a fogged Lambert plane, so it fades into the same
  haze.
- **Height mist on Medium and up** (`camp-3d-post.ts`). It is a pass right
  after the scene's, while the scene's depth is still the buffer it reads.
  The composer's target now carries a `DepthTexture`. The pass integrates
  exponential height fog along each pixel's ray: `density × e^(-0.9 h)`,
  with `h` the height over the camp's water (`world.waterY`, handed to `createCampPost`). It starts 10
  units from the lens, caps at 35% of the pixel, and uses the haze's color.
  So it lies thick in hollows and over water and thin on high ground. The
  sky (depth 1) takes none. **The water writes no depth**, so a point seen
  below the water's level is the bed through the surface: the ray is cut
  where it crosses that level. A density of 0 turns the pass off.
- **Low and the software row** get only the new fog color and distances:
  uniform values, no new program and no new pass. The sky's band is one
  `mix` in the dome's existing program, on every tier.
- `THREE.ShaderChunk` is not touched anywhere.

## Behavior (decided)

- **The mist has a start distance (10 units).** The first High capture had
  no start distance, and the Spring's lawn read as washed out at every hour.
  The camera stands only about 5 units over the water at its start, and 10%
  of a bright linear haze mixed into dark grass lifts it a long way once
  sRGB-encoded (measured in the page: the mist covered 10 to 15% of the
  mid-frame pixels at density 0.07). With the start distance, lower
  densities (Forest golden 0.015, Spring golden 0.03) and a 35% cap, the
  yard stays crisp and the mist gathers in the distance.
- **The fog's near edge stays near the biome's.** Pulling it in to ×0.5
  (the first pass at the Spring's golden hour) put it 8 units from the lens,
  inside the start shot. Every `near` is now ×0.75 or more.
- **Light shafts and extra bloom are left out.** The camp's sun stands at
  the upper left, above the frame. The camera's pitch keeps the horizon,
  and with it the sun, out of every shot the probe takes, the farthest zoom
  included. So a screen-space shaft pass would have no source on screen.
  Bloom already runs from Medium up. A `camp3d.bench` on SwiftShader would
  time the CPU rasterizer, not a player's GPU, so no bench was taken.
- **The mist's cost was not benched either**, for the same reason. It is
  one full-screen pass with two texture reads, plus a depth resolve of the
  multisampled target, on Medium and up only.
- **The look fixture was re-recorded** (`camp-3d-look-recorded.json`). A
  key-by-key comparison with the file before showed that `fogColour`,
  `fogRange` and `skyGround` moved and nothing else did. The day's
  `fogRange` did not move either, since its haze keeps the biome's
  distances. The night floor and no-jump checks are unchanged and green,
  and a new no-jump check walks the haze, fog distance and mist minute by
  minute from 16:00 to 21:00.
- **The Snow's snowfall became its own chunk, to pay for this.** After
  merging `main` (#1860, with the Spring's falls just before it), the camp
  chunk measured 179,479 B gzip, 279 B over its 175 KB ceiling: `main` alone
  stood at 179,141 B, and this change adds about 340 B of look, sky, water
  and scene code. The config's own comment says the next growth "has to
  pay for itself", and the spec holds the ceiling at 175 KB. Compacting this
  change's code saved 81 B (the look takes the terrain id, and the post
  chain reads the look's `haze` and `mistDensity` directly). That was not
  enough, so `camp-3d-snowfall.ts` now loads behind a dynamic import, on
  the falls' pattern (`Camp3dScene.loadSnowfall`, `snowfallSettled`). Only
  the Snow's biome asks for it, and it takes the light, the setting and the
  viewport standing when it lands. A chunk that fails leaves the Snow
  without snow and the camp standing. The chunk now measures 178,691 B,
  509 B under the ceiling and inside its 5 KB step, so `maxGzipBytes` is
  unchanged. `camp-3d-chunk.spec.ts` asserts that the snowfall is out of
  the chunk, and three new scene specs cover the load, no load off the
  Snow, and a failed load. The e2e camp tour already allows the Snow's
  flakes to arrive late (`snowflakes: expect.any(Boolean)`). The
  pictures were taken before this move.

## Pictures (High, SwiftShader, `after-atmosphere/`)

The fleet box has no GPU, so there is no `--gpu` set. SwiftShader bands
soft gradients, so judge the haze's edges on a GPU set:
`node scripts/capture-camp-3d-look.cjs <baseUrl> <outDir> spring forest --far --gpu`.

| Camp | Day | Golden hour | Night |
|---|---|---|---|
| Forest | [before](before-atmosphere/camp-3d-forest-day-start.jpg) / [after](after-atmosphere/camp-3d-forest-day-start.jpg) | [before](before-atmosphere/camp-3d-forest-golden-start.jpg) / [after](after-atmosphere/camp-3d-forest-golden-start.jpg) | [before](before-atmosphere/camp-3d-forest-night-start.jpg) / [after](after-atmosphere/camp-3d-forest-night-start.jpg) |
| Forest, farthest zoom | [before](before-atmosphere/camp-3d-forest-day-far.jpg) / [after](after-atmosphere/camp-3d-forest-day-far.jpg) | [before](before-atmosphere/camp-3d-forest-golden-far.jpg) / [after](after-atmosphere/camp-3d-forest-golden-far.jpg) | [before](before-atmosphere/camp-3d-forest-night-far.jpg) / [after](after-atmosphere/camp-3d-forest-night-far.jpg) |
| Spring | [before](before/camp-3d-spring-day-start.jpg) / [after](after-atmosphere/camp-3d-spring-day-start.jpg) | [before](before/camp-3d-spring-golden-start.jpg) / [after](after-atmosphere/camp-3d-spring-golden-start.jpg) | [before](after-water/camp-3d-spring-night-start.jpg) / [after](after-atmosphere/camp-3d-spring-night-start.jpg) |
| Cliff | [before](before/camp-3d-cliff-day-start.jpg) / [after](after-atmosphere/camp-3d-cliff-day-start.jpg) | [before](before/camp-3d-cliff-golden-start.jpg) / [after](after-atmosphere/camp-3d-cliff-golden-start.jpg) | none / [after](after-atmosphere/camp-3d-cliff-night-start.jpg) |
| Cave Stop | [before](before/camp-3d-cavestop-day-start.jpg) / [after](after-atmosphere/camp-3d-cavestop-day-start.jpg) | [before](before/camp-3d-cavestop-golden-start.jpg) / [after](after-atmosphere/camp-3d-cavestop-golden-start.jpg) | none / [after](after-atmosphere/camp-3d-cavestop-night-start.jpg) |
| Snow | [before](before/camp-3d-snow-day-start.jpg) / [after](after-atmosphere/camp-3d-snow-day-start.jpg) | [before](before/camp-3d-snow-golden-start.jpg) / [after](after-atmosphere/camp-3d-snow-golden-start.jpg) | none / [after](after-atmosphere/camp-3d-snow-night-start.jpg) |
| Canyon | [before](before/camp-3d-canyon-day-start.jpg) / [after](after-atmosphere/camp-3d-canyon-day-start.jpg) | [before](before/camp-3d-canyon-golden-start.jpg) / [after](after-atmosphere/camp-3d-canyon-golden-start.jpg) | none / [after](after-atmosphere/camp-3d-canyon-night-start.jpg) |
| Garden | none / [after](after-atmosphere/camp-3d-garden-day-start.jpg) | none / [after](after-atmosphere/camp-3d-garden-golden-start.jpg) | none / [after](after-atmosphere/camp-3d-garden-night-start.jpg) |

- **The Forest's befores were shot for this page** (`before-atmosphere/`,
  `main` at 96cc45b41, the same script, mode and film times), so they
  compare one to one. The other befores are older: `before/` was taken
  under reduced motion (`--still`), and the Spring's night is the water
  ticket's after. Neither the Garden nor the night of the other five camps
  had a before.
- **What reads now.** The yard the camera frames is unchanged. The change
  shows where the frame reaches farthest, at its top. Measured as the mean
  sRGB of the Forest's top 15% of the frame, before to after:

  | Shot | Top 15% of the frame | Middle band (45 to 75%) |
  |---|---|---|
  | Day, start | 65,95,46 → 68,97,51 | 119,155,78 → 119,154,79 |
  | Golden hour, start | 59,73,31 → 69,78,34 | 106,118,47 → 106,118,47 |
  | Golden hour, far | 44,65,27 → 50,67,29 | 75,99,36 → 82,101,40 |
  | Night, start | 36,70,50 → 36,70,52 | 71,110,74 → 71,110,75 |
  | Night, far | 18,57,43 → 19,57,44 | 43,96,59 → 47,94,61 |

  Golden hour gains a warm amber over the far ground and trees. Day and
  night move by a level or two only.
- **No shot shows the sky.** The camera is pitched down at every zoom, so
  the horizon band (`camp-3d-sky-glsl.ts`) and the trees fading into it are
  out of frame in all 24 pictures, the farthest zoom included. The water
  reflects the same band, but the Spring's pool, seen from above, reflects
  the zenith side. The band and the mist are held by unit specs and
  compiled and drew under SwiftShader on the High path (no shader errors in
  any run). The Low path was not drawn in a browser.
- **What is weak: the night's cool haze barely reads.** The night's haze
  (`0x2c406c`) sits close to the night's own colors, so the far ground
  moves only by a level or two. If the owner wants more of it, the levers
  are the night rows' `far` (now ×0.8; lower closes the blue in) and
  `mist` (0.012 in the Forest), or a lighter `haze`. None of them was tried.
- **Not from this change: flat cards instead of 3D models.** In these runs
  the Spring, the Cliff, the Cave Stop, the Snow, the Canyon and the Garden
  drew their house, signs and stall as flat cards (`models: 0` in
  `after-atmosphere/counts.json`); only the Forest drew its models. The
  GLB files download (HTTP 200) and never land. `main`'s own build
  (96cc45b41, the same probe) shows the same `models: 0` on the Spring, so
  it is not this change. Not investigated further.
- Tuning history: the first High pass (no start distance, densities 2.5×
  higher, fog `near` down to ×0.5) washed the Spring's whole lawn at every
  hour. Those pictures were deleted, and the committed values are the
  second pass.

## Verification

**After merging `origin/main` (6ff829b2f, #1860) on 2026-11-25.** The only
conflict was the review index's list (both rows kept). The snowfall moved
into its own chunk (above). Then:

- `pnpm run test`: 1,671 files, 31,402 passed, 17 skipped, 3 failed. All
  three fail on `origin/main` itself, with the same three tests in a
  checkout of 6ff829b2f: `furniture-sets.config.spec.ts` (Wares'
  catalog does not mark the set members it sells) and two in
  `shop.config.spec.ts` (the Workshop shelf's scroll rotation, and a gated
  piece left unobtainable). They come from #1860's furniture data, which
  this branch does not touch.
- `pnpm run test:dir src/app/features/home/view-3d src/app/features/fishing
  src/app/features/dev-tools/lib/model-viewer`: 112 files, 2,285 tests
  passed, the chunk spec (178,691 B) and the look's recorded values
  included.
- `pnpm run lint`, `pnpm run typecheck` and `pnpm run lint:spelling`: pass.

Before the merge, from `apps/pmd-online/`, on the committed tree:

- `pnpm run test`: 1,669 files, 31,244 tests passed, 17 skipped, on a quiet
  box (one worker, limited by memory). An earlier full run beside a
  SwiftShader capture had 10 failures. Nine were 5 s timeouts in specs far
  from this change (colosseum sim, terrain and district reach, zone
  ambience), which pass alone. One was real:
  `lakeside-colour-management.spec.ts` asserted that the camp's fog was the
  day's horizon. It now asserts the day's haze, and the dome's horizon
  separately.
- `pnpm run test:dir src/app/features/home/view-3d/camp`: 42 files, 1,045
  tests passed, `camp-3d-chunk.spec.ts` included (179,108 B gzip).
- `pnpm run lint`: passes, with no warnings in the changed files.
  `pnpm run typecheck`: passes on all five projects.
  `pnpm run lint:spelling`: passes after this note.
- The pictures: 24 High shots from this branch's bundle, and the Forest's six
  from `main`'s, all SwiftShader, with no shader or page errors logged.
  Every shot froze at its own film time.
- Not run: the e2e suite (no e2e spec changed), and a `--gpu` set (no GPU on
  the fleet box).
