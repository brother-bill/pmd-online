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
  `setTime` scales the biome's range). It exposes `haze` and `mistDensity`.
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
  with `h` the height over the camp's water (`world.waterY`). It starts 10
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
- Chunk: 179,108 B gzip (`camp-3d-chunk.spec.ts`'s bundle), 92 B under
  the 175 KB ceiling. The mist shader is in the post chain's lazy chunk.

## Pictures (High, SwiftShader, `after-atmosphere/`)

PICTURES

## Verification

VERIFICATION
