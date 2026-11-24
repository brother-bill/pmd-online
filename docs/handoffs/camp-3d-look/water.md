# 3D camps: water that reads as water (#4818)

The owner, 2026-11-24, on the Spring at golden hour: the water still read as
a flat colored plane ([before](before/camp-3d-spring-golden-start.jpg)).

**Not for auto-land: the owner approves the pictures, and the set is not
complete** (see "Pictures").

## What changed (one water draw, `camp-3d-water.ts`)

- **Camp-scale detail normals.** Two scrolling value-noise layers
  (wavelengths about 0.5 and 0.25 world units), faded out from 16 to 42 units
  from the camera the way the shared water fades its ripples, so nothing far
  off aliases into sparkle (WCAG 2.3.1). Numbers are in the new
  `config/camp-3d-water.config.ts` (`CAMP_3D_WATER`).
- **Flow by pool id.** `CAMP_3D_WATER.flows`: the Canyon's four river tiles
  run west to east, and south under the bridge. The Spring's pool and the
  west pond have no flow (still water, slow drift only).
- **The camp's own sky in the reflection.** The dome's gradient moved into
  `view-3d/camp/camp-3d-sky-glsl.ts` (`CAMP_SKY_GLSL`, `campSkyUniforms`).
  `camp-3d-look.ts` draws its dome from it and exposes `skyUniforms`, and the
  water copies those in `setLook`. There is one copy of the formula. The
  water no longer includes the lake's `SKY_GRADIENT_GLSL`.
- **A sun path.** A specular on height-squashed vectors, so it stretches
  toward the light, plus a sharp glint where there is detail. It takes the
  directional light's color: warm at golden hour, the moon's cool blue at
  night.
- **A soft shore.** The fade-in is 0.1 of depth (was 0.03). Just past the
  waterline there is a wet band that only darkens the ground under it: a
  tinted band read as a gray outline in the first pass. The foam is a broken
  line at `foamDepth`, no longer a fill to the waterline, still the biome's
  color: the Spring's teal, never white (a spec pins its hue).
- `shared/lib/three/water-shaders.ts` is untouched, so the lake is
  unchanged (`test:dir src/app/features/fishing`: 251 passed).

## Behavior (decided)

- **Detail from Medium up.** `CampPond.applyGraphics` switches the
  `CAMP_WATER_DETAIL` define at `foliageDensity >= 0.5`, the fire's rule. Low
  and the software row keep the shared water's normal and no sharp glint. A
  change of setting recompiles the one program. Low's cost is about today's:
  one noise tap fewer (the foam's wobble reuses the lap noise), with two pows
  and two normalizes more for the camp sky and the sun path.
- Reduced motion: still surface (the scene already passes `uTime` 0).
- Chunk: 178,864 B gzip measured (`camp-3d-chunk.spec.ts`'s bundle), still
  in the 175 KB step, so `maxGzipBytes` is unchanged. The headroom left
  under the 179,200 B ceiling is 336 B. (`main` already measured 178,362 B
  before this change, more than the 177,818 B the config records.)

## Pictures (High, SwiftShader, `after-water/`)

| Camp | Before, day | After, day | Before, golden | After, golden | After, night |
|---|---|---|---|---|---|
| Spring | [day](before/camp-3d-spring-day-start.jpg) | [day](after-water/camp-3d-spring-day-start.jpg) | [golden](before/camp-3d-spring-golden-start.jpg) | not taken at full size (half size, tuning pass 2, before the last retune: [golden](after-water/half-res-tuning/camp-3d-spring-golden-start-pass2.jpg)) | not taken at full size (half size, pass 2: [night](after-water/half-res-tuning/camp-3d-spring-night-start-pass2.jpg)) |
| Forest | [day](before/camp-3d-forest-day-start.jpg) | not taken | [golden](before/camp-3d-forest-golden-start.jpg) | not taken | not taken |
| Canyon | [day](before/camp-3d-canyon-day-start.jpg) | [day](after-water/camp-3d-canyon-day-start.jpg) | [golden](before/camp-3d-canyon-golden-start.jpg) | [golden](after-water/camp-3d-canyon-golden-start.jpg) | [night](after-water/camp-3d-canyon-night-start.jpg) |

- The job ran out of time. Three captures running side by side under
  SwiftShader took about 25 minutes a camp, so the Spring's golden and night
  shots and every Forest shot are still to take:
  `node scripts/capture-camp-3d-look.cjs http://localhost:4201 docs/handoffs/camp-3d-look/after-water spring forest`
  (plus `--gpu` on a GPU box). No GPU set was taken: the fleet box has none.
- **The Canyon's start shot does not frame the river**, so its three
  pictures show no water at all. The river still needs its own shot (a
  `placeWalker` by the bridge, or `--far`).
- The before set has no night shots, so the after night shots have nothing
  to sit beside.
- Tuning seen on the Spring (half size): pass 1 washed the pool white at
  day and golden hour (the reflection at 0.7, a broad sun lobe at 0.32), and
  pass 2 was right by day but still pale at golden hour, with no moon path
  visible at night. The committed values (reflection 0.08 + grazing, at 0.42;
  broad 0.09; glint 1.2) are a third pass that only the Spring's full-size
  day shot shows. The golden and night shots of that pass are the first
  thing to check.

## Verification

- `pnpm run lint`: passes. `pnpm run typecheck`: passes.
- `pnpm run test:dir src/app/features/home/view-3d/camp`: 1,029 of 1,036
  passed while three SwiftShader captures loaded the box. The 7 failures
  were 5 s timeouts in the cover, ground cover and wild flower specs. With
  the captures stopped, those three files passed alone (179 tests).
- `pnpm run test:dir src/app/features/fishing`: 251 passed (the lake is
  unchanged).
- **The full `pnpm run test` was NOT run**: the job ran out of time.
- The new GLSL compiled and drew in Chromium (SwiftShader), on both the
  detail path (High) and every time of day. The Low path was not drawn in a
  browser.
