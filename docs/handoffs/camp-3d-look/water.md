# 3D camps: water that reads as water (#4818)

The owner, 2026-11-24, on the Spring at golden hour: the water still read as
a flat colored plane ([before](before/camp-3d-spring-golden-start.jpg)).

**Not for auto-land: the owner approves the pictures.** The Spring's pool and the
Canyon's river have High pictures of day, golden hour and night, taken with
the final shader values (the "Pictures" table). Night is the weak one. The
Forest's west pond has no picture, because no shot the probe can take
frames it (see below).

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
- Chunk: 178,780 B gzip measured after merging `main`'s light rig, flame
  and smoke (`camp-3d-chunk.spec.ts`'s bundle). That is still inside the
  175 KB step, so `maxGzipBytes` is unchanged, with 420 B left under the
  179,200 B ceiling.
- `capture-camp-3d-look.cjs --at=x,y` (new) stands the walker on a plot px
  before the shots, because the Canyon's start shot does not frame its
  river. The river shots are `--at=600,365`, just south of the bend, with
  the bridge in frame. `--at=pond` is the Forest's west edge (it did not
  frame the pond; see "Pictures").

## Pictures (High, SwiftShader, `after-water/`, the final values)

The fleet box has no GPU, so there is no `--gpu` set. Every after picture
was taken with the same shader values, `CAMP_3D_WATER` as committed.

| Camp | Day, before / after | Golden hour, before / after | Night, before / after |
|---|---|---|---|
| Spring (the pool) | [before](before/camp-3d-spring-day-start.jpg) / [after](after-water/camp-3d-spring-day-start.jpg) | [before](before/camp-3d-spring-golden-start.jpg) / [after](after-water/camp-3d-spring-golden-start.jpg) | [before, lit yard](before-flame/camp-3d-spring-lit-night-start.jpg) / [after](after-water/camp-3d-spring-night-start.jpg) |
| Forest (the west pond) | not framed by any shot (below) | not framed | not framed |
| Canyon (the river, `--at=600,365`) | no before frames the river ([start shot](before/camp-3d-canyon-day-start.jpg)) / [after](after-water/camp-3d-canyon-at-600-365-day-start.jpg) | [start shot](before/camp-3d-canyon-golden-start.jpg) / [after](after-water/camp-3d-canyon-at-600-365-golden-start.jpg) | none / [after](after-water/camp-3d-canyon-at-600-365-night-start.jpg) |

- The night befores come from `before-flame/`, the only night shots of
  `main` from before this change. The Spring's is the lit yard, and its pool
  is the same.
- **The Forest's west pond is not in any picture.** It lies off the camp's
  west edge, behind the treeline, and neither the start shot nor the befores
  show it. `--at=pond` stands the walker on that edge, but there the
  camera's clear arm pulls in to a close-up of the leader against the trees,
  and the pond stays out of frame (tried 2026-11-24; the two shots were
  dropped). The pond runs the same shader and values as the Spring's pool,
  and the unit specs build it (`camp-3d-water.spec.ts`, the scene's
  graphics test). A picture of it needs a camera pose the probe does not
  offer, such as a director's `cinematic()` through the test API, or a GPU
  session flown by hand.
- **What reads now:** by day the pool and the river are teal with small
  moving ripples and the sun's glints. At golden hour the pool holds its
  teal, and a warm sun path lies on its sun side, to the upper left. The
  shore fades in, with a teal foam line and no white or gray rim.
- **What is still weak: night.** The deep water reflects the night zenith
  and goes a flat dark navy. The ripples barely show, and the moon path is
  not visible at the start distance, because the moon stands high and off
  the reflected view. If the owner wants more at night, the levers are
  `CAMP_3D_WATER.sunPath` (raise `broad`, lower `squash`) and the biome's
  `nightDeep`. Neither was tried here.
- Tuning history, on the Spring at half size: pass 1 washed the pool white
  by day and at golden hour (reflection 0.7, a broad sun lobe 0.32). Pass 2
  was right by day but still pale at golden hour. The committed pass 3 is
  reflection 0.08, rising at grazing angles, times 0.42; broad 0.09; glint
  1.2.

## Verification (on the branch with origin/main merged: the light rig, flame, smoke and furniture provenance)

- `pnpm run test`: 1,669 files, 31,127 tests passed, 17 skipped, on the
  final merged tree.
- `pnpm run lint`: passes. `pnpm run typecheck`: passes.
- `pnpm run test:dir src/app/features/home/view-3d/camp`: passes. The
  cover, ground cover and scene specs time out at 5 s while a SwiftShader
  capture runs beside them, and pass on a quiet box.
- `pnpm run test:dir src/app/features/fishing`: 251 passed (the lake is
  unchanged; `shared/lib/three/water-shaders.ts` is untouched).
- The new GLSL compiled and drew in Chromium (SwiftShader) on the High
  path, at every time of day. The Low path was not drawn in a browser.
- The pictures were taken on the bundle built before the smoke and
  furniture merges. Neither touches the water or the camps without a fire.
