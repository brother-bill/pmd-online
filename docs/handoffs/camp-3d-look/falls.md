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
  edge, falls straight down the face, then runs down the bank on the camp's
  own ground into the pool and fades out under the water line. Streaks of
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
  pictures were checked by eye. The bank run is computed on the camp's
  ground (`heightAt`), never authored.
- **Its own dynamic import.** `Camp3dScene.loadFalls` asks for the chunk
  only where a piece of `CAMP_FALLS_KIND` (`spring_ledge`) stands, so only
  on the Spring. `camp-3d-chunk.spec.ts` holds the file and its shader words
  out of the camp chunk.
- **No lawn at the ledge's foot.** The blade lawn grew on the flat strip and
  the bank under the falls and stood over the sheet there. The first
  pictures showed a gray-green band across the two side falls. The scene's
  cover keep-out now has one circle per ledge, at the middle of its front
  edge, three quarters of its half-width round. So no blades, ground cover,
  ferns or rocks grow on the bank the falls come down. That holds at every
  setting, Low included, where the painted falls still come down that bank.

## Behavior (decided)

- **Draws:** two in all, the sheet and the foot, for every fall of every
  ledge. Neither casts a shadow (`castShadow` false, `userData.castsNoShadow`),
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
  keep-out (`camp-3d-chunk.spec.ts`'s bundle), 105 B under the 175 KB
  ceiling (179,200 B). `maxGzipBytes` is unchanged. The next camp-chunk
  feature will need to free bytes or move something out first.

## Pictures (High, SwiftShader, frozen film clock)

The start shot does not frame the falls: they sit at the top edge
([water.md's golden after](after-water/camp-3d-spring-golden-start.jpg)).
So these stand the walker on the pool's south shore, `--at=300,324`, which
puts the ledge in frame. The befores are `main` at 810495677, taken the same
way.

PICTURES_TABLE

## Verification

VERIFICATION
