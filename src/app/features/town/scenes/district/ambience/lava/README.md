# Painted-zone lava

`LavaRenderer(scene, spec, dependencies, options)` (code in
`core/scenes/district-kit/ambience/lava/`) implements the `ZoneAmbienceRenderer`
contract for a sidecar's `lava` regions (parent #4613, item 3). `DistrictAmbience`
registers it when `spec.lava` is non-empty and hands it the visit's one
`ZoneAmbienceBudget`, shared with water and biome. Water and lava share the
mount's one read of the painting's pixels. The tuning is
`BALANCE.zoneAmbience.lava`; the night's lava defaults (`glow`, `pulseSeconds`,
`pulseAmount`, the color) are `BALANCE.zoneNight.lava`, the same numbers
`ZoneNight` lays its lava lights with.

## What it draws

There is no new art. Each region's surface is a short strip of frames baked from
the painting's own pixels inside the region's mask, as water's is
(`bakeLavaFrame`, beside `water-frame.ts`). The mask is the authored outline minus
its holes, at pixel centers. Falls win over flows, which win over pools, and a
later region of one kind wins over an earlier one. The mask never moves: only
what is sampled inside it does, and nothing outside it is drawn.

- **`pool`:** a brightness and palette pulse. Every pixel eases toward the
  region's own hottest painted pixel, by up to `pool.heat`, over the region's
  `pulse` seconds (default `zoneNight.lava.pulseSeconds`). The heat rolls slowly
  across the pool.
- **`flowing`:** the crust slides along the authored `direction` at the region's
  `speed`. Two copies half a wavelength apart cross-fade, each faded out where its
  offset wraps, so the loop has no seam. A sample that would leave the region
  keeps the pixel's own color.
- **`falling`:** the same slide, straight down at `falling.speedPxPerSecond`.
  The authored foot band does not slide. It churns instead: heat in sideways
  waves.
- **Frame 0 is the painting exactly** in every kind: both pulse and churn are
  0 there, and the slide's second copy sits at offset 0 with all the weight.

Every region also gets a soft **glow halo**: one small white disc texture
(geometry, linear-filtered), stretched over the region's box plus `glow.padPx` on
each side, tinted `zoneNight.lava.colour` and drawn with ADD. Its alpha is
`glow.opacity` × the region's `glow` (default `zoneNight.lava.glow`) × the
lighting frame's `emissiveStrength` × its flicker. By day that is 0 and the halo
is hidden. "Always daytime" gives an emissive strength of 0 too. A pool's halo
breathes with its own surface, brightest mid-loop. A flow's or a fall's flickers
like a flame (`lampFlame`, seeded `lava:<id>` as the night's lava light is), and
the frame's `lightModulation` is applied as the town's lights apply it.

## Depths and the night

- Surfaces: `LAVA_SURFACE_DEPTH` (`DISTRICT_DEPTHS.below + 1`). That is the
  painting's band: over the painting, under water's animated strip (2) and
  everything that stands on the ground. It is not 0 itself, because a zone's live
  painting layer mounts there later and would draw over the lava.
- Halos: `DISTRICT_LIGHTING_DEPTHS.emissive`, over the night's light map and
  under the world's UI.
- With a presentation (`options.presentation`), its depth is used for both.
- Neither surfaces nor halos register with the town lighting or take its tint:
  lava gives light. On a light-map night (`ZoneNight`), the map holds the lava
  outlines full-bright, so the surfaces under it keep their own color after dark.
- A sidecar that authors lava over a painting with its own live animation covers
  that animation with the baked one. Author one or the other.

## Reduced motion and quality

- **Reduced motion** (read live): every surface holds frame 0, which is the
  painting, and the halo holds steady at the hour's strength. Elapsed time does
  not accumulate while it is on, so turning it off resumes where the loop stood.
- **`quality() === 'light'`** (Low and the software row; read live):
  `lava.lightFrameCount` (6) frames instead of `lava.frameCount` (12), so the
  strip is under half the width; a `glow.lightSizePx` (16) halo texture instead
  of `glow.sizePx` (32), a quarter of the bytes; and a steady halo with no flicker
  or pulse. The loop keeps its period, so Light is the same motion in coarser
  steps. A change of the setting mid-visit drops this quality's textures and
  rebuilds the other's from a fresh read of the painting. The renderer never holds
  the pixels between builds.

## Budget

There are two textures per visit, whatever the region count. One atlas holds
every region's strip, one row per region with the water strip's 2px gutters
between frames and rows. The other is the halo disc. Halos are sprites, one per
region, never particles; `particleCount` is 0.

For a region whose box is `w × h`, alone in its atlas:

| | Full | Light |
|---|---|---|
| Strip width | `12 × (w + 2) − 2` | `6 × (w + 2) − 2` |
| Retained bytes | width × `h` × 8 | width × `h` × 8 |
| Halo texture | 32 × 32 × 8 = 8,192 bytes | 16 × 16 × 8 = 2,048 bytes |
| Textures | 2 for all lava | 2 for all lava |

With several regions, the atlas is as wide as the widest region's strip, and
each row is reserved from the budget as it is added (`width × (h + gutter) × 8`).
A region that the atlas limits (`maxAtlasDimension`, `maxAtlasPixels`) or the
budget refuse is left as painted, with an issue in the diagnostics. The regions
before it still animate. `diagnostics().retainedBytes` is exactly the two textures'
area × `retainedBytesPerPixel`.

Measured on the spec's Volcanic Pit regions (both 46 × 168 cascades, a 14 × 40
runnel and a 26 × 12 basin): a 574 × 394 atlas plus the halo is 1,817,440 bytes on
Full (about 1.7 MiB, 5.5% of the 32 MiB visit budget, 2 of its 8 textures). On
Light it is a 286 × 394 atlas, 903,520 bytes.

## Lifecycle

Scene `update` advances it (never tick it from elsewhere). Elapsed time
accumulates whole deltas, so frame partitions do not matter. Sleep and pause
suspend it, and wake and resume restore it. Destroy, shutdown or a stale visit
destroys the sprites first, then removes the textures and returns every byte and
texture to the budget, then drops its listeners. It uses no tweens, gameplay
RNG, per-frame canvas uploads or injected services.

## Specs

- `lava-renderer.spec.ts`: a fake scene over the decoded Volcanic Pit painting
  (SHA-checked against the zone-paintings manifest), with regions traced on its
  painted falls. It covers frame 0 = painting, frames advancing and wrapping on
  the loop, the reduced-motion freeze, the glow by the hour, Light under half the
  bytes, a live quality switch, budget refusal and a full release on destroy.
- `district-ambience.spec.ts`: lava registers on the shared budget, with one
  pixel read.
