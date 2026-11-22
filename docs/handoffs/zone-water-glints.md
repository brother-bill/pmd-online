# pmd-online: moonlight glints on the water, quality-aware (parent #4613, items 2 and 3)

"Water catches moonlight/sparkles." The water shimmer is graded dark by the
light map (or the town tint) at night. `WaterRenderer` now adds a sparse glint
layer over still and flowing water, over the light map, that rises with the
hour's emissive strength and twinkles.

## What changed

| File | Change |
|---|---|
| **new** `core/scenes/district-kit/ambience/water/water-glints.ts` | `placeRegionGlints` (hashed spots whose whole plus lies on the region's own mask and on painted pixels, spaced apart), `thinWaterGlints`, `glintsForQuality`, `glintShape`, `waterGlintLevel` (stepped twinkle, steady under reduced motion), `glintArmLength` |
| `.../water/water-renderer.ts` | Places the spots during the mount's one raster pass. Makes the glint sprites at the first frame with `emissiveStrength > 0`, for the live quality, and remakes them when the quality moves. `WATER_GLINT_TEXTURE`, the `glintDepth` option, and glints in `particleCount` |
| `.../water/index.ts` | Exports the glint helpers |
| `shared/config/balance.config.ts` | `zoneAmbience.water.glint` tuning, documented |
| `docs/design/61-zone-ambience.md` | "Moonlight on the water" section |
| `features/town/scenes/district/ambience/water/README.md` | "Moonlight glints" section |
| **new** `.../water/water-glints.spec.ts` | 14 tests, on the decoded Waterfall Lake painting (SHA-checked against the manifest) with its shipped sidecar, plus Turtleshell Pond |

## Behavior (decided)

- **Glints on still and flowing water, none on falls.** A fall already has its
  streaks and spray. Keeping them off falls also leaves every falling-only
  spec's sprite list as it was.
- **Each glint is a plus of two bars from Phaser's built-in `__WHITE`
  texture**, ADD-blended in a pale moon blue (`0xdce8ff`) at
  `DISTRICT_LIGHTING_DEPTHS.emissive`. I did not give glints a baked texture
  of their own, because Waterfall Lake's eight water regions already use all
  8 of the visit's textures, so one more would always be refused there. The
  glints take no town tint and register no lighting, as lava's halos do.
- **Night only, made lazily.** The sprites are made at the first frame whose
  `emissiveStrength` is above 0 (dusk) and are hidden again by day. Their
  alpha is `opacity` × the glint's level × the emissive strength. By day the
  renderer's sprites, atlases, bytes and particles are exactly what they were,
  and the surface atlases never change at any hour.
- **Placement** is deterministic (`hashString` of zone, region and `glint`,
  never the gameplay RNG): about one glint per 700 px of a region's water, at
  least 10 px from the region's other glints, with the whole two-pixel-arm plus
  on that region's own mask (never a bank, an island or another region's
  pixels). 24 at most a renderer, taken evenly through the list.
- **Reduced motion: glints still show, steady.** Each holds its own level (at
  least 0.4 of full, stepped) with no twinkle, so the water still reads as
  moonlit and nothing blinks. This matches lava's steady halo under reduced
  motion. Lifting the setting resumes the twinkle.
- **Light quality: fewer glints and frames.** Every third glint (8, not 24),
  2 twinkle steps instead of 4, and 1 px arms instead of 2. Light's glints are
  a subset of Full's, so a switch never moves one. A live switch remakes only
  the glint sprites; the water atlases are untouched.
- **The home pond glints at night too.** Turtleshell Pond and Peanut Swamp use
  this renderer as home grounds. By day their look is byte-identical, and all
  of `native-home-pond-ambience.spec.ts` stays green unchanged. At night they
  get glints like any still water. If the owner wants home ponds dark at
  night, the clean switch is a per-region sidecar flag. That is a contract
  change, which I did not make.
- **Glints go with their region:** destroying a region's water sprite destroys
  its glints. A refused particle reservation, or a scene with no `__WHITE`
  texture, leaves the water running and records one issue.

## Budget (stated)

- **Textures: unchanged (0 new). Bytes: unchanged (0).**
- **Particles: +2 per glint, from dusk only.** Full: 24 glints = 48 of the
  visit's 128. Light: 8 = 16. By day: 0. The spec checks every shipped sidecar:
  Full glints + every fall's spray (8 each) + a biome's 24 stay within 128.
- **CPU:** placement is bounded tries at mount (wanted glints × 24 plus-checks
  per region). Per frame, 2 sprite updates per glint.

## Verification

- `pnpm run typecheck`: the script's 4 GiB heap ran out on this box's cold
  cache (exit 134, twice). With `NODE_OPTIONS=--max-old-space-size=6144`, all
  five projects ran the script's same `tsc --incremental` commands and passed.
- `pnpm run lint`: passed. The water folder and `balance.config.ts` also
  passed `eslint --no-cache`.
- `pnpm run test:dir` over the ambience kit and the zone and district scenes:
  60 files and 997 tests passed before the new spec. The new spec passes (14).
- `pnpm run test` (full suite): 1605 files passed and 1 failed:
  `zone-night.spec.ts` "keeps lava lit at night…", its `earcut` mock not
  called. That spec mounts no water (`water: []`). It passed 3 of 3 runs on its
  own, and `zone-lava-renderer.md` records the same flake with that change
  stashed.
- No e2e: a fleet job cannot run Playwright, and glints are a unit-provable
  engine fact (placement, alpha, frames) on the real painting.

## Follow-ups

- Look at it on a real night in a browser (Waterfall Lake, Turtleshell Pond)
  for tuning: `opacity`, `colour`, `pxPerGlint`, `duty`.
- The `zone-night.spec.ts` earcut flake is still open.
