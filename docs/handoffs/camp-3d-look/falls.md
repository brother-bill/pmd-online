# 3D camps: the Spring's falls move (#4818)

The owner, 2026-11-24: the Spring's falls are painted into the
`spring_ledge` scenery model (`camp-scenery.config.ts`, piece `ledge`), so
they never moved. They are the largest bit of water in the golden-hour shot.

**Not for auto-land: the owner approves the pictures.** High pictures of the
Spring at day, golden hour and night, before and after, are in the
"Pictures" table. They were taken on the fleet box under SwiftShader.

## What changed

- **A thin animated sheet over each painted fall** (`camp-3d-falls.ts`, one
  draw for all three falls). It starts at the lip, curls over the ledge's
  edge, falls straight down the face, then runs down the bank into the pool
  and fades out under the water line. On `main` the painted falls stop at
  the ledge's foot, and the half-unit bank between them and the pool is bare
  grass. Now the water reaches the pool. Streaks of
  the pool's colors (the biome's `CampBiomeWater`: deep, shallow and its
  foam) scroll down it at 1.6 world units a second. Its bright crests take
  the sun's color (the moon's by night), and its edges fray. It is
  semi-transparent, so the painted fall still shows under it.
- **A soft mist and foam at the foot** (one more draw). There is a churned
  foam patch on the pool where each fall comes in, whiter than the shore's
  teal foam line so it reads against the pool. Over it stand four soft mist
  cards a fall, turned to the lens, rising and fading.
- **Anchors in `config/camp-3d-water.config.ts`** (`CAMP_3D_FALLS`), in the
  model's own unit cube (`x` across, `z` out of the face, `y` up from the
  base), so they follow the piece wherever it stands and at any scale.
  They were fitted to the ledge model at High (its desktop tier) by reading
  the painted water off its texture: three falls, about 0.55 world units
  wide at the piece's 0.9, centered at -1.26, +0.30 and +1.61 world units
  across, from the lip 2.6 units up the face down to the ground. Then the
  pictures were checked by eye. The bank run is computed on the ground as
  the camp DRAWS it (`drawnGroundAt`: the heightfield's grid, two triangles
  a cell), never authored. The first pass followed the smooth `heightAt`,
  and on the bank's concave toe the drawn triangles stand above it: the
  ground came through both side falls as an opaque gray band. A spec now
  casts a ray down from every sheet point onto the real `buildCampGround`
  mesh.
- **Its own dynamic import.** `Camp3dScene.loadFalls` asks for the chunk
  only where a piece of `CAMP_FALLS_KIND` (`spring_ledge`) stands, so only
  on the Spring. `camp-3d-chunk.spec.ts` holds the file and its shader words
  out of the camp chunk. In the e2e build the falls chunk is 7.9 KB, 3.3 KB
  gzip.
- **No lawn at the ledge's foot.** Blades grew on the bank under the falls
  and poked through the sheet. The scene's cover keep-out now has one box
  per ledge, from its middle out past the bank (three quarters of its
  half-width either side, 1.3 of its half-depth out). So no blades, ground
  cover, ferns or rocks grow on the bank the falls come down. That holds at
  every setting, Low included, where the painted falls still come down that
  bank. The box is axis-aligned, so it assumes the ledge stands square
  (yaw 0, as authored); `camp-3d-falls.spec.ts` fails on a turned ledge.

## Behavior (decided)

- **Draws:** two in all, however many falls and ledges: one sheet mesh
  and one foot mesh. Neither casts a shadow (`castShadow` false, `userData.castsNoShadow`),
  and both are in `hiddenFromAo`, so GTAO's normal pass sees neither. Both
  are unlit, alpha blended and out of the depth buffer, at render order 3,
  after the pool (2) and sorted by depth with the light column (3).
- **Which settings:** the water detail's rule, `foliageDensity >=
  CAMP_3D_WATER.detail.fromDensity` (0.5): Medium, High and Ultra. Low and
  the software row draw none, and never fetch the chunk.
- **Only while the ledge stands.** The falls are hidden until the ledge's
  model has landed, and stay hidden if it misses, so a sheet never hangs
  over bare ground.
- **Time** is the scene's draw clock (`setTime`, beside the water's). Under
  reduced motion that clock is 0: a still sheet, and mist that stands where
  its life began and does not move.
- **Colors** are the pool's, eased to the night's by the night's share as
  the pool's are (`mixWaterColour`, now exported from `camp-3d-water.ts`).
  The mist is the foam's color whitened, less so by night.
- **Chunk:** the camp chunk measured 179,095 B gzip with the loader and the
  keep-out (`camp-3d-chunk.spec.ts`'s bundle; `main` was 178,792 B), 105 B
  under the 175 KB ceiling (179,200 B). `maxGzipBytes` is unchanged. The
  next camp-chunk feature will need to free bytes or move something out
  first.

## Pictures (High, SwiftShader, frozen film clock)

The start shot does not frame the falls: they sit at the top edge
([water.md's golden after](after-water/camp-3d-spring-golden-start.jpg)).
So these stand the walker on the pool's south shore, `--at=300,324`, which
puts the ledge in frame. The befores are `main` at 810495677, taken the same
way.

| Time | Before (`main`) | After | Before and after, the falls cropped |
|---|---|---|---|
| Day | [before](before-falls/camp-3d-spring-at-300-324-day-start.jpg) | [after](after-falls/camp-3d-spring-at-300-324-day-start.jpg) | [top row](after-falls/falls-crops-before-after.jpg) |
| Golden hour | [before](before-falls/camp-3d-spring-at-300-324-golden-start.jpg) | [after](after-falls/camp-3d-spring-at-300-324-golden-start.jpg) | [middle row](after-falls/falls-crops-before-after.jpg) |
| Night | [before](before-falls/camp-3d-spring-at-300-324-night-start.jpg) | [after](after-falls/camp-3d-spring-at-300-324-night-start.jpg) | [bottom row](after-falls/falls-crops-before-after.jpg) |

- Taken with `node scripts/capture-camp-3d-look.cjs <baseUrl> <outDir>
  spring --at=300,324` on the e2e build: the after set from this branch,
  the before set from `main`'s `src` at 810495677, built and served the
  same way. Each folder has its `counts.json`. The crop sheet is
  x 580-1340, y 0-300 of each frame: before on the left, after on the
  right.
- **What reads now:** three moving falls, streaked in the pool's teal, from
  the ledge's top down the bank into the pool, by day, golden hour and
  night. Soft mist glows beside each fall. A pale churn lies on the water
  where each one comes in, faint at this distance. The middle fall's foot is
  behind the light column's glow, as the painted one was.
- **What is weak:** the foam is faint at the start distance, and the mist
  reads as a soft glow rather than spray. The levers are
  `CAMP_3D_FALLS.foam` (`alpha`, `white`, `across`) and `.mist` (`alpha`,
  `size`). The motion itself shows only in a running camp, not in a still.
- In this build the house and the road sign drew as 2D cards in both sets
  (`models: 0` in `counts.json`), where the water ticket's pictures had the
  tent model. That is the same before and after, and nothing here touches
  props; it was not looked into.
- First tries, not kept: a gray-green band crossed both side falls where the
  bank's drawn ground stood above the sheet (fixed: `drawnGroundAt`), and
  before that the lawn's blades stood on the bank (fixed: the keep-out).
- No Low or software-row picture. Those rows draw no falls (the scene
  spec), but they do lose the lawn on the bank under the painted falls,
  since the keep-out holds at every setting. Nobody has looked at that in a
  picture yet.

## Verification

All from `apps/pmd-online/`, on the final tree:

- `pnpm run lint`: passes (0 errors; the 142 warnings are existing ones,
  none in a file this touches).
- `pnpm run typecheck`: passes, all five projects.
- `pnpm run test:dir src/app/features/home/view-3d/camp`: 43 files, 1,050
  tests passed.
- `pnpm run test`: 1,670 files, 31,212 tests passed, 17 skipped.
- `pnpm run lint:spelling`: passes, run after this note was written.
- New specs: `camp-3d-falls.spec.ts` (anchors in the model's cube; on the
  Spring's real ground: lip to pool, inside the keep-out box, above the
  drawn ground mesh by raycast, never flowing back; two draws, no shadow,
  one clock, the pool's colors by day and night, dispose).
  `camp-3d-scene.spec.ts`, "the Spring's falls": no chunk on Low or the
  software row, one ask from Medium up, none on a camp with no ledge;
  hidden until the ledge's model stands; two draws, 0 in the shadow pass
  and 0 in the AO pass; the clock held at 0 under reduced motion.
  `camp-3d-chunk.spec.ts` keeps `camp-3d-falls.ts` and its shader words
  out of the camp chunk.
- The shaders compiled and drew in Chromium (SwiftShader) at High, at all
  three times of day. Medium was not drawn in a browser; it is the same
  program.
- No e2e spec was added or changed.
